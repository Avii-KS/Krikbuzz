# Krikbuzz Live

**Docker is the primary setup.** Open http://127.0.0.1:3020 or the second gateway at http://127.0.0.1:3021. Both use the same Docker volume. The previous standalone database and its user accounts remain separate.

Delhi and Mumbai play repeating simulated T20 matches. In standalone mode the match centre is available at http://127.0.0.1:3010 and /match/demo. Read anonymously or register at /signup. On phones, open Fans for predictions, rankings and chat.

## Replay studio and Fork the Over

Open Replay studio under the scoreboard. Watch the latest wicket or boundary, preview any of the three scenes or use the recent highlight buttons. The animations are stylized illustrations of delivery outcomes. The simulator has no measured ball trajectory. Live effects use only gateway events, skip historical replay and honor reduced-motion preferences. FX can be disabled. Sound starts muted until enabled.

Fork the Over freezes a recent innings snapshot. Choose a legal delivery with an available previous score, then replace it with a dot, single, double, four, six or bowled wicket. The scoring engine replays the remaining known deliveries in that over until the innings ends or the snapshot runs out. A free hit disables the bowled option. The comparison shows runs, wickets and the impact on run rate or chase. Refresh balls takes a new snapshot. Copy comparison writes text to the clipboard without posting it. The experiment never writes to the match, rankings or predictions.

## Local run

Use Node 24. From this directory run `npm ci`, `npm run build`, then `npm start`. Stop with Ctrl+C. Rebuild after frontend edits. One process owns embedded PostgreSQL in data-live and runs the simulator, API and outbox. Use only one process per embedded data directory. Keep live database files outside cloud sync by setting DATA_DIR to an unsynced directory before first startup. Never commit or share these files.

The default JWT secret changes on restart. To keep sessions valid, configure JWT_SECRET in the process environment. Sessions last eight hours. Sign out and back in after expiry. To grant an existing local account simulator access, stop the server, run `npx tsx admin.ts fan@example.org` with the actual email, restart and sign in again. Use /admin to pause, resume or advance one delivery. Pause first for manual scoring steps.

## Docker pilot

Docker uses local ports 3020 and 3021. Run `node setup-env.mjs` to append only missing secrets to the private .env file. POSTGRES_PASSWORD belongs to the database owner. The one-shot migrate container grants limited table rights to krik_runtime using the separate APP_DB_PASSWORD (64 hex characters). JWT_SECRET signs tokens only on the two gateways. Add GEMINI_API_KEY and optionally GEMINI_MODEL. Local npm start reads shell variables. Compose reads .env automatically.

Run `docker compose build api` then `docker compose up --no-build -d --wait`, then `docker compose logs -f api worker`. The API serves the built frontend and WebSocket feed. The worker owns timers and publishes committed events through Redis. PostgreSQL uses the scores volume. Redis uses the redis-data volume with append-only persistence so rate-limit counters and provider budgets survive container recreation. Use `docker compose run --rm --no-deps migrate node --import tsx admin.ts fan@example.org` to promote an existing account. Stop with `docker compose down` to retain the database. Back up the database before upgrades. schema.sql bootstraps the core tables. Versioned SQL in migrations is applied under an advisory lock. Run .\backup.ps1 in PowerShell for a Windows backup and isolated restore check. Store separate encrypted off-device backups before public deployment.

## Match rules and recovery

The match ID stays demo. Sequence numbers increase across innings and matches. Each innings gets a fresh ID. Each ball stores a full score snapshot. A row lock serializes scoring and picks. During over N, only N+1 is open, including when over N starts with a wide. Predict using a bearer token and POST /api/matches/demo/predictions with JSON like `{"innings":1,"over":2,"bucket":"6-10"}`. Exact picks earn 10 and adjacent picks earn 3. A partial final over settles using actual runs. An unplayed next over earns zero. Rankings span cycles.

