# Krikbuzz Live release review

## Decision

The local Docker pilot is suitable for a hackathon demonstration after the regression checks. Public release sign-off remains open pending an HTTPS/WSS deployment, real-user testing, and sustained performance and AI-provider verification. The review covers the full evaluator contract and the bonus features.

## Review panel

| Role | Findings and corrections | Verification |
| --- | --- | --- |
| Lead QA | Guest simulator controls and corrupted saved login data caused two browser failures. Both were corrected. Malformed cursors are rejected and replay is paced for slow connections. | Initial 14/16 journeys, followed by 17/17 journeys on both gateways. Eight engine/API tests and three Playwright tests passed. |
| Senior backend | Database-backed role checks prevent stale admin claims. Concurrent picks are locked and settled in a single transaction. Statistic refusals, AI retry budgets, timeout handling, request validation, and security headers were strengthened. | Restricted admin actions, exact score reconstruction, duplicate prediction races, rate limits, abuse rejection, and approved chat across gateways. |
| UI/UX | Improved mobile layout, readable scoreboard, navigation, sign-in return, chat feedback, reduced-motion support and recovery from expired or damaged saved sessions. | 28 combinations of screen and viewport at 320–1280 px, plus 17 full browser journeys at 320–1536 px. |
| User testing | Browser task sessions use separate contexts. A second isolated Docker test creates 15 distinct accounts with different prediction choices. | All 17 browser journeys passed. All 15 accounts registered, logged in and received the correct live rankings. Human satisfaction still needs participant feedback. |
| CTO | PostgreSQL remains authoritative, with advisory locking, a transactional outbox, Redis fan-out and replay from a durable sequence. Runtime SQL permissions are restricted. | Reconstructed 35,199 consecutive stored deliveries at one checkpoint. Results matched every saved score. Single simulator leader confirmed during two-worker test. |
| DevOps | Shared reduced-size non-root image, read-only filesystem, separate migration job, private database and cache, persistent Redis append-only storage, restart policies, worker key isolation, backup verification, local rollout and CI checks. | Five long-running services healthy. Database archive restored and delivery counts matched. API and worker restart drills recovered sequence progression. Existing Redis data migrated to its named volume. |
| Hackathon judge | Contract, UI, reliability, mandatory requirements and bonuses checked against the stated rubric. | See the coverage table below for remaining evaluation dependencies. |

## Evaluator checklist

| Requirement | Status and evidence |
| --- | --- |
| M1 Auth and roles | Passed locally. Argon2id, JWT, current DB role checks, concurrent access, guest and fan admin rejection, revocation by changed role. |
| M2 Live feed | Passed. Full history replay and exact scoring reconciliation, extras and innings/chase transitions. The final rollout test measured a maximum ball interval of 2.513 s. |
| M3 Realtime | Passed locally. Final rollout test with 50 clients passed 350 ordered delivery checks, with maximum measured delay of 136 ms. Separate 1,000-client run retained all connections, with zero errors and 189 ms P99 over 6,000 samples. A Redis outage and gateway restart also recovered missed balls in order. Public link and remote latency remain unverified. |
| M4 Predictions | Passed. One pick per fan per target over, duplicate rejection, first-wide locking, exact/adjacent points, settlement retries, cross-gateway ranking. The isolated 15-account test verified every point total. |
| M5 Fan chat | Passed locally with Gemini. Both gateways enforce the shared rate limit, abusive input is blocked, approved chat persists and appears on the second gateway's WebSocket. The provider-offline test rejected chat safely. |
| M6 AI | Partial. Every delivery has a ball-outcome-specific Gemini commentary line, and fresh calls are asynchronous and bounded by budget. Cached lines repeat. Grounded statistics use a consistent database snapshot and deterministic response templates. Unsupported prompts are refused. Full fresh model inference on every delivery and sustained provider availability require capacity and cost approval. |
| M7 Product quality | Passed in browser task checks. Responsive layouts, sign-in, match routes, keyboard navigation, loading/status/error handling, and offline scorecard tested. Manual screen-reader and physical-device checks remain open. |
| G1 Redis scale-out | Passed. Both gateways share authoritative score and rankings. |
| G2 AI summary | Three verified highlights persisted at innings completion. Gemini selection works when provider budget is available. |
| Bonus | Offline scorecard passed. Stadium animations, replay studio and Fork the Over passed. Voice input requires compatible device permissions. Wicket notifications while connected are available. Full background Web Push remains open. |

## Reproducible evidence

- `npm test` — engine, replay and API regression.
- `npm run check:docker` — health, permissions, headers and service progression.
- `npm run sessions` — 17 browser sessions. Results are written to `release-artifacts/qa-sessions.json`.
- `npm run e2e` — set TEST_URL to http://127.0.0.1:3020 for the Docker deployment.
- `npm run evaluate` — 50-client strict latency, event coverage and ordering checks.
- `node verify.mjs --load` — 1,000 concurrent sockets.
- `node verify.mjs` — contract integration test with real moderation calls on the local pair.
- `node audit-history.mjs` — recompute all recorded scores from the first delivery.
- `node pilot-test.mjs` — isolated project, 15 accounts, scoring, Redis outage and recovery. Its temporary volumes are removed after testing.
- `node recovery.mjs` — planned gateway and worker restart, then a two-worker leadership check.
- `./backup.ps1` — private local archive, integrity checksum and restore verification.

The tests create synthetic QA accounts and picks. They may leave test data in the local pilot. Never run the mutation or fault-injection scripts against a public match. The isolated pilot test creates and removes only its own randomly named project.

On the final local rollout, `deploy.ps1` successfully installed dependencies (zero reported npm vulnerabilities), compiled the application, passed all eight unit/API tests, verified a backup containing 35,417 deliveries, built the release image, checked all five services, and passed the strict 50-client test. The rollback branch was reviewed and remains unexercised.

## Open release dependencies

1. Actual 15-person satisfaction study using [USER-TESTING.md](USER-TESTING.md).
2. Public HTTPS/WSS hosting, a live link and an external evaluator's run. The current services listen on loopback.
3. CI execution on a GitHub runner and hosted deployment checks. The workflow is configured for an ephemeral Docker release.
4. Configured provider quotas sufficient for the evaluator's fresh-commentary interpretation. Keep cost limits in place until the owner chooses a budget.
5. Formal accessibility review with assistive technology and physical mobile devices. Longer production soak, multi-host failover, monitoring alerts and off-device encrypted backup scheduling.

No numeric hackathon score is assigned. Local test results are recorded separately from the external judge's assessment.
