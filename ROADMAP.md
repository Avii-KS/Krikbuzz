# Krikbuzz Live release audit

See EVALUATION.md for the latest contract and repeatable evaluation checks.

## Scope

This is a local Docker pilot. Open http://127.0.0.1:3020 for the primary gateway and http://127.0.0.1:3021 for the secondary gateway. Both serve the same compiled React client and use the same PostgreSQL and Redis services. The older embedded instance at port 3010 uses a different store. No remote deployment or data migration was performed.

## Eight-sprint checklist

| Sprint | Implemented | Remaining work or difference from the plan |
|---|---|---|
| 1 · Foundation | Local Git, TypeScript, React, Vite, Tailwind, Express, schema bootstrap and migration ledger, Docker Compose, PostgreSQL, Redis, JWT, Argon2id, role checks, health endpoint and authentication tests | No GitHub remote. Zod request validation lives on the server. Shared scoring types cover part of the API contract. |
| 2 · Simulator | Transactional match, innings, over, ball and outbox writes. Configurable delivery weights, extras, strike, player figures, two innings, target, chase, cycle identifiers, monotonic sequence and admin controls. Dedicated advisory lock plus match row lock. | Numbered players and bowled wickets only. Extras are single runs. The 2.4-second interval plus worker polling continues across innings. |
| 3 · Live feed | Both gateways subscribe to Redis. Per-socket cursors, bounded history queries, gap recovery, periodic database checks, reconnect backoff with jitter, Zustand and a bounded feed. | Recovery uses database catch-up to a moving watermark. Direct fault injection of duplicated and lost Redis messages remains outstanding. |
| 4 · Predictions | Unique user/over constraint, server-computed target, row lock, deterministic buckets, idempotent settlement, all-time leaderboard and events. | Settlement executes inside the scoring transaction. High-volume settlement and an exact first-delivery race require additional stress testing. |
| 5 · Chat | Stored chat, atomic Redis rolling limit, input checks, Gemini JSON decision, rejection on outage and outbox broadcast. | Review multilingual moderation, display names, appeals and provider quotas before opening registration publicly. |
| 6 · Intelligence | Provider adapter, durable commentary jobs, timeout, fallback, retry cap, ten statistical intents, one consistent SQL snapshot, deterministic answers and three persisted highlights. | Gemini selected three verified highlights in the Docker test. The underlying facts are computed by the engine. Generated commentary is length and digit checked, not fact-checked. The daily budget and pending-job expiry mean some balls use cached Gemini text. |
| 7 · Product | All six routes, sticky score, tabs, mobile layouts, explicit statuses, keyboard controls, input labels, announcements and browser checks. | The homepage and match centre share a view. Custom controls replace shadcn/ui. Manual screen-reader, real-device and full browser journey coverage remain open. |
| 8 · Operations | Two Docker gateways, worker, database and cache, local health checks, structured error logging, counters, backup and restore script, CI definition, load and recovery scripts. | CI has not run on GitHub. No hosted CD, TLS load balancer, managed database, offsite backup schedule, alerting or long-duration availability measurement. |

## Verification record

- Run npm test and npm run build for isolated database, engine, identity, permissions, duplicate picks, settlement retry, rollback, moderation outage, AI failure and summary checks.
- Run npm run e2e with TEST_URL set to http://127.0.0.1:3020. Edge checked the scorecard, 320-pixel mobile layout, chat tab and replay.
- node verify.mjs exercises two gateways. It creates a QA account, a real test prediction when open, and a chat message. It uses provider calls. Do not run on production data.
- node verify.mjs --load opens 1,000 WebSockets split across both gateways. A measured run delivered 6,000 live samples with zero observed ordering or score discrepancies. P99 was 85 ms at the gateway and 153 ms at the client, measured from inside the scoring transaction before commit. The final repeat measured 112 ms and 303 ms respectively with another 6,000 samples and zero observed errors. These are short local checks. It does not establish an uptime guarantee.
- k6 run load.js uses 50 virtual users for one minute. The Docker run passed 400 checks across 200 sessions and 27,150 ordered ball messages.
- node recovery.mjs restarts a gateway, adds a second worker temporarily, checks one lock holder, then restarts the worker. Use only in an isolated pilot. Replay across ten missed deliveries and into live events passed. A parallel chat request disconnected during restart and passed on rerun. HTTP writes do not automatically fail over.
- node audit-history.mjs rebuilds the current Docker match from the beginning. All 147 deliveries at the time of verification matched, including the transition to innings two. The first summary contained three highlights. Run separately from restart tests.
- backup.ps1 creates a PostgreSQL custom archive under the Windows local application data directory, verifies it in a separate database and drops only that temporary database. The first restore contained 68 deliveries. Protect archives as private account data.

## Release checklist

1. Select a private repository and hosting target. Run CI on the intended branch and configure a protected deployment environment, image registry, staging promotion and rollback.
2. Terminate HTTPS and WSS at a health-aware proxy. Configure trusted client addresses and gateway connection limits. Test access-token lifecycle, account recovery and user input handling.
3. Configure least-privilege database credentials, scheduled encrypted backups and a restore drill. Preserve the Docker volume during upgrades. Monitor simulator heartbeat, queue age, Redis connectivity, database latency and provider consumption.
4. Repeat load tests with realistic account activity, slow subscribers, lost notifications, database interruptions, moderation failures and prolonged soak. Measure the roadmap's 99.9% availability target over an agreed period.
5. Verify accessibility with real assistive technology. Review AI safety, factual accuracy and privacy. Confirm supported match rules and label the feed as simulated.

The roadmap defers voice commentary, win probabilities, real data providers and multi-region operation. These are outside this local pilot.
