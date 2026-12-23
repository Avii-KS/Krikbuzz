<p align="center">
  <img src="public/ball.svg" alt="Krikbuzz Live logo" width="64" height="64" />
</p>
<h1 align="center">Krikbuzz Live · System Architecture</h1>
<p align="center"><strong>Real-time cricket scoring, recoverable event delivery, and grounded AI</strong></p>
<p align="center">
  <a href="README.md">Project overview</a> &nbsp;·&nbsp;
  <a href="https://krikbuzz-mu.vercel.app">Live match centre</a> &nbsp;·&nbsp;
  <a href="https://krikbuzz-umvl.onrender.com/api/health">API health</a> &nbsp;·&nbsp;
  <a href="https://github.com/Avii-KS/Krikbuzz/actions">CI evidence</a>
</p>

## Contents

- [System goals and design decisions](#1-system-goals-and-design-decisions)
- [Deployment architecture](#2-deployment-architecture)
- [Component boundaries and technology choices](#3-component-boundaries-and-technology-choices)
- [Data architecture and scoring invariants](#4-data-architecture-and-scoring-invariants)
- [Ball delivery lifecycle](#5-ball-delivery-lifecycle)
- [WebSocket recovery and consistency](#6-websocket-recovery-and-consistency)
- [Predictions, authentication, and fan chat](#7-predictions-authentication-and-fan-chat)
- [AI architecture and guardrails](#8-ai-architecture-and-guardrails)
- [Frontend, offline experience, and replay](#9-frontend-offline-experience-and-replay)
- [API and event contracts](#10-api-and-event-contracts)
- [Security, reliability, and operations](#11-security-reliability-and-operations)
- [Performance evidence and scaling](#12-performance-evidence-and-scaling)
- [Trade-offs and walkthrough questions](#13-trade-offs-and-walkthrough-questions)

## 1. System goals and design decisions

Krikbuzz Live is a mobile-first match centre for a continuously simulated Delhi vs Mumbai T20 match identified by `demo`. It combines a deterministic cricket scoring engine, a persistent delivery history, native WebSockets, authenticated predictions, fan chat, AI commentary, and statistical Q&A.

The application has a single authoritative score per match. The simulator produces delivery outcomes, the engine calculates the next score, PostgreSQL commits the resulting state and event, and gateways distribute that event to fans. AI work is asynchronous and cannot delay the scoring transaction.

### Design objectives

| Objective | Target or design response |
| --- | --- |
| Responsive live match | Target one delivery every 2.4 seconds, with a challenge limit of 3 seconds while the simulator is running. |
| Low-latency updates | Native WebSocket connections, event-driven broadcasts, and a challenge target of under 1 second to every connected client. |
| Recoverable history | Monotonically increasing ball sequence, persisted score snapshots, ordered replay after a supplied cursor, and gap detection. |
| Correct cricket state | Pure scoring function, legal delivery accounting, strike rotation, wickets, chase completion, and atomic persistence. |
| Fair predictions | Server-controlled over windows, one pick per user per over, transactional settlement, and deterministic points. |
| Grounded intelligence | Model calls for language tasks, database-derived statistics, validated output, and safe fallback behavior. |
| Operational simplicity | One TypeScript repository, one shared application image, and a scalable separation between the simulation worker and WebSocket gateways. |

![Desktop match centre with the current score, predictions, rankings and fan chat](docs/screenshots/match-centre.png)

*Match centre from the local Docker pilot. The match and its scores are simulated.*

## 2. Deployment architecture

The repository supports two complementary deployment models. The publicly hosted showcase prioritizes inexpensive operation. The Docker Compose pilot demonstrates the distributed architecture used for scale-out and recovery tests.

### Public showcase · Vercel + Render

```mermaid
flowchart TD
    Fan["Fan browser<br/>Mobile or desktop"]
    FE["Vercel<br/>React SPA and static assets"]
    subgraph Render["Render · single web service"]
        API["Express REST API<br/>Auth, predictions, chat, Q&A"]
        WS["Native WebSocket hub<br/>Replay and live broadcasts"]
        Worker["Embedded simulator worker<br/>Scoring, outbox and AI jobs"]
    end
    PG[("Managed PostgreSQL<br/>Score and durable history")]
    AI["Gemini API"]

    Fan -->|"Load HTML, JS and CSS"| FE
    Fan <-->|"HTTPS REST"| API
    Fan <-->|"WSS /ws"| WS
    API -->|"Reads and authenticated writes"| PG
    Worker -->|"Atomic scoring and outbox"| PG
    Worker -->|"In-process fan-out"| WS
    WS -->|"History and watermark"| PG
    API <-->|"Q&A classification and moderation"| AI
    Worker <-->|"Async commentary and highlights"| AI

    classDef client fill:#213749,stroke:#5cdbcf,color:#f1f5fa
    classDef compute fill:#213046,stroke:#7d9cba,color:#f1f5fa
    classDef store fill:#253b35,stroke:#b8f75a,color:#f1f5fa
    class Fan,FE client
    class API,WS,Worker,AI compute
    class PG store
```

- **Frontend:** [krikbuzz-mu.vercel.app](https://krikbuzz-mu.vercel.app) serves the compiled Vite application.
- **Backend:** [krikbuzz-umvl.onrender.com](https://krikbuzz-umvl.onrender.com) accepts REST and WebSocket connections on the same service.
- **Database:** managed PostgreSQL is accessed from the backend through its configured connection string.
- **Simulator:** when `REDIS_URL` is absent, the API starts the worker in its own process and publishes events directly to its WebSocket hub.

The public deployment review confirmed `redis: null` in the API metrics. Shared Redis fan-out is demonstrated by the separate Docker deployment below. Render's free tier can pause the service while idle, and its free PostgreSQL plan has a time limit. See [Render's free instance limitations](https://render.com/docs/free) and the [deployment guide](DEPLOYMENT.md).

### Distributed pilot · Docker Compose

```mermaid
flowchart TD
    Fan["React clients<br/>One connection per viewing session"]
    subgraph Docker["Docker Compose private service network"]
        A["Gateway A<br/>REST + WebSocket · host 3020"]
        B["Gateway B<br/>REST + WebSocket · host 3021"]
        W["Simulation worker<br/>Scoring, outbox and AI jobs"]
        R[("Redis 7<br/>Pub/sub and rate limits<br/>AOF volume")]
        P[("PostgreSQL 17<br/>Persistent volume")]
        M["One-shot migration<br/>Schema and database grants"]
    end
    AI["Gemini API"]

    Fan <-->|"HTTP / WS"| A
    Fan <-->|"HTTP / WS"| B
    A <-->|"Reads, writes and replay"| P
    B <-->|"Reads, writes and replay"| P
    W <-->|"Commit delivery and read jobs"| P
    W -->|"Publish to live channel"| R
    R -->|"Subscribe"| A
    R -->|"Subscribe"| B
    A <-->|"Shared counters"| R
    B <-->|"Shared counters"| R
    M -->|"Provision before startup"| P
    W <-->|"Asynchronous inference"| AI
    A <-->|"Ask and moderate"| AI
    B <-->|"Ask and moderate"| AI

    classDef client fill:#213749,stroke:#5cdbcf,color:#f1f5fa
    classDef compute fill:#213046,stroke:#7d9cba,color:#f1f5fa
    classDef store fill:#253b35,stroke:#b8f75a,color:#f1f5fa
    class Fan client
    class A,B,W,M,AI compute
    class R,P store
```

| Service | Responsibility |
| --- | --- |
| `api`, `api2` | Independently running gateways, each serving the SPA, REST routes, and the WebSocket hub. |
| `worker` | Simulator, outbox dispatcher, commentary generation, and innings summary processing. |
| `db` | Shared authoritative PostgreSQL storage, protected by transactions and a persistent volume. |
| `cache` | Redis pub/sub, shared rate-limit counters, and AI budget counters. Its volume uses append-only persistence. |
| `migrate` | Initializes the schema and database permissions before long-running services start. |

Both gateways run from the same application image and subscribe to the Redis `live` channel. The worker holds a PostgreSQL advisory leadership lock so additional worker instances cannot advance the simulation concurrently. Redis and PostgreSQL are internal services, and the two local gateway ports bind to loopback.

The Compose pilot is defined in [compose.yaml](compose.yaml). An additional hosted Blueprint configuration exists in [render.yaml](render.yaml) as a starting point for a separate worker deployment. Set `HOST=0.0.0.0` on its API service and `WORKER=1` on its background worker, and select appropriate service plans before using that configuration. The currently working showcase uses the single web service shown above.

### Deployment mode comparison

| | Public showcase | Distributed Docker pilot | Standalone development |
| --- | --- | --- | --- |
| Frontend | Vercel SPA | Express serves the built SPA | Express serves the built SPA |
| API and WebSockets | One Render service | Two gateways | One local process |
| Simulator | Inside API process | Separate worker | Inside API process |
| Durable storage | Managed PostgreSQL | PostgreSQL volume | Local PGlite store |
| Broadcast | In-process | Redis pub/sub | In-process |
| Rate-limit counters | Process memory | Shared Redis | Process memory |
| Purpose | Resume and challenge demo | Distributed behavior and resilience testing | Lightweight development |

## 3. Component boundaries and technology choices

Krikbuzz Live follows a modular design with domain logic separated from transport, persistence, and external AI services. TypeScript modules are shared where the domain rules genuinely overlap, especially between the authoritative match simulator and browser-side replay.

```mermaid
flowchart LR
    UI["main.tsx<br/>Views and user actions"]
    Replay["Moments.tsx / replay.ts<br/>Replay and what-if"]
    Arena["arena.ts<br/>Canvas and audio"]
    Domain["engine.ts<br/>Pure scoring rules"]
    HTTP["server.ts<br/>REST and WebSocket"]
    DB["db.ts<br/>Transactions and queries"]
    Worker["worker.ts<br/>Simulation and outbox"]
    Stats["stats.ts<br/>Grounded calculations"]
    AI["ai.ts<br/>Provider adapter"]
    Cached["commentary.ts<br/>Cached outcome lines"]

    UI -->|"HTTP / WebSocket"| HTTP
    UI --> Replay
    Replay --> Domain
    Replay --> Arena
    HTTP --> DB
    HTTP --> Stats
    HTTP --> AI
    Worker --> DB
    Worker --> AI
    DB --> Domain
    DB --> Cached
    Stats --> AI
    Stats --> DB
```

*Arrows represent principal dependencies and runtime interactions. The browser imports the deterministic scoring engine for replay; authoritative writes happen in backend modules.*

| Layer | Technologies | Why this choice |
| --- | --- | --- |
| Frontend | React, Vite, TypeScript, Tailwind CSS | Lightweight application shell with responsive, interactive screens. |
| State | Zustand, TanStack Query | Separate streaming feed state from REST data retrieval and caching. |
| Transport | Express, native `ws` | REST for commands and queries, persistent WebSockets for pushed events. |
| Domain | Pure TypeScript functions | Reproducible scoring, straightforward testing, and shared rules for replay. |
| Storage | PostgreSQL, node-postgres | Transactions, uniqueness constraints, ordered history, and role permissions. |
| Distribution | Redis | Simple cross-gateway fan-out and shared counters without introducing a larger messaging platform. |
| AI | Gemini through a provider adapter | Isolate external inference, timeouts, validation, and budgets from the scoring engine. |
| Security | Zod, Argon2id, JWT | Validated request shapes, password hashing, signed identity and server-side authorization. |
| Delivery | Docker, Compose, GitHub Actions | Reproducible runtime and automated integration checks. |

### Source code map

| Files | Responsibility |
| --- | --- |
| [engine.ts](engine.ts) | Cricket outcomes, score transitions, prediction windows, and points. |
| [db.ts](db.ts) | PostgreSQL/PGlite adapter, transactions, score persistence, outbox and settlement. |
| [server.ts](server.ts) | HTTP routes, auth checks, CORS, rate limits, and WebSocket recovery. |
| [worker.ts](worker.ts) | Simulator leadership, scheduling, event publication and AI loops. |
| [ai.ts](ai.ts), [stats.ts](stats.ts), [commentary.ts](commentary.ts) | Inference, moderation, deterministic statistics and commentary fallback. |
| [main.tsx](main.tsx), [style.css](style.css) | Match centre, auth forms, predictions, chat, rankings, and mobile layouts. |
| [Moments.tsx](Moments.tsx), [replay.ts](replay.ts), [arena.ts](arena.ts) | Replay Studio, alternative outcomes, stadium animation and sound. |
| [public/sw.js](public/sw.js) | Service worker for the application shell and cached static assets. |
| [schema.sql](schema.sql), [migrations/001.sql](migrations/001.sql), [provision.ts](provision.ts) | Database structure, migrations, and restricted runtime permissions. |
| [Dockerfile](Dockerfile), [compose.yaml](compose.yaml), [check.yml](.github/workflows/check.yml) | Container image, multi-service pilot, and CI pipeline. |

## 4. Data architecture and scoring invariants

PostgreSQL stores the current match snapshot and every simulated delivery. Each ball includes its own post-delivery score snapshot, making history queries and reconnect recovery possible without regenerating historical outcomes.

```mermaid
erDiagram
    MATCHES ||..o{ INNINGS : "logical match"
    MATCHES ||..o{ BALLS : "match_id"
    INNINGS ||..o{ BALLS : "innings in event data"
    INNINGS ||..o{ OVERS : "innings_id"
    USERS ||--o{ PREDICTIONS : "user_id"
    OVERS ||--o{ PREDICTIONS : "over_id"
    INNINGS ||..o| SUMMARIES : "innings_id"
    BALLS ||..o| JOBS : "seq"

    MATCHES {
        text id PK
        jsonb state
        boolean paused
        bigint due
    }
    INNINGS {
        int id PK
        jsonb state
    }
    BALLS {
        text match_id PK
        int seq PK
        jsonb data
        text ai
    }
    OVERS {
        text id PK
        int innings_id
        int over_no
        int runs
    }
    USERS {
        int id PK
        text email UK
        text name
        text password
        text role
    }
    PREDICTIONS {
        int user_id PK, FK
        text over_id PK, FK
        text bucket
        int points
        timestamp settled_at
    }
    SUMMARIES {
        int innings_id PK
        jsonb highlights
        boolean generated
    }
    JOBS {
        int seq PK
        int attempts
        bigint due
    }
```

*The diagram is based on the implemented schema. Only the `predictions` references to users and overs are SQL foreign keys. Other associations are maintained by application logic. The current API supports one match ID.*

Additional storage entities:

| Table | Purpose |
| --- | --- |
| `chat` | Message ID, display name, and approved text for the demo match. |
| `outbox` | Ordered publishable events and a flag indicating whether publication completed. |
| `simulator_status` | Simulator heartbeat for operational checks. |
| `migrations` | Applied schema versions. |

### Integrity rules

| Invariant | Enforcement |
| --- | --- |
| One current score per match | Match row lock inside the scoring transaction. |
| Every simulated delivery has a unique sequence | The engine advances `state.seq` once per delivery and the ball table uses `(match_id, seq)` as its primary key. |
| Legal ball count is accurate | Wides and no-balls add runs without incrementing legal deliveries; byes and leg-byes count as legal deliveries. |
| Ball history matches the displayed score | Each persisted ball contains the next complete score, including batting and bowling figures. |
| One prediction per user per over | Composite prediction key `(user_id, over_id)`. |
| Over identifiers never collide across innings | Unique `(innings_id, over_no)` and an innings identifier that increases across cycles. |
| Prediction settlement runs once | SQL updates only predictions whose points are still null. |
| Exactly three stored summary highlights | Database check on the JSON array length. |

### Match state lifecycle

```mermaid
stateDiagram-v2
    [*] --> Delhi
    state "Delhi batting" as Delhi
    state "Mumbai chasing" as Mumbai
    state "Match complete" as Complete
    Delhi --> Mumbai: First innings complete
    Mumbai --> Complete: Target reached or innings complete
    Complete --> Delhi: Begin next match cycle
```

An innings completes after 120 legal deliveries, 10 wickets, or (in the chase) reaching the target. The next cycle receives a new innings ID and resets the scorecard while preserving the ball sequence. The engine uses numbered players, five rotating bowlers, simplified extras, and bowled dismissals. The scoring scope is intentionally a simulated T20 subset of the full cricket rulebook.

## 5. Ball delivery lifecycle

The simulator polls approximately every 200 ms, advances only when the next delivery is due, and schedules the following delivery for roughly 2.4 seconds later. In PostgreSQL mode it holds advisory lock 208 to establish a single active simulator leader. The scoring transaction additionally locks the match row.

```mermaid
sequenceDiagram
    autonumber
    participant W as Simulator worker
    participant E as Cricket engine
    participant P as PostgreSQL
    participant O as Outbox dispatcher
    participant R as Redis
    participant G as Gateway
    participant F as Fan

    W->>P: Check due time and lock match row
    W->>E: Apply generated delivery to committed state
    E-->>W: Next score and event with seq=N
    W->>P: Write ball, score, innings and over
    W->>P: Settle eligible predictions and insert outbox event
    Note over W,P: All scoring writes commit in one transaction
    O->>P: Read unpublished events in batches
    O->>R: Publish event to live channel
    R-->>G: Ball event with seq=N
    G-->>F: WebSocket delivery
    O->>P: Mark event as published
    Note over F: Merge by sequence and render the score
```

In the single-service deployment, the dispatch step invokes the WebSocket broadcast function directly instead of using Redis. AI jobs are inserted with the ball transaction when a Gemini key is configured, then processed independently.

### Why a transactional outbox?

If the scoring transaction committed a ball and the process crashed before broadcasting it, the ball would still be present in PostgreSQL along with its unpublished outbox row. The dispatcher can publish pending rows after recovery. The database history also allows clients to recover when a Redis notification was missed.

The outbox supports retryable publication. A failure after publication and before marking a row published can produce a duplicate event. Sequence checking on ball events makes repeated delivery safe for connected viewers. This is an at-least-once publication design with ordered ball reconstruction from durable storage.

## 6. WebSocket recovery and consistency

Each gateway maintains a cursor for every subscribed socket and a high watermark representing the latest known sequence. It accepts public subscriptions to `/ws?matchId=demo&since=<seq>`; a valid cursor is a non-negative integer.

### Reconnect example

```mermaid
sequenceDiagram
    participant F as Fan browser
    participant G as WebSocket gateway
    participant P as PostgreSQL

    G-->>F: Ball 120
    Note over F: Last accepted cursor = 120
    Note over F,G: Connection lost while balls 121-123 are committed
    F->>G: Reconnect with since=120
    G->>P: Read committed balls after 120
    P-->>G: 121, 122, 123
    G-->>F: Ball 121
    G-->>F: Ball 122
    G-->>F: Ball 123
    Note over G,F: Cursor reaches current high watermark
    G-->>F: Ball 124 (new live event)
    Note over F: Next expected sequence = 125
```

#### Gateway behavior

- Fetch history in ascending sequence order, in bounded batches of 300 rows.
- Maintain a per-socket recovery guard. While that socket is replaying balls, new ball events advance the watermark and are caught through history.
- Send immediately when a live ball is exactly the next expected sequence; otherwise trigger catch-up.
- Check the database watermark approximately every 500 ms so missing Redis publications can be repaired.
- Pace replay when a socket has more than 512 KiB queued, terminate excessively buffered sockets, and use WebSocket ping/pong checks at 30-second intervals.

#### Browser behavior

- On a fresh page, fetch the current match and up to the last 50 deliveries as a starting window.
- During a connected session, retain the latest accepted WebSocket sequence. Reconnect with that cursor and reject duplicate or out-of-order ball messages.
- Merge REST history and WebSocket data by sequence into a bounded feed of up to 80 deliveries.
- Apply exponential retry delays with jitter, reset the delay on reconnection, and invalidate stale connection attempts when network status changes.
- Cache the recent feed and last public score snapshot locally. After a full reload the app establishes a new recent history window, while the full missed range remains available through the server's replay contract.

The guaranteed sequence applies to ball events. Chat, ranking changes, commentary, and summaries carry their own event types and use REST refreshes or sequence-specific patches to recover the corresponding view.

## 7. Predictions, authentication, and fan chat

### Predictions and leaderboard

Fans predict the runs of the next over during an earlier over. The server accepts one of three buckets using the current innings ID and one-based target over number. The implemented window offers overs 2 through 20; there is no pre-innings opening window for over 1.

```mermaid
flowchart TD
    Pick["Fan submits prediction"]
    Auth{"Valid bearer token and account?"}
    Lock["Lock current match row"]
    Window{"Requested over is open?"}
    Insert["Insert unique user / over prediction"]
    Conflict["Reject duplicate or closed window · 409"]
    Deny["Reject invalid identity · 401"]
    End["Target over ends or innings closes"]
    Settle["Calculate correct / adjacent / other points"]
    Board["Update stored totals and publish leaderboard event"]

    Pick --> Auth
    Auth -->|Yes| Lock
    Auth -->|No| Deny
    Lock --> Window
    Window -->|Yes| Insert
    Window -->|No| Conflict
    Insert -->|Duplicate| Conflict
    Insert -->|Accepted| End
    End --> Settle --> Board
```

| Predicted bucket | Actual 0–5 runs | Actual 6–10 runs | Actual 11+ runs |
| --- | ---: | ---: | ---: |
| `0-5` | 10 | 3 | 0 |
| `6-10` | 3 | 10 | 3 |
| `11+` | 0 | 3 | 10 |

The prediction write and the simulator both lock the match row, preventing the client from winning a timing race after the window has closed. At over completion, points and the event announcing the updated leaderboard are committed together with the scoring transaction. Unplayed future-over predictions settle to zero when an innings ends. Rankings aggregate settled predictions, ordered by points and then user ID, and return the top 50.

### Identity and role enforcement

```mermaid
sequenceDiagram
    participant F as Fan
    participant A as Auth API
    participant P as PostgreSQL
    participant S as Protected handler

    F->>A: POST signup or login
    A->>A: Validate input and hash or verify password
    A->>P: Create or read user record
    P-->>A: User identity and role
    A-->>F: Signed JWT and public user profile
    F->>S: Command with Authorization Bearer token
    S->>S: Verify signature and expiration
    S->>P: Read current role
    alt Authorized fan or admin
        S-->>F: Execute permitted operation
    else Invalid token or insufficient role
        S-->>F: HTTP 401 or 403
    end
```

Sign-up assigns the default `fan` role. Administrator access is provisioned separately, and the simulator route verifies both the token's admin claim and the current database role. Tokens expire after eight hours. Passwords use Argon2id, and returned profiles omit hashes.

### Fan chat

```mermaid
flowchart TD
    F["Authenticated message"]
    V["Validate identity, text and size"]
    R{"Within 5 requests / 10 s?"}
    Rules{"Pass URL and abuse filter?"}
    AI["Gemini structured moderation"]
    Decision{"Allowed?"}
    P[("Persist chat and outbox<br/>One transaction")]
    S["Broadcast chat event<br/>Fans refresh recent messages"]
    Limit["HTTP 429"]
    Block["HTTP 422"]
    Failure["HTTP 503<br/>Provider decision unavailable"]

    F --> V --> R
    R -->|No| Limit
    R -->|Yes| Rules
    Rules -->|No| Block
    Rules -->|Yes| AI --> Decision
    Decision -->|Yes| P --> S
    Decision -->|No| Block
    Decision -->|Unavailable| Failure
```

Chat text is limited to 240 characters. In Redis mode the rate limit is shared across gateways through a rolling counter. The single-service demo uses a process-local window. In hosted PostgreSQL mode approved chat depends on a configured, available moderation provider. A provider failure results in a safe rejection rather than an unmoderated public message.

## 8. AI architecture and guardrails

Gemini provides language intelligence through a provider adapter in [ai.ts](ai.ts). The scoring engine and database remain responsible for all authoritative numeric match state.

### Asynchronous commentary

```mermaid
flowchart TD
    Ball["Committed ball outcome"]
    Cached["Select outcome-specific cached commentary"]
    Live["Publish ball and score immediately"]
    Job[("Persist commentary job")]
    W["AI worker<br/>Claim job and check budget"]
    Gemini["Gemini generates a short line<br/>Ball data only"]
    Valid{"Valid output?"}
    Update["Store commentary and publish patch by seq"]
    Keep["Keep cached line<br/>Retry within limits"]

    Ball --> Cached --> Live
    Ball -->|"If AI is configured"| Job
    Job --> W --> Gemini --> Valid
    Valid -->|Yes| Update
    Valid -->|No or timeout| Keep
```

Cached, outcome-specific Gemini lines provide immediate commentary with each ball. Fresh inference happens in a separate worker loop. Jobs have retry and age limits, and generated text is checked for length, digits, line breaks, and URLs. A successful result updates the stored commentary and sends a `commentary` event keyed to the original ball sequence.

Default application budgets are 200 Gemini attempts per day, with a commentary cap of 40 and sublimits for Q&A classification and summary selection. They use shared Redis counters in the distributed pilot and in-memory counters in single-process mode. Consequently, distinct fresh Gemini generation for every delivery throughout a full day would need additional provider capacity. The cached fallback keeps every ball accompanied by commentary even when the cap is reached.

### Ask the Match · grounded statistical Q&A

```mermaid
flowchart TD
    Q["Fan question or voice transcription"]
    Input["Validate request and reject unsupported scope"]
    Intent{"Recognized statistical intent?"}
    Classify["Optional Gemini classification<br/>Approved intent codes only"]
    Route{"Valid supported intent?"}
    Data[("PostgreSQL snapshot<br/>Current innings and events")]
    Compute["Deterministic TypeScript calculations"]
    Answer["Answer template with stored values"]
    Refuse["Refuse unavailable information"]

    Q --> Input
    Input -->|Unsupported| Refuse
    Input -->|Valid| Intent
    Intent -->|Yes| Data
    Intent -->|No| Classify --> Route
    Route -->|Yes| Data
    Route -->|No| Refuse
    Data --> Compute --> Answer
```

Supported questions include the top scorer, highest wicket taker, run rate, required rate, previous over, latest ball, boundary counts, numbered player figures, and current score.

A single SQL statement reads the current state and relevant innings events. TypeScript computes the answer and inserts actual values into a template. Gemini may classify unfamiliar phrasing, but it receives no authority to execute SQL, change match state, or create numerical answers. Guardrails reject unsupported historical, future, external, and instruction-like requests. Ambiguous questions can still be classified incorrectly; model classification is the remaining uncertainty.

### Innings summary and moderation

| Capability | Grounding and fallback |
| --- | --- |
| Innings summary | Store three deterministic score-derived highlights when the innings finishes. Gemini may select three distinct approved facts using array indices, which the server validates. |
| Chat moderation | Ask Gemini for a structured allow/block response. Validate the boolean decision and try the fallback model on eligible provider failures. |
| Voice Ask | Browser speech recognition produces the text question; the backend uses the same grounded Q&A path. |

## 9. Frontend, offline experience, and replay

```mermaid
flowchart TD
    REST["REST responses<br/>Match, chat, rankings, highlights"]
    WS["WebSocket events<br/>Ball and other match notifications"]
    Query["TanStack Query<br/>Server query and refresh state"]
    Live["Zustand<br/>Recent feed and connectivity"]
    UI["React match centre"]
    Local[("Local storage<br/>Saved score and recent feed")]
    SW["Service worker<br/>Cached shell and assets"]
    Replay["Replay Studio<br/>Animation and alternative outcome"]

    REST --> Query --> UI
    WS --> Live --> UI
    WS -->|"Invalidate matching queries"| Query
    Live <-->|"Save and restore"| Local
    SW -->|"Serve app shell offline"| UI
    Live --> Replay
    UI --> Replay
```

The initial match snapshot is retrieved using REST. The browser applies incoming ball events to the live store, merges the feed by sequence, and uses the latest available score. Match snapshots refresh every five seconds, and auxiliary queries for chat, rankings and summaries refresh every fifteen seconds in active views. Event notifications trigger relevant query invalidations so the interface responds sooner.

The service worker caches the application shell and its static assets, enabling offline navigation after a successful initial visit. Public score and recent delivery snapshots live in local storage. The UI indicates offline or reconnecting status while preserving the last available score. Predictions, chat and new AI questions require a connection.

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/mobile-live.png" alt="Mobile live score and ball-by-ball feed" /></td>
    <td width="33%"><img src="docs/screenshots/mobile-scorecard.png" alt="Mobile batting and bowling scorecard" /></td>
    <td width="33%"><img src="docs/screenshots/mobile-ask.png" alt="Mobile Ask the Match interface" /></td>
  </tr>
</table>
<p align="center"><em>Responsive screens from the tested local application.</em></p>

### Signature feature · Fork the Over

Replay Studio allows fans to freeze a recent delivery snapshot, select a legal delivery whose preceding state is available, change its outcome, and replay the remaining known deliveries in that over using the same pure scoring engine that drives the simulator.

```mermaid
flowchart LR
    Feed["Recent committed deliveries"]
    Freeze["Freeze replay snapshot"]
    Before["Recover pre-delivery state"]
    Pick["Choose alternative ball outcome"]
    Engine["Replay through engine.ts"]
    Actual["Actual saved score"]
    Compare["Compare runs, wickets,<br/>rate and chase requirements"]

    Feed --> Freeze --> Before --> Pick --> Engine --> Compare
    Freeze --> Actual --> Compare
```

The hypothetical branch runs in the browser through [replay.ts](replay.ts). It uses the actual pre-ball score, applies the alternate result, and replays only the available subsequent deliveries from that over. It stops if the alternative innings ends. The alternative branch is isolated from PostgreSQL, the actual match, and prediction settlement.

![Replay Studio displaying the actual and hypothetical score after replacing a boundary](docs/screenshots/replay-studio.png)

The stadium effects use Canvas 2D perspective rendering, Web Audio, and event-specific wicket/four/six animation in [arena.ts](arena.ts). Effects and audio can be toggled, and reduced-motion preferences are respected. Wicket notifications use the browser Notification API while connected, with permission. Full background Web Push subscriptions remain outside the current implementation.

## 10. API and event contracts

The backend exposes JSON REST APIs and a native WebSocket endpoint. The following routes cover the challenge's required contract. See [EVALUATION.md](EVALUATION.md) for request examples, statuses and evaluator walkthrough instructions.

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/health` | Public · database health |
| GET | `/api/metrics` | Public · operational metrics |
| POST | `/api/auth/signup`, `/api/auth/login` | Public · returns token and user |
| GET | `/api/matches` | Public · match state and prediction window |
| GET | `/api/matches/demo/balls?since=N` | Public · ordered delivery history strictly after N |
| GET | `/api/matches/demo/leaderboard` | Public · settled rankings |
| GET | `/api/matches/demo/chat` | Public · recent approved messages |
| POST | `/api/matches/demo/predictions` | Authenticated · innings, over, bucket |
| POST | `/api/matches/demo/chat` | Authenticated · text |
| POST | `/api/matches/demo/ask` | Public, rate limited · question and answer |
| POST | `/api/matches/demo/simulate` | Admin · pause, resume or step |
| GET | `/api/matches/demo/summary` | Public · latest completed innings highlights |
| WS | `/ws?matchId=demo&since=N` | Public · replay and real-time events |

### WebSocket event types

| Event | Consumer behavior |
| --- | --- |
| `ball` | Advance the ordered delivery cursor and update score and commentary. |
| `commentary` | Patch the generated line for a specific ball sequence. |
| `match_reset` | Refresh current match snapshot. |
| `prediction_status` | Announces the available prediction window and locked over. |
| `leaderboard_update` | Refresh live rankings. |
| `chat` | Refresh the recent approved chat messages. |
| `innings_summary` | Refresh the latest innings highlights. |

The `ball` event includes an increasing integer `seq`, outcome code, over and ball numbers, innings ID, legality, runs, extras, wicket indicator, timestamps, commentary, and complete post-delivery score state. REST history uses the same stored ball information, enriched with the current commentary.

## 11. Security, reliability, and operations

### Security boundaries

| Boundary | Implemented control |
| --- | --- |
| Browser to API | HTTPS/WSS in the hosted deployment, configured CORS origin allow-list, and API responses marked no-store. |
| Request handling | Zod validation, 8 KiB JSON request limit, safe error responses, and server-side role checks. |
| Identity | Argon2id password hashing, expiring signed JWTs, normalized unique email, and database-backed user verification. |
| Database | Parameterized user input queries, transactional updates, unique constraints, and restricted runtime grants in the Docker pilot. |
| WebSocket gateway | Match ID and cursor validation, origin allow-list when configured, heartbeat, incoming message size limit, and backpressure safeguards. |
| AI provider | Backend-only API key, structured decisions, limited prompts, timeouts, and per-purpose request budgets. |
| Containers | Dedicated non-root runtime, private database/cache network, read-only Compose app services, restricted capabilities, and capped logs. |

JWTs and user preferences are stored in browser local storage. For a larger public release, account recovery, token lifecycle improvements, frontend security headers, trusted proxy configuration, authenticated operational metrics, and WebSocket connection quotas deserve additional review.

The hosted setup requires backend-only `DATABASE_URL`, `JWT_SECRET` and `GEMINI_API_KEY` values, `HOST=0.0.0.0` on Render, and the allowed frontend origins. `VITE_API_URL` and `VITE_WS_URL` are deliberately public frontend endpoint addresses. Docker mode additionally uses the configured Redis URL and a migration job that provisions a restricted role. Secrets belong in local ignored environment files or the hosting environment settings.

### Failure handling

| Failure | Recovery behavior and practical limit |
| --- | --- |
| Browser disconnects | Reconnect with the session's last ball sequence, replay committed history, then resume live events. |
| Missed Redis ball notification | Periodic PostgreSQL watermark checks recover missing balls. |
| Gateway restart | Browser creates a new connection; durable history supplies missed deliveries. Auxiliary views refresh through REST. |
| Worker restart | Committed score and pending events remain in PostgreSQL; the worker reacquires advisory leadership and resumes. |
| Additional simulator worker starts | A PostgreSQL advisory lock permits only one active scoring leader. |
| Redis unavailable | Scoring continues when PostgreSQL is healthy. Gateways can recover balls through SQL; shared rate-limited actions and real-time auxiliary events may be degraded. |
| PostgreSQL unavailable | New authoritative scoring and writes cannot commit; clients can retain their last locally cached score while the service recovers. |
| AI timeout or quota exhaustion | The score and cached commentary continue, deterministic Q&A remains available for supported intents, and uncertain moderation rejects chat. |
| Render service sleeps | The showcase wakes on its next request. Ball generation is paused while its service sleeps. |

### Deployment and observability

```mermaid
flowchart LR
    Git["GitHub commit"]
    Build["Install, audit, compile<br/>Unit and API tests"]
    Docker["Build image and start<br/>Disposable Compose stack"]
    QA["Load, browser, session<br/>and recovery checks"]
    Status["Green / failed CI status"]
    Vercel["Vercel frontend build"]
    Render["Render Docker deployment"]

    Git --> Build --> Docker --> QA --> Status
    Git --> Vercel
    Git --> Render
```

The GitHub Actions workflow creates a disposable Docker system and runs the integration checks. Vercel and Render are separate hosted deployment integrations; the verification workflow does not itself promote an image into a hosted environment.

Operational endpoints expose database health, connected socket count, query timing, replay counts, dispatch timing, Redis readiness, outbox backlog, AI job counts, and simulator heartbeat. The local Compose stack has gateway and worker health checks. Windows deployment and backup scripts provide a local rollout procedure and a verified database restore process.

| Operation | Repository entry point |
| --- | --- |
| CI verification | [.github/workflows/check.yml](.github/workflows/check.yml) |
| Provision PostgreSQL permissions | [provision.ts](provision.ts) |
| Container build and startup | [Dockerfile](Dockerfile), [compose.yaml](compose.yaml) |
| Docker health and security checks | [docker-check.mjs](docker-check.mjs) |
| Local rollout and backup | [deploy.ps1](deploy.ps1), [backup.ps1](backup.ps1) |
| Fault recovery checks | [recovery.mjs](recovery.mjs), [pilot-test.mjs](pilot-test.mjs) |

## 12. Performance evidence and scaling

![Local pilot performance measured against the challenge's timing targets](docs/performance.svg)

### Verified results

| Scope | Evidence | Result |
| --- | --- | --- |
| GitHub Actions, revision `e94a5a1` | [Successful run #9](https://github.com/Avii-KS/Krikbuzz/actions/runs/51364931794) | Entire workflow passed, including 8 unit/API tests, 3 E2E tests, 17 automated task sessions and recovery checks. |
| GitHub Actions 50-client evaluation | 350 delivery comparisons on both Compose gateways | Maximum measured latency 100 ms; maximum delivery interval 2.470 seconds. |
| Local Docker scale test | Recorded in the [release review](RELEASE-REVIEW.md) | 1,000 simultaneous WebSockets, 6,000 samples, 189 ms P99, zero observed ordering errors. |
| Public Render deployment | Direct read-only 50-socket test during the final review | All 350 delivery comparisons passed; maximum delivery interval 2.506 seconds. |
| Public replay and fan-out | Separate 50-socket sample | 300 delivery checks, 220 ms maximum arrival-time spread across clients, and five missed balls replayed in order. |
| Public Vercel frontend | Real mobile browser check at 390 px | Live score advanced, no horizontal overflow, offline scorecard reload and reconnect succeeded. |

Public arrival-time spread compares receipt times at the same test client. It differs from end-to-end latency measured against the server's recording timestamp. Clock synchronization is needed for a reliable remote absolute-latency result. These results cover finite test runs. Continuous availability and 100,000-user capacity require separate verification.

### Scaling toward 100,000 fans

```mermaid
flowchart TD
    Fans["Fans across devices"]
    CDN["CDN<br/>Static application assets"]
    LB["WebSocket-capable load balancer"]
    subgraph GW["Horizontally scaled gateway fleet"]
        G1["Gateway group A"]
        G2["Gateway group B"]
        G3["Gateway group N"]
    end
    R[("Redis pub/sub and<br/>shared snapshot cache")]
    P[("PostgreSQL<br/>Authoritative scores and history")]
    W["Single scoring leader per match"]
    AI["Independent AI job workers"]
    Obs["Monitoring and alerting"]

    Fans --> CDN
    Fans <--> LB
    LB <--> G1
    LB <--> G2
    LB <--> G3
    G1 <--> R
    G2 <--> R
    G3 <--> R
    G1 -->|"Replay / writes"| P
    G2 -->|"Replay / writes"| P
    G3 -->|"Replay / writes"| P
    W --> P
    W --> R
    AI --> P
    G1 -.-> Obs
    G2 -.-> Obs
    G3 -.-> Obs
    W -.-> Obs
```

*Target scale-out topology. The Docker pilot verifies two gateways and a single worker. A managed load balancer, gateway fleet, shared response cache, and production alerting would be subsequent infrastructure work.*

The likely first bottlenecks are outbound bandwidth, gateway buffering, repeated snapshot polling, synchronized reconnects, and database work for large replay or leaderboard requests. As an illustrative sizing example, 100,000 fans polling the match snapshot every five seconds produce approximately 20,000 requests per second. If an average ball payload were 2 KB at 2.5-second intervals, delivering that event to all 100,000 viewers would require roughly 80 MB/s of payload egress before protocol overhead.

| Scaling pressure | Design response |
| --- | --- |
| Concurrent WebSocket sessions | Add gateway instances behind a load balancer, distribute connections, and enforce resource limits. |
| Per-viewer snapshot polling | Cache shared public snapshots and reduce polling frequency when WebSockets are healthy. |
| Reconnection storms | Use jitter, replay batching, shared history caches and bounded per-connection buffering. |
| Redis throughput | Partition distribution by match when supporting multiple matches; preserve durable ordering in PostgreSQL. |
| Database growth and leaderboard queries | Introduce retention/archival policies, precomputed rankings, indexes, and read replicas as traffic demands. |
| Worker and AI workloads | Keep scoring leadership per match, separate AI execution capacity, and monitor pending jobs and provider usage. |

## 13. Trade-offs and walkthrough questions

### Architectural decisions

| Decision | Benefit | Trade-off |
| --- | --- | --- |
| Modular TypeScript application | Shared domain types and simpler local/hosted deployments | Specialized services may be needed at larger scale. |
| PostgreSQL as authoritative storage | Transactional integrity, unique predictions, and recoverable history | Replay and high-volume reads require careful query and cache design. |
| Redis pub/sub for live fan-out | Fast one-to-many distribution across independent gateways | Pub/sub has no durable replay guarantee, so PostgreSQL history is essential. |
| Full score snapshots on every ball | Client recovery and auditing use a complete known state | Larger event payloads and database storage use. |
| Pure scoring engine shared with browser | Testable rules and realistic client-side alternative scenarios | Sharing implementation requires care so hypothetical scores stay outside authoritative writes. |
| Cached commentary with async enrichment | Immediate commentary and a live feed independent of AI latency or budget | Fresh model wording is limited by available inference capacity. |
| Single-service public showcase | Lower hosting complexity and cost | Demo availability depends on the hosting tier; Redis scale-out evidence comes from the Docker pilot. |

### Evaluation walkthrough

**How does a reconnecting fan receive missed balls?**

Each ball is stored with a monotonic sequence and its complete score. The browser sends its last accepted session cursor. The gateway reads all committed balls after that sequence in order, catches up to the moving high watermark, then resumes live delivery. Sequence validation, deduplication, and periodic database recovery handle gaps.

**How does Ask the Match avoid invented statistics?**

Gemini may classify the question into a supported intent. The API retrieves authoritative match data and computes statistics using TypeScript. Answers insert stored or calculated values into templates. Unsupported questions receive a refusal. The language model has no direct database write or SQL execution access.

**What breaks first at 100,000 fans?**

The first likely pressures are WebSocket egress and concurrent reads from frequent polling or simultaneous reconnections. The next architecture would distribute connections across gateway instances, cache shared snapshots and history, and preserve PostgreSQL-backed sequence recovery. Capacity beyond the measured load tests requires independent benchmarking.

### Current scope and next improvements

- Support pre-innings predictions for the first over and extend the cricket engine to cover more dismissal and extra combinations.
- Expand the AI commentary budget or introduce an alternative inference strategy if distinct fresh generation is required for every ball.
- Add managed multi-instance hosting, durable offsite backups, production monitoring, and sustained load and failover measurements.
- Run structured feedback sessions with real cricket fans and verify the interface with physical devices and assistive technology.
- Add full background Web Push subscriptions if notifications must arrive when the app is closed.

## Further reading

| Document | What it contains |
| --- | --- |
| [README.md](README.md) | Product features, screenshots, quickstart and test commands. |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel and Render setup. |
| [EVALUATION.md](EVALUATION.md) | Evaluator contract, walkthrough and repeatable verification. |
| [RELEASE-REVIEW.md](RELEASE-REVIEW.md) | Detailed local release audit and observed test results. |
| [ROADMAP.md](ROADMAP.md) | Development stages and deliberately deferred work. |
| [USER-TESTING.md](USER-TESTING.md) | Participant tasks and usability survey for future human testing. |

<p align="center"><a href="#contents">Back to contents</a></p>