GET /api/matches/demo/balls?since=0 returns a balls array of all subsequent deliveries up to the committed cursor at request start. The server reads batches of 300 internally. Connect to /ws?matchId=demo&since=0 for replay then live events. Only ball advances the cursor. Consumers should deduplicate other events by eventId. A half-second database check repairs missed ball notifications. The UI starts with up to 50 recent deliveries and keeps 80 in memory. It displays only the current innings. History is retained in SQL.

## AI and moderation

Docker uses gemini-3.1-flash-lite. GEMINI_DAILY_LIMIT defaults to 200 provider attempts per UTC day, including retries. Summary, classification and commentary each have a sublimit of 18%, 12% and 20% respectively, leaving at least half for moderation. Exhaustion can temporarily block chat. The worker also limits commentary attempts via Redis to COMMENTARY_LIMIT per UTC day (default 40). Clearing Redis resets this counter. Older pending jobs expire after 24 newer balls. Classification, moderation and summary calls are separate. Configure provider-side spending limits. OUTCOME_WEIGHTS lists nonnegative weights in the order of engine.ts outcomes.

Each outcome has a reviewed cache of Gemini-generated lines. Live generation can replace cached lines asynchronously. Check commentarySource on history items for provenance. Without credentials, commentary uses the cache and Ask returns score facts. Local chat has a small word and URL filter for demo use only. External PostgreSQL mode requires Gemini for chat and tries a second model if the first request fails. Both attempts failing returns 503. With credentials, commentary jobs retry up to three times. The server uses ten approved statistical intents. Unrecognized questions can be sent to Gemini for classification. All numerical answers come from one PostgreSQL snapshot. The innings summary always contains three score-derived facts. Gemini independently selects three highlights from verified candidates after the innings. Moderation sends message text. Avoid personal information. Model output can contain errors. Review provider privacy, quotas, moderation quality and factual accuracy before public use.

## Verification and release

The [release review](RELEASE-REVIEW.md) records the seven review perspectives, the evaluator checklist, and test evidence. [Fan usability study](USER-TESTING.md) includes the tasks and survey for real participant testing.

- `npm run check:docker` checks service health, private ports, headers and live progression. `npm run sessions` runs simulated browser tasks against both local gateways, including account creation. `node pilot-test.mjs` starts a separate temporary stack and runs 15 accounts with an isolated Redis interruption. It requires the built candidate image and Docker Compose with !override support.
- `npm run build` checks TypeScript and bundles the client.
- `npm test` runs engine and API tests with an isolated in-memory database.
- `npm run e2e` expects a running server on port 3010. It uses Edge on Windows or Playwright Chromium on Linux.
- `k6 run load.js` runs a local 50-viewer replay smoke test. Start with a short history. The default k6 target is port 3020. Set TEST_URL=http://127.0.0.1:3020 for Docker browser tests. See EVALUATION.md for the current contract and ROADMAP.md for additional tests.
- /api/health returns {"status":"ok"} after a database check. /api/metrics reports simulator due time in epoch milliseconds, pause status, connected sockets, outstanding jobs and pending outbox count.

Before public release, verify PostgreSQL and Redis failover, concurrent picks, multi-instance limits, Gemini responses and performance under expected traffic. Set up TLS and WebSocket proxying, trusted proxy configuration, connection limits, secret rotation, backups and restore drills, alerts, retention and deployment rollback. CI builds and tests the application on a temporary Docker deployment without provider credentials. Run `./deploy.ps1` on Windows for a local rollout with backup, health checks, timing tests and app-image rollback. The rollback assumes backward-compatible schema and Compose configuration. It does not automatically restore the database. No hosted deployment is configured.

The engine models single-run extras, bowled dismissals, five rotating bowlers and numbered batters. It excludes combined extras, other dismissal types, rain rules and super overs. The frontend uses custom CSS with Tailwind and native controls. Real cricket feeds are outside this build.
