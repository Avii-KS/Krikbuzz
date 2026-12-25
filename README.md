<p align="center">
  <img src="public/ball.svg" alt="Krikbuzz Live logo" width="72" height="72" />
</p>

<h1 align="center">Krikbuzz Live</h1>

<p align="center"><strong>A real-time cricket match centre for the second screen.</strong></p>

## Hosted deployment

| Service | Live link |
| --- | --- |
| Frontend (Vercel) | [krikbuzz-mu.vercel.app](https://krikbuzz-mu.vercel.app) |
| Backend API (Render) | [krikbuzz-umvl.onrender.com](https://krikbuzz-umvl.onrender.com) · [Health check](https://krikbuzz-umvl.onrender.com/api/health) |

Follow [DEPLOYMENT.md](./DEPLOYMENT.md) for deployment setup and configuration.

<p align="center">
  Live T20 scoring · AI commentary and Q&amp;A · Fan predictions · Interactive replays
</p>

<p align="center">
  <img src="docs/badges.svg" alt="React and TypeScript, Node.js, PostgreSQL, Redis, Docker" width="690" />
</p>

<p align="center">
  <a href="https://krikbuzz-mu.vercel.app/match/demo"><strong>Open live match</strong></a> &nbsp;·&nbsp;
  <a href="http://localhost:3020/match/demo">Local demo</a> &nbsp;·&nbsp;
  <a href="#quickstart">Quickstart</a> &nbsp;·&nbsp;
  <a href="ARCHITECTURE.md">Architecture</a> &nbsp;·&nbsp;
  <a href="#tested-performance">Test results</a> &nbsp;·&nbsp;
  <a href="EVALUATION.md">Evaluation guide</a>
</p>

![Krikbuzz Live desktop match centre showing the live simulated T20 score, commentary, next-over prediction, leaderboard and fan chat](docs/screenshots/match-centre.png)

*Actual web app running in the local Docker pilot. Match, score and leaderboard data are simulated.*

## Overview

Millions of cricket fans want instant score updates, context for every delivery, and a way to participate between balls. Krikbuzz Live brings those experiences into one mobile-first match centre. A looping Delhi vs Mumbai T20 simulator powers the match ID `demo`, with every delivery permanently sequenced so a fan can reconnect and recover the cricket they missed.

The project combines a **deterministic cricket engine**, **transactional event delivery**, **two WebSocket gateways**, and **AI grounded in committed match data**. Its signature experience, **Fork the Over**, lets fans explore alternate outcomes without changing the actual match, prediction results or rankings.

## Features

| Experience | What fans can do |
| --- | --- |
| Live match centre | Follow runs, wickets, legal-ball overs, run rate, extras, chase target, recent balls and full batting/bowling figures. |
| Real-time commentary | Read a delivery-specific AI commentary line as each ball arrives. Fresh generation runs asynchronously, with cached Gemini lines available immediately. |
| Next-over predictions | Predict `0-5`, `6-10` or `11+` runs before the target over begins and earn points on the live leaderboard. |
| Fan chat | Sign in, share reactions and see approved messages across both gateways. Chat includes shared rate limiting and Gemini moderation. |
| Ask the Match | Ask about the top scorer, run rate, recent over, wickets, boundaries or player figures. Answers derive from the stored scorecard. |
| Innings highlights | Review three score-derived takeaways from the latest completed innings, with Gemini selection when available. |
| Stadium effects | Watch perspective-rendered wicket, four and six scenes with optional crowd and impact sounds. |
| Replay Studio | Rewatch recent highlights, preview animations and explore hypothetical outcomes. |
| Mobile and offline | Use a responsive layout, respect reduced-motion preferences and reopen the last saved scorecard without a connection. |
| Accounts and control | Register or sign in as a fan. Administrators can pause, resume or step the simulator. |

<p align="center">
  <img src="docs/screenshots/mobile-live.png" alt="Mobile live match with scoreboard and ball-by-ball feed" width="30%" />
  &nbsp;
  <img src="docs/screenshots/mobile-scorecard.png" alt="Mobile batting and bowling scorecard" width="30%" />
  &nbsp;
  <img src="docs/screenshots/mobile-ask.png" alt="Mobile Ask the Match with voice input and grounded top scorer answer" width="30%" />
</p>
<p align="center"><em>Mobile live feed · Scorecard · Ask the Match</em></p>

## Signature feature — Fork the Over

An interactive what-if simulator built into the Replay Studio. Fans can revisit a turning point, change the result of a legal delivery, and see how the rest of that over would have played out under the same scoring rules.

<table>
<tr>
<td width="45%"><img src="docs/screenshots/replay-studio.png" alt="Replay Studio with animated six and Fork the Over showing actual 108/5 versus hypothetical 110/5" /></td>
<td valign="top">
  <h3>How it works</h3>
  <ol>
    <li>Open Replay Studio and freeze a snapshot of recent balls.</li>
    <li>Select a delivery with an available pre-ball score.</li>
    <li>Swap its result for a dot, single, double, four, six or bowled wicket.</li>
    <li>Replay the remaining known deliveries of the over through the shared cricket engine.</li>
    <li>Compare runs, wickets, scoring rate and chase requirements, then copy the scenario.</li>
  </ol>
  <p>Changes respect legal balls, free hits and early chase completion. The experiment runs locally in the browser and leaves the authoritative match intact.</p>
  <h3>Example from the screenshot</h3>
  <p>A four at 14.3 is replaced by a six. The score changes from <strong>108/5</strong> to <strong>110/5</strong>, and the run rate rises from <strong>7.45</strong> to <strong>7.59</strong>.</p>
</td>
</tr>
</table>

![Stadium replay illustrating the bowled dismissal, with the wicket breaking and OUT celebration](docs/screenshots/wicket-replay.png)

*Stylized cricket replays visualize the simulated outcome. Effects can be switched off, and reduced-motion settings are supported.*

## System architecture

The distributed Docker pilot runs as a modular TypeScript system with two independent API/WebSocket instances and a separate simulation worker. PostgreSQL holds authoritative state and durable events. Redis provides fast live distribution and shared rate-limit counters. The hosted showcase runs the API, WebSocket hub and simulator together on Render, with the frontend served by Vercel.

The [detailed architecture guide](ARCHITECTURE.md) explains both the publicly hosted showcase and the distributed Docker pilot, including scoring transactions, reconnect recovery, the database model, AI guardrails, security, and the scaling roadmap.

```mermaid
flowchart LR
    F["Fans<br/>React · Zustand · PWA"]
    subgraph Docker["Docker Compose · Local pilot"]
      subgraph GW["Shared API image"]
        A["Gateway A<br/>REST + WebSocket<br/>:3020"]
        B["Gateway B<br/>REST + WebSocket<br/>:3021"]
      end
      R[("Redis<br/>Pub/sub + counters<br/>AOF volume")]
      D[("PostgreSQL<br/>Score + events + users<br/>Persistent volume")]
      W["Simulation worker<br/>Scoring engine + outbox<br/>AI job processing"]
      M["One-shot migration<br/>Schema + grants"]
    end
    AI["Gemini<br/>Commentary · Q&A<br/>Moderation · Highlights"]

    F <-->|"HTTP / WS"| A
    F <-->|"HTTP / WS"| B
    A <-->|"Queries, writes and replay"| D
    B <-->|"Queries, writes and replay"| D
    A <-->|"Events + rate limits"| R
    B <-->|"Events + rate limits"| R
    W <-->|"Atomic delivery + jobs"| D
    W -->|"Publish committed events"| R
    M -->|"Schema and runtime role"| D
    W <-->|"Async inference"| AI
    A <-->|"Ask / moderate"| AI
    B <-->|"Ask / moderate"| AI

    classDef client fill:#213749,stroke:#5cdbcf,color:#f1f5fa
    classDef service fill:#213046,stroke:#7d9cba,color:#f1f5fa
    classDef store fill:#253b35,stroke:#b8f75a,color:#f1f5fa
    class F client
    class A,B,W,M,AI service
    class R,D store
```

### Technology stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Web client | React 19, TypeScript, Vite, Tailwind CSS | Fast responsive UI and presentation |
| Client state | Zustand, TanStack Query | Live feed state and API queries |
| Replays | Canvas 2D perspective rendering, Web Audio | Wicket/boundary animation and sound |
| API | Node.js 24, Express 5, Zod | HTTP contract and input validation |
| Real time | Native WebSocket via **ws**, Redis 7 | Fan-out across two gateways and recovery |
| Persistence | PostgreSQL 17, PGlite for standalone tests | Durable transactions and local development |
| Authentication | Argon2id, JWT, database role checks | Fan authentication and admin authorization |
| AI | Gemini provider adapter | Commentary, intent routing, moderation and summaries |
| Operations | Docker Compose, GitHub Actions | Reproducible deployment and continuous checks |
| QA | Vitest, Supertest, Playwright, k6 | Unit, contract, browser and load testing |

### Data model

| Tables | Responsibility and integrity rule |
| --- | --- |
| `matches`, `innings`, `overs` | Persist current state, innings and over snapshots. Each innings has a unique ID and each over is unique within an innings. |
| `balls` | Append committed delivery events with full score snapshots. Composite primary key on `(match_id, seq)`. |
| `users`, `predictions` | Unique email, hashed passwords and roles. One prediction per `(user_id, over_id)`, with points and settlement timestamp. |
| `chat` | Persist approved display names and messages. |
| `outbox`, `jobs` | Record unpublished events and retryable commentary work. |
| `summaries`, `simulator_status` | Persist three innings highlights and the simulator heartbeat. |

### 1. From a simulated ball to every connected fan

The worker ticks roughly every 2.4 seconds, obtains the simulator leadership lock and uses the pure scoring engine to compute the next state. A database transaction records the ball, updated innings and any prediction settlements, and inserts an outbox event.

```mermaid
sequenceDiagram
    participant W as Simulator worker
    participant P as PostgreSQL
    participant R as Redis
    participant G as Gateway A / B
    participant F as Fan browser
    W->>P: Lock match and apply next delivery
    Note over W,P: Score, sequence, prediction settlement and outbox commit together
    P-->>W: Committed delivery
    W->>R: Publish outbox event
    R-->>G: Live event
    G-->>F: WebSocket ball (seq = N)
    Note over F: Update score, recent balls and replay eligibility
    opt Connection interrupted
      F->>G: Reconnect with since=N
      G->>P: Read committed balls after N in order
      P-->>G: N+1, N+2, ... high watermark
      G-->>F: Replay missing deliveries
      G-->>F: Resume live fan-out
    end
```

**Why the sequence matters:** `seq` is monotonically increasing across innings and match cycles. The browser rejects duplicate or out-of-order deliveries, and every gateway checks the database watermark every 500 ms. A missed Redis message can therefore be recovered from PostgreSQL by sequence. Replay uses bounded batches and backpressure for slow clients.

### 2. Predictions and settlement

```mermaid
flowchart LR
    A["Open next over<br/>0-5 / 6-10 / 11+"] --> B["Authenticated pick<br/>One per fan and over"]
    B --> C["Target over starts<br/>Lock window"]
    C --> D["Over ends or innings closes"]
    D --> E["Atomic settlement<br/>10 / 3 / 0 points"]
    E --> F["Leaderboard update<br/>Broadcast to fans"]
```

The server determines the valid innings and next-over window, so the UI and client request cannot bypass locking. Picks are closed when scoring advances to the target over, including when its first delivery is a wide or no-ball. An exact bucket earns **10 points**, an adjacent bucket earns **3**, and any other result earns **0**. Settlement is idempotent. An unplayed target over earns zero, and a partially completed final over uses its actual runs.

### 3. AI with grounded match data

| AI capability | Workflow |
| --- | --- |
| Commentary | The ball outcome selects an immediate Gemini-generated cached line. A separate job asks Gemini for fresh text derived only from the ball data and publishes a later update when successful. |
| Ask the Match | A supported statistical intent is matched or classified by Gemini. The API reads a consistent PostgreSQL snapshot, computes the statistic, and inserts the result into an answer template. Unknown or unsupported questions receive a refusal. |
| Chat moderation | Validate input, enforce the shared 5-in-10-second limit, filter abuse and ask Gemini for a structured allow/block decision. If the provider fails, a secondary model is tried. The server publishes only approved messages. |
| Innings summary | The scoring engine stores verified facts at innings completion. Gemini may select three of them, with deterministic highlights available independently of inference. |

```mermaid
flowchart LR
    Q["Fan question"] --> I["Supported intent<br/>or Gemini classifier"]
    I -->|recognized| D[("Committed scorecard")]
    D --> C["Deterministic calculation"]
    C --> T["Answer template"]
    I -->|unsupported| X["Refuse politely"]
```

The live score is independent of model latency. Fresh AI calls use a configurable daily budget; cached commentary can repeat. Model-generated text can still be imperfect. Statistical answers use database-derived numbers.

## Tested performance

![Performance chart. 136 ms maximum delivery latency against a 1000 ms limit, 2.513 seconds between balls against a 3 second limit, and 350 of 350 checks passed.](docs/performance.svg)

| Verification | Observed result |
| --- | ---: |
| Final 50-client evaluator test | **350/350** delivery checks |
| Maximum live delivery delay (50 clients) | **136 ms** |
| Longest delivery interval | **2.513 s** |
| Scale test on both gateways | **1,000 concurrent sockets** |
| P99 latency (1,000-client run) | **189 ms** over 6,000 samples |
| Ordering and delivery errors in load tests | **0** observed |
| Engine and API tests | **8/8** passed |
| End-to-end browser tests | **3/3** passed |
| Automated browser task sessions | **17/17** passed |
| Isolated authenticated fans | **15/15** registered and correctly settled |
| Layout checks | **28** viewport/view combinations |
| Backup restoration | **35,417 deliveries** verified |
| Dependency audit at release | **0** reported vulnerabilities |

These measurements are from the reviewed local Docker pilot. Separate tests had different client counts and timing distributions. They demonstrate local system behavior under the tested conditions; remote latency, long-duration uptime and human satisfaction require independent verification.

### Reliability and safety

- **PostgreSQL is authoritative.** An atomic transaction and outbox prevent a committed delivery from being lost before publication.
- **Single simulator leader.** PostgreSQL advisory locking prevents two workers from generating concurrent deliveries.
- **Recoverable WebSockets.** Sequence replay, gap detection, duplicate handling, ping/pong and reconnect backoff protect live clients.
- **Server-side authorization.** Argon2id password hashes, signed JWTs and current database roles protect actions. Prediction uniqueness and settlement are enforced in storage.
- **Safe failure behavior.** Redis outage recovery, gateway/worker restart and moderation-provider failure were tested. Chat returns an error if moderation cannot decide safely.
- **Hardened containers.** A shared non-root, read-only app image, private database/cache network, restricted PostgreSQL runtime role and separate migration job reduce exposure. Redis AOF and PostgreSQL volumes preserve state.

See the complete [release review](RELEASE-REVIEW.md) for the QA findings, results and remaining release gates.

## Quickstart

### Prerequisites

- Node.js **24+** and npm.
- Docker Desktop or Docker Engine with Docker Compose.
- A Gemini API key for live AI inference and chat moderation (optional for the score, predictions and cached commentary).

### Start the two-gateway Docker pilot

Run from the repository root.

See [`.env.example`](.env.example) for the environment template. If you do not already have a `.env`, copy the template first (`cp .env.example .env` on Bash or `Copy-Item .env.example .env` in PowerShell). The setup script generates the local database passwords and signing secret, so leave the generated secret entries commented out in the template.

```bash
node setup-env.mjs
docker compose build api
docker compose up --no-build -d --wait
docker compose ps
```

The setup script generates missing local database passwords and a signing key in `.env`. Add your own Gemini credentials to that private file before starting the stack, or recreate the gateway and worker containers after adding them.

```dotenv
# Example only. setup-env.mjs generates the database and JWT secrets.
GEMINI_API_KEY=your_gemini_key
GEMINI_MODEL=gemini-3.1-flash-lite
GEMINI_FALLBACK_MODEL=gemini-flash-lite-latest
GEMINI_DAILY_LIMIT=200
COMMENTARY_LIMIT=40
```

| Local URL | Function |
| --- | --- |
| [localhost:3020/match/demo](http://localhost:3020/match/demo) | Primary match centre and API |
| [localhost:3021/match/demo](http://localhost:3021/match/demo) | Secondary gateway for scale-out/replay testing |
| [localhost:3020/leaderboard/demo](http://localhost:3020/leaderboard/demo) | Fan rankings |
| [localhost:3020/signup](http://localhost:3020/signup) | Fan registration |
| [localhost:3020/admin](http://localhost:3020/admin) | Admin simulation controls |
| [localhost:3020/api/health](http://localhost:3020/api/health) | API health |
| [localhost:3020/api/metrics](http://localhost:3020/api/metrics) | Operational metrics |

Check that all five long-running services are healthy and that the migration job exited successfully. Both gateways expose the same match and database.

```bash
npm ci
npm run check:docker
```

#### Grant admin access

Register a fan account, then promote its registered email with the one-shot migration service. Sign out and sign in again to obtain a new admin token.

```bash
docker compose run --rm --no-deps migrate node --import tsx admin.ts fan@example.org
```

Use `/admin` to pause, resume or step the simulation. Pause before stepping manually.

### Reviewer test login

For a quick anonymous walkthrough, watch several deliveries, switch to the scorecard, and open Replay Studio. Sign in when you are ready to try predictions and fan chat.

The match, leaderboard, and Ask the Match are available without signing in. To evaluate predictions and fan chat, open the [public sign-up page](https://krikbuzz-mu.vercel.app/signup) or `/signup` on the local instance and create an isolated fan account. Example test inputs (choose a unique email if already registered):

| Field | Example |
| --- | --- |
| Display name | Challenge Reviewer |
| Email | reviewer-001@example.org |
| Password | `ExampleReviewer123!` |

These are sample registration inputs. After creating the account, use the same email and password to sign in. Each reviewer can register a separate account to avoid the one-prediction-per-over constraint on a shared login. For admin-only testing, use the local promotion procedure above to create an administrator from your own test account.

#### Stop or inspect the pilot

```bash
docker compose logs -f api api2 worker
docker compose down
```

The named PostgreSQL and Redis volumes persist across a normal shutdown. Keep `.env`, database snapshots and backup files private. Avoid volume deletion when retaining match history.

### Standalone development (without Docker)

```bash
npm ci
npm run build
npm start
```

Open [localhost:3010/match/demo](http://localhost:3010/match/demo). This mode uses PGlite in `data-live` with the simulator inside the API process; use one process per data directory. Set `DATA_DIR` to an unsynced directory if the repo is cloud-synced. It maintains a separate match history from Docker. The standalone process reads environment variables from the shell, and its local JWT secret changes on restart unless `JWT_SECRET` is set.

## API contract

The app follows the evaluator's HTTP and WebSocket shapes. All protected actions require a Bearer token from signup or login. The current match ID is `demo`.

| Method | Endpoint | Access / purpose |
| --- | --- | --- |
| GET | `/api/health` | Public. Returns `{"status":"ok"}` after a database check. |
| POST | `/api/auth/signup` | Public. `email`, `password`, `name` → `token`, `user`. |
| POST | `/api/auth/login` | Public. `email`, `password` → `token`, `user`. |
| GET | `/api/matches` | Public. Match, score, current innings ID and prediction window. |
| GET | `/api/matches/demo/balls?since=0` | Public. `{balls:[...]}` after the requested sequence. |
| WS | `/ws?matchId=demo&since=0` | Public. Historical replay followed by live events. |
| POST | `/api/matches/demo/predictions` | Fan. `innings`, `over`, `bucket`. |
| GET | `/api/matches/demo/leaderboard` | Public. Ranked points and prediction counts. |
| POST | `/api/matches/demo/chat` | Fan. `text`; blocked abuse is HTTP 422. |
| POST | `/api/matches/demo/ask` | Public. `question` → `{"answer":"..."}`. Rate-limited. |
| POST | `/api/matches/demo/simulate` | Admin. `action` = pause, resume or step. |
| GET | `/api/matches/demo/summary` | Public. Latest completed innings and three highlights. |

A live ball message includes `type: "ball"`, the increasing `seq`, innings/over/ball identifiers, batter and bowler, runs, extras, legality, wicket flag and the resulting score snapshot. Additional event types include commentary, chat, prediction status, leaderboard updates and innings summaries. Ball history is streamed in internal batches up to a committed high watermark.

For request details and interview walkthroughs, see [EVALUATION.md](EVALUATION.md).

## Repository map

```text
Krikbuzz/
├── main.tsx, style.css, moments.css   # Match centre and responsive UI
├── Moments.tsx, arena.ts, replay.ts  # Replays, effects and Fork the Over
├── engine.ts                        # Deterministic T20 scoring engine
├── server.ts                        # REST API and WebSocket gateway
├── db.ts, schema.sql, migrations/    # Persistence, constraints and outbox
├── provision.ts, admin.ts            # Schema/role provisioning and admin CLI
├── worker.ts                        # Simulator leadership and event publisher
├── ai.ts, stats.ts, commentary.ts   # Gemini adapter and grounded answers
├── public/                          # PWA shell, manifest and app assets
├── engine.test.ts, live.spec.ts      # Unit, API and browser regression tests
├── evaluation.mjs, verify.mjs       # Contract/load tests
├── qa-sessions.mjs, pilot-test.mjs   # Multi-session and isolated fan tests
├── recovery.mjs, audit-history.mjs   # Failure recovery and score replay
├── Dockerfile, compose.yaml         # Local multi-instance deployment
├── deploy.ps1, backup.ps1           # Windows rollout and verified backup
├── .github/workflows/check.yml       # CI verification workflow
└── docs/                            # Diagrams and actual app screenshots
```

## Testing and operations

Run the following from the repository root with dependencies installed. The live tests target the local pilot on ports 3020 and 3021.

| Command | What it verifies |
| --- | --- |
| `npm test` | Cricket rules, auth, API contract, prediction locking and settlement, AI failures and replay. |
| `npm run build` | TypeScript and production frontend compilation. |
| `npm run check:docker` | Container health, SQL permissions, headers and simulator progress. |
| `npm run evaluate` | Strict 50-client delivery delay, order and completeness. |
| `node verify.mjs --load` | 1,000 simultaneous WebSocket connections. |
| `node verify.mjs` | Cross-gateway identity, predictions, rate limit, valid chat and grounded Ask. |
| `npm run sessions` | 17 isolated browser journeys on narrow mobile through desktop. |
| `node pilot-test.mjs` | Isolated 15-account predictions and Redis outage recovery. |
| `node audit-history.mjs` | Recompute the stored score history from the first delivery. |
| `node recovery.mjs` | Gateway/worker restart and two-worker leadership. |

For Playwright browser tests on the Docker app, set `TEST_URL=http://127.0.0.1:3020` in your shell and run `npm run e2e`. The suite uses Edge on Windows and Playwright Chromium on Linux. Install the browser with `npx playwright install chromium` if needed on Linux.

Some integration tests create synthetic accounts and picks, and recovery tests deliberately interrupt local services. Run these against a pilot or isolated test instance only.

**Deployment and backup** — On Windows, `./deploy.ps1` installs dependencies, builds and tests, verifies a database backup, deploys a tagged image and runs the health and timing checks. `./backup.ps1` creates a private archive, verifies its checksum and restores it to a separate verification database. The rollback branch reverts the app image and assumes a compatible schema. CI builds and tests an ephemeral Docker stack; no hosted CD target has been configured.

## Requirement coverage and release status

| Hackathon requirement | Current evidence |
| --- | --- |
| M1 — Auth and roles | Local tests passed |
| M2 — Always-live feed and data model | Local tests passed |
| M3 — Real-time fan-out and reconnect | 50-client target passed locally; 1,000-client load run passed |
| M4 — Predictions and rankings | Concurrent pick, settlement and 15-account tests passed |
| M5 — Fan chat and moderation | Rate limit, Gemini moderation and cross-gateway delivery passed locally |
| M6 — AI commentary and grounded Q&A | Grounded answers and async commentary implemented; fresh inference for every ball depends on provider budget |
| M7 — Product quality | Responsive, keyboard, degraded-network and offline browser checks passed |
| G1 — Two instances with Redis | Verified locally |
| G2 — Three innings highlights | Verified; AI selection depends on provider availability |

**Bonus experiences** include the offline PWA scorecard, voice-enabled Ask on supported browsers, opt-in wicket notifications while the page is connected, animated stadium replays and Fork the Over.

### AI usage disclosure

| AI system | Use in this project | Verification / limits |
| --- | --- | --- |
| Gemini (runtime) | Async ball commentary, chat moderation, question intent classification, and extractive innings highlights. | Provider calls are budgeted and validated; match scores and statistical answers are computed from stored state. |
| OpenAI Codex (development assistance) | Assisted with implementation, code review, debugging WebSocket and offline behavior, testing, deployment configuration, and technical documentation. | Changes were reviewed against the evaluator contract, automated tests, and live demo checks. See the repository commits and [release review](RELEASE-REVIEW.md). |

This records the AI-assisted work observed during development. Provider request budgets, architecture guardrails, and known limitations are described in [ARCHITECTURE.md](ARCHITECTURE.md#8-ai-architecture-and-guardrails). No credentials or private prompts are included.

### Known limits and next milestones

- The public showcase runs on Vercel and Render; the local Docker pilot demonstrates two gateways with Redis. The hosted CI workflow and a 50-client public delivery check passed. The free hosting tier limits continuous availability, and absolute remote delivery latency requires synchronized clocks.
- AI requests have a daily budget of 200 attempts by default. Commentary has a lower cap of 40. Summary and Q&A classification also have sublimits to leave capacity for moderation. Provider outages or exhaustion may temporarily disable chat; cached commentary and deterministic score updates continue. Fresh inference for every ball requires appropriate capacity and spend.
- Cricket rules cover numbered players, rotating bowlers, bowled wickets and simplified single-run extras. Combined extras, DLS, other dismissals and real feeds are outside the current simulator.
- Voice Ask requires a compatible browser and microphone permission. Wicket notifications currently work while the app is connected. Background Web Push remains a future milestone.
- The automated sessions verify functional journeys. A real 15-person usability study and manual assistive-technology checks remain pending. The [participant study guide](USER-TESTING.md) is ready.
- At 100,000 fans, network egress, per-viewer polling and concurrent replay queries need further measurement. A public deployment needs a WebSocket-capable load balancer, autoscaling, shared snapshot/replay caching and monitoring.

## Further documentation

| Guide | Contents |
| --- | --- |
| [System architecture](ARCHITECTURE.md) | Detailed deployment, components, data model, event flows, AI, reliability and scalability |
| [Evaluation guide](EVALUATION.md) | Exact API contracts, walkthrough questions and judging evidence |
| [Release review](RELEASE-REVIEW.md) | QA results, architectural review, DevOps checks and release gates |
| [Roadmap audit](ROADMAP.md) | Eight-sprint scope, implementation and remaining work |
| [Usability study](USER-TESTING.md) | Real fan testing tasks and survey |
