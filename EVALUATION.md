# Evaluation guide

Run Docker Compose as described in README.md. Open http://127.0.0.1:3020/match/demo or http://127.0.0.1:3021/match/demo. Both gateways use the same demo match. These are local URLs. An external evaluator needs a deployed HTTPS endpoint with WebSocket upgrades enabled.

For the hosted showcase, open [the live match](https://krikbuzz-mu.vercel.app/match/demo) and check [API health](https://krikbuzz-umvl.onrender.com/api/health) before running remote tests. Allow the free backend time to wake up.

## HTTP contract

All bodies are JSON. For protected endpoints use Authorization with a Bearer token. Replace the match ID with demo. The current public innings ID increases across cycles. Read it from GET /api/matches before making predictions. Over numbers are one-based.

| Operation | Input and result |
|---|---|
| GET /api/health | {"status":"ok"} after a database check |
| POST /api/auth/signup | email, password (8–128 characters), name. Returns token and user. New users are fans. |
| POST /api/auth/login | email and password. Returns token and user with id, email, name and role. |
| GET /api/matches | Array with id, innings, over, seq, state and open prediction key |
| GET /api/matches/demo/balls?since=0 | Object with balls array, strictly after the specified sequence |
| POST /api/matches/demo/predictions | {"innings":1,"over":2,"bucket":"6-10"}. Duplicate and closed picks return 409. |
| GET /api/matches/demo/leaderboard | Ranked array with userId, name, points and picks |
| POST /api/matches/demo/chat | {"text":"Great shot!"}. Abuse returns 422. The sixth attempt in a rolling ten seconds returns 429. Moderation outage returns 503. |
| POST /api/matches/demo/ask | {"question":"Who is the top scorer?"} returns an answer string in an object |
| POST /api/matches/demo/simulate | Administrators can submit action pause, resume or step. An omitted action defaults to step. |
| GET /api/matches/demo/summary | Latest completed innings with three highlights or null |

## Walkthrough

**Recovering missing balls.** The browser keeps the last applied sequence and reconnects to /ws?matchId=demo&since=N with exponential backoff and jitter. Only ball messages advance N. The gateway reads committed history in order from PostgreSQL while tracking the highest announced sequence. During recovery a connection skips direct live sends and reads through the moving high watermark. A periodic database check repairs missed Redis notifications. The client rejects duplicates and reconnects if a gap appears. A fresh page loads a recent window. The history endpoint returns the full requested range.

**Keeping answers grounded.** Ten supported intents map questions to approved computations. Gemini can classify unfamiliar wording but never writes SQL or supplies the statistics in an answer. A single database statement reads state and innings events. Templates insert numeric values from that snapshot. Unavailable facts get a refusal. Classification can still misunderstand ambiguous wording. Ask about the current innings using numbered batters and bowlers.

**What happens at 100,000 viewers.** Likely constraints include network egress, per-viewer polling, simultaneous history queries on reconnect and repeated chat or ranking fetches. The actual first limit needs measurement. Gateways serialize each live event once. Cache common snapshots and replay ranges, stagger retries, disconnect slow consumers and partition gateways by match. Keep one authoritative scoring transaction per delivery. Use a load balancer, autoscaling and production monitoring before claiming capacity.

## Tests and limits

- npm test covers engine, auth, permissions, rollback, picks, AI outages, retry, settlement, summary and a 301-delivery history request.
- npm run e2e with TEST_URL set to the Docker gateway checks the 320-pixel layout, replay and offline reload. The service worker caches the shell. Only the public score snapshot is retained for offline viewing. Voice input requires browser speech support and microphone permission. Wicket alerts require permission and an open connected page. There is no background Web Push subscription.
- npm run evaluate opens 50 sockets and compares every measured score and timestamp with committed history. Set TEST_URL to one gateway or two comma-separated origins. Timing uses the server clock just before persistence and the client clock at receipt. Remote testing needs synchronized clocks.
- node verify.mjs verifies approved chat on the second gateway’s socket, creates a test account and makes real requests on the Docker pair, including moderation. node recovery.mjs deliberately restarts local services. Run only on an isolated pilot.
- Every delivery carries an outcome-specific Gemini line. Cached lines can repeat. Fresh model calls run asynchronously within the budget in README.md. A requirement for a distinct live model inference per ball would need additional provider capacity and budget. A live generated line can still be wrong.
- Local tests do not certify external latency, production availability, screen-reader behavior on every device, or a particular evaluator score.
