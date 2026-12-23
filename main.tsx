import Moments, { LiveFilm } from "./Moments";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { create } from "zustand";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { buckets, windowFor, fresh, type State } from "./engine";
import "./style.css";
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});
function saved() {
  try {
    return JSON.parse(localStorage.lastMatch || "null");
  } catch {
    return null;
  }
}
function remember(state: State) {
  try {
    localStorage.lastMatch = JSON.stringify({ state });
  } catch {}
}
function savedFeed() {
  try {
    const feed = JSON.parse(localStorage.lastFeed || "[]");
    return Array.isArray(feed)
      ? feed.filter((ball) => Number.isInteger(ball?.seq)).slice(0, 80)
      : [];
  } catch {
    return [];
  }
}
const client = new QueryClient(),
  path = location.pathname,
  base = "/api/matches/demo/",
  apiOrigin = (import.meta.env.VITE_API_URL || "").replace(/\/$/, ""),
  user = readSession();

function readSession() {
  try {
    const data = JSON.parse(localStorage.user || "null");
    if (data && typeof data.token === "string") {
      const body = JSON.parse(
        atob(data.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      if (body.exp * 1000 > Date.now()) return data;
    }
  } catch {}
  return null;
}

function loginFromFans() {
  sessionStorage.returnTab = "Fans";
}
async function api(url: string, data?: any) {
  const r = await fetch(apiOrigin + (url.startsWith("/") ? url : base + url), {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(user && data && !url.startsWith("/api/auth/")
        ? { Authorization: "Bearer " + user.token }
        : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  }).catch(() => {
    throw Error("Connection lost. Please try again.");
  });
  const body = await r.json().catch(() => {
    throw Error("The site is temporarily unavailable. Try again shortly.");
  });
  if (!r.ok) {
    if (r.status === 401 && user && !url.startsWith("/api/auth/")) {
      localStorage.removeItem("user");
      loginFromFans();
      location.href = "/login";
    }
    throw Error(body.error || "Please try again.");
  }
  return body;
}
const useLive = create(() => ({ feed: savedFeed() as any[], online: false }));
function addBalls(balls: any[]) {
  useLive.setState((state) => {
    const bySeq = new Map(state.feed.map((ball) => [ball.seq, ball]));
    for (const ball of balls) {
      const old = bySeq.get(ball.seq);
      bySeq.set(ball.seq, {
        ...old,
        ...ball,
        ...(old?.ai && !ball.ai ? { ai: old.ai } : {}),
      });
    }
    const feed = [...bySeq.values()]
      .sort((a, b) => b.seq - a.seq)
      .slice(0, 80);
    try {
      localStorage.lastFeed = JSON.stringify(feed);
    } catch {}
    return { feed };
  });
}
window.addEventListener("storage", (e) => {
  if (e.key === "user" || e.key === null) location.reload();
});
function connect() {
  let ws: WebSocket | undefined,
    delay = 500,
    cursor = 0,
    retryTimer: ReturnType<typeof setTimeout> | undefined,
    opening = false,
    generation = 0;
  const set = useLive.setState;
  async function open() {
    if (
      opening ||
      ws?.readyState === WebSocket.CONNECTING ||
      ws?.readyState === WebSocket.OPEN
    )
      return;
    const current = ++generation;
    opening = true;
    try {
      if (!cursor) {
        const [m] = await api("/api/matches");
        if (current !== generation) return;
        cursor = Math.max(0, m.state.seq - 50);
        void api(`/api/matches/demo/balls?since=${cursor}`)
          .then((result) => addBalls(result.balls || []))
          .catch(() => {});
      }
      if (current !== generation) return;
      const wsOrigin = import.meta.env.VITE_WS_URL ||
        (apiOrigin ? apiOrigin.replace(/^http/, "ws") :
          (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host);
      const socket = new WebSocket(
        wsOrigin.replace(/\/$/, "") +
          "/ws?matchId=demo&since=" +
          cursor,
      );
      ws = socket;
      socket.onopen = () => {
        if (current !== generation || ws !== socket) {
          socket.close();
          return;
        }
        opening = false;
        delay = 500;
        set({ online: true });
        client.invalidateQueries();
      };
      socket.onmessage = (ev) => {
        if (current !== generation) return;
        let e;
        try {
          e = JSON.parse(ev.data);
        } catch {
          socket.close();
          return;
        }
        if (e.type === "ball") {
          if (!Number.isInteger(e.seq) || e.score?.seq !== e.seq) {
            socket.close();
            return;
          }
          if (e.seq <= cursor) return;
          if (e.seq !== cursor + 1) {
            socket.close();
            return;
          }
          cursor = e.seq;
          remember(e.score);
          if (
            e.wicket &&
            e.gatewayAt &&
            localStorage.wicketAlerts === "yes" &&
            "Notification" in window &&
            Notification.permission === "granted" &&
            navigator.serviceWorker
          )
            navigator.serviceWorker.ready
              .then((reg) =>
                reg.showNotification(
                  "Wicket! " + e.score.runs + "/" + e.score.wickets,
                  {
                    body: "Batter " + (e.batter + 1) + " bowled",
                    tag: "wicket-" + e.seq,
                    icon: "/ball.svg",
                  },
                ),
              )
              .catch(() => {});
          addBalls([e]);
        } else if (e.type === "commentary")
          addBalls(
            useLive.getState().feed.map((b) =>
              b.seq === e.seq ? { ...b, ai: e.text } : b,
            ),
          );
        else if (e.type === "match_reset")
          client.invalidateQueries({ queryKey: ["match"] });
        else if (e.type === "innings_summary")
          client.invalidateQueries({ queryKey: ["summary"] });
        else if (e.type === "chat")
          client.invalidateQueries({ queryKey: ["chat"] });
        else if (e.type === "leaderboard_update")
          client.invalidateQueries({ queryKey: ["rank"] });
      };
      socket.onclose = () => {
        if (current !== generation || ws !== socket) return;
        ws = undefined;
        opening = false;
        retry();
      };
      socket.onerror = () => socket.close();
    } catch {
      if (current !== generation) return;
      opening = false;
      retry();
    }
  }
  function retry() {
    set({ online: false });
    if (!navigator.onLine) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(open, delay + Math.random() * 400);
    delay = Math.min(10000, delay * 2);
  }
  window.addEventListener("offline", () => {
    clearTimeout(retryTimer);
    generation++;
    opening = false;
    set({ online: false });
    const previous = ws;
    ws = undefined;
    if (previous && previous.readyState !== WebSocket.CLOSED) previous.close();
  });
  window.addEventListener("online", () => {
    clearTimeout(retryTimer);
    delay = 500;
    generation++;
    opening = false;
    set({ online: false });
    const previous = ws;
    ws = undefined;
    if (previous && previous.readyState !== WebSocket.CLOSED) previous.close();
    void open();
  });
  void open();
}
const overs = (n: number) => Math.floor(n / 6) + "." + (n % 6);
const names = ["Delhi", "Mumbai"];
function Form({ mode }: { mode: string }) {
  const [status, set] = useState(""),
    [busy, lock] = useState(false);
  const auth = ["signup", "login"].includes(mode),
    label =
      mode === "signup"
        ? "Create account"
        : mode === "login"
          ? "Sign in"
          : mode === "ask"
            ? "Ask"
            : "Send";
  if (mode === "chat" && !user)
    return (
      <a className="join" href="/login" onClick={loginFromFans}>
        Sign in to join the chat →
      </a>
    );
  return (
    <form
      className={mode + "-form"}
      aria-busy={busy}
      onSubmit={async (ev) => {
        ev.preventDefault();
        if (busy) return;
        const form = ev.currentTarget;
        lock(true);
        set("");
        try {
          const data = await api(
            auth ? "/api/auth/" + mode : mode,
            Object.fromEntries(new FormData(form)),
          );
          if (auth) {
            localStorage.user = JSON.stringify({
              ...data.user,
              token: data.token,
            });
            const fans = sessionStorage.returnTab === "Fans";
            sessionStorage.removeItem("returnTab");
            location.href = "/match/demo" + (fans ? "#fans" : "");
          } else {
            form.reset();
            if (data.answer) set(data.answer);
            if (mode === "chat") {
              set("Sent");
              client.invalidateQueries({ queryKey: ["chat"] });
            }
          }
        } catch (e: any) {
          set(e.message);
        } finally {
          lock(false);
        }
      }}
    >
      {auth ? (
        <>
          {mode === "signup" && (
            <input
              required
              aria-label="Display name"
              name="name"
              autoComplete="nickname"
              placeholder="Display name"
              minLength={2}
              maxLength={32}
            />
          )}
          <input
            aria-label="Email"
            required
            name="email"
            autoComplete="email"
            type="email"
            placeholder="Email"
          />
          <input
            required
            type="password"
            aria-label="Password"
            name="password"
            autoComplete={
              mode === "login" ? "current-password" : "new-password"
            }
            minLength={8}
            placeholder="Password (8+ characters)"
          />
        </>
      ) : (
        <input
          required
          aria-label={mode}
          readOnly={busy}
          name={mode === "ask" ? "question" : "text"}
          maxLength={240}
          placeholder={
            mode === "ask" ? "What’s the run rate?" : "Write a message…"
          }
        />
      )}
      {mode === "ask" &&
        ((window as any).SpeechRecognition ||
          (window as any).webkitSpeechRecognition) && (
          <button
            type="button"
            disabled={busy}
            onClick={(ev) => {
              const form = ev.currentTarget.form!;
              const Speech =
                (window as any).SpeechRecognition ||
                (window as any).webkitSpeechRecognition;
              const mic = new Speech();
              mic.lang = "en-IN";
              mic.onresult = (event: any) => {
                (
                  form.elements.namedItem("question") as HTMLInputElement
                ).value = event.results[0][0].transcript;
                form.requestSubmit();
              };
              mic.onerror = () =>
                set("Voice unavailable. Type a question instead.");
              mic.onstart = () => set("Listening…");
              mic.start();
            }}
          >
            Voice
          </button>
        )}
      <button disabled={busy}>{busy ? "…" : label}</button>
      <p role="status">
        {busy
          ? mode === "chat"
            ? "Checking message…"
            : mode === "ask"
              ? "Checking the scorecard…"
              : "Please wait…"
          : status}
      </p>
      {mode === "ask" && (
        <div className="prompts" aria-label="Suggested questions">
          {[
            "Who is the top scorer?",
            "What happened last ball?",
            "How many boundaries?",
          ].map((question) => (
            <button
              key={question}
              type="button"
              disabled={busy}
              onClick={(e) => {
                const form = e.currentTarget.form!;
                (
                  form.elements.namedItem("question") as HTMLInputElement
                ).value = question;
                form.requestSubmit();
              }}
            >
              {question}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
function Ranking() {
  const {
    data = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["rank"],
    queryFn: () => api("leaderboard"),
    refetchInterval: 15000,
  });
  return (
    <article>
      <h2>
        Leaderboard <small>ALL TIME</small>
      </h2>
      {isLoading ? (
        <p>Loading rankings…</p>
      ) : isError ? (
        <p role="alert">Rankings unavailable. Retrying…</p>
      ) : (
        !data.length && (
          <p>Rankings appear after the first prediction settles.</p>
        )
      )}
      {data
        .slice(0, path.startsWith("/leader") ? 50 : 5)
        .map((r: any, i: number) => (
          <div
            className={"row rank " + (user?.id === r.userId ? "mine" : "")}
            key={r.userId ?? i}
          >
            <span>
              <strong className="place">{i + 1}</strong>
              {r.name} {user?.id === r.userId && <b>(you)</b>}
            </span>
            <strong>{r.points} pts</strong>
          </div>
        ))}
    </article>
  );
}
function Chat() {
  const {
    data = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["chat"],
    queryFn: () => api("chat"),
    refetchInterval: 15000,
  });
  return (
    <article>
      <h2>Fan chat</h2>
      <Form mode="chat" />
      <section
        aria-label="Recent messages"
        className="messages"
        aria-live="polite"
        tabIndex={0}
      >
        {isLoading ? (
          <p>Loading chat…</p>
        ) : isError ? (
          <p role="alert">Chat unavailable. Retrying…</p>
        ) : (
          !data.length && <p>Start the conversation.</p>
        )}
        {data.map((r: any) => (
          <p key={r.id}>
            <b>{r.name}</b>　{r.message}
          </p>
        ))}
      </section>
    </article>
  );
}
function Predict({ id }: { id: string | null }) {
  const key = user?.id + "@" + id,
    [pick, set] = useState(localStorage[key]),
    [submitting, saving] = useState(false),
    [error, show] = useState("");
  return (
    <article>
      <h2>
        Predict the next over <small>+10 PTS</small>
      </h2>
      {id ? (
        <>
          <p>How many runs in over {id.split("-")[1]}?</p>
          <div className="choices">
            {buckets.map((bucket) => (
              <button
                key={bucket}
                className={pick === bucket ? "active" : ""}
                disabled={!!pick || submitting}
                aria-pressed={pick === bucket}
                onClick={async () => {
                  if (!user) {
                    loginFromFans();
                    location.href = "/login";
                    return;
                  }
                  try {
                    saving(true);
                    show("");
                    const [innings, over] = id.split("-").map(Number);
                    await api("predictions", { bucket, innings, over });
                    localStorage[key] = bucket;
                    set(bucket);
                  } catch (e: any) {
                    show(e.message);
                  } finally {
                    saving(false);
                  }
                }}
              >
                {bucket}
              </button>
            ))}
          </div>
          <p role="status">
            {submitting
              ? "Saving prediction…"
              : error ||
                (pick
                  ? "Prediction saved · " + pick + " runs"
                  : user
                    ? "Exact +10 · Adjacent +3"
                    : "Sign in to make a pick")}
          </p>
        </>
      ) : (
        <p>Predictions closed</p>
      )}
    </article>
  );
}
function Card({ s }: { s: State }) {
  return (
    <article>
      <h2>
        Batting <small>RUNS (BALLS)</small>
      </h2>
      {s.bat.map((b, i) =>
        b.balls || [s.a, s.b].includes(i) || b.out ? (
          <div className="row" key={i}>
            Batter {i + 1} {b.out || (!s.done && i === s.a ? " •" : "")}
            <b>
              {b.runs} ({b.balls})
            </b>
          </div>
        ) : null,
      )}
      <p>Extras　{s.extras}</p>
      <h2>
        Bowling <small>O　 R　 W</small>
      </h2>
      {s.bowl.map((b, i) => (
        <div className="row" key={i}>
          Bowler {i + 1}
          <b>
            {overs(b.balls)}　 {b.runs}　 {b.wickets}
          </b>
        </div>
      ))}
    </article>
  );
}
function deliveryLabel(code: string) {
  return (
    (
      {
        W: "Wicket",
        Wd: "Wide",
        Nb: "No ball",
        Lb: "Leg bye",
        B: "Bye",
        0: "Dot ball",
        1: "One run",
      } as Record<string, string>
    )[code] || code + " runs"
  );
}
function badge(b: any) {
  return (
    <i
      key={b.seq}
      data-code={b.code}
      role="img"
      aria-label={deliveryLabel(b.code)}
      title={deliveryLabel(b.code)}
    >
      {b.code === "0" ? "•" : b.code}
    </i>
  );
}
function Match() {
  const summary = useQuery({
    queryKey: ["summary"],
    queryFn: () => api("summary"),
    refetchInterval: 15000,
  });
  const [connected, connectivity] = useState(navigator.onLine);
  useEffect(() => {
    const sync = () => connectivity(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  const [notificationState, notice] = useState("");
  const [alerts, setAlerts] = useState(localStorage.wicketAlerts === "yes");
  const { feed, online } = useLive(),
    [tab, set] = useState(location.hash === "#fans" ? "Fans" : "Commentary"),
    [err, show] = useState("");
  const { data, isError } = useQuery({
    queryKey: ["match"],
    queryFn: () => api("/api/matches"),
    refetchInterval: 5000,
  });
  const snapshot = saved();
  useEffect(() => {
    if (data?.[0] && !feed.length) remember(data[0].state);
  }, [data, feed.length]);
  if (!snapshot && !data && !feed.length)
    return (
      <p role="status">
        {isError ? "Match unavailable. Retrying…" : "Loading match…"}
      </p>
    );
  const m = data?.[0] || (!feed.length ? snapshot : null),
    s: State =
      m?.state.seq >= (feed[0]?.seq ?? 0) ? m.state : feed[0]?.score || fresh();
  const list = feed.filter((b) => b.innings === s.id),
    team = Number(!!s.target),
    id = windowFor(s);
  return (
    <>
      <div className="title">
        <h1>
          Delhi <span>vs</span> Mumbai
        </h1>
        <small
          className="live"
          data-active={connected && online && !m?.paused}
          role="status"
        >
          {!connected
            ? "OFFLINE · SAVED"
            : online
              ? m?.paused
                ? "Ⅱ PAUSED"
                : "● LIVE"
              : feed.length
                ? "RECONNECTING"
                : "CONNECTING"}
        </small>
      </div>
      <div className="gridbox">
        <main>
          <div className="hero">
            <div className="sky" />
            <div className="relative scoreboard">
              <div className="format">
                <span>T20</span>
                <span>{team ? "2ND" : "1ST"} INNINGS</span>
                <span>SIMULATED</span>
              </div>
              <h3>
                <svg
                  viewBox="0 0 18 18"
                  aria-hidden="true"
                  width="18"
                  height="18"
                >
                  <path
                    fill={team ? "#b7a2ff" : "#55d8cf"}
                    d="M9 1 17 4 16 12 9 17 2 12 1 4Z"
                  />
                  <path d="m4 5 5 3 5-3v3l-5 3-5-3Z" fill="#122039" />
                </svg>
                {names[team]}{" "}
                <span>{s.done ? "innings complete" : "batting"}</span>
              </h3>
              <div className="score" aria-live="polite" aria-atomic="true">
                <strong>
                  {s.runs}/{s.wickets}
                </strong>
                <em>
                  {overs(s.legal)} <span>/ 20</span> ov
                </em>
              </div>
              <div className="rate">
                <abbr title="Current run rate">CRR</abbr>
                <b>{s.legal ? ((s.runs * 6) / s.legal).toFixed(2) : "0.00"}</b>
                {s.result ? (
                  <strong>{s.result}</strong>
                ) : s.target ? (
                  <strong>
                    Need {s.target - s.runs} off {120 - s.legal}
                  </strong>
                ) : (
                  <strong>Extras {s.extras}</strong>
                )}
                {s.free && !s.done && <b>Free hit</b>}
              </div>
              <progress
                aria-label="Innings progress"
                max={120}
                value={s.legal}
              />
              <div className="recent" aria-label="Recent deliveries">
                Recent {list.slice(0, 6).reverse().map(badge)}
                {!list.length && (
                  <span>
                    {connected ? "Waiting for a ball…" : "Saved scorecard"}
                  </span>
                )}
              </div>
            </div>
            <LiveFilm ball={list[0]} />
          </div>
          <Moments feed={list} />
          {path === "/admin" && (
            <article>
              <h2>Simulator · {m?.paused ? "Paused" : "Running"}</h2>
              {["pause", "resume", "step"].map((action) => (
                <button
                  key={action}
                  onClick={() =>
                    api("simulate", { action })
                      .then(() => client.invalidateQueries())
                      .catch((e) => show(e.message))
                  }
                >
                  {action}
                </button>
              ))}{" "}
              {err}
            </article>
          )}
          <details className="highlights" hidden={!summary.data}>
            <summary>Latest innings highlights</summary>
            {summary.data?.highlights.map((line: string) => (
              <p key={line}>{line}</p>
            ))}
          </details>
          <nav aria-label="Match views">
            {["Commentary", "Scorecard", "Ask", "Fans"].map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                onClick={() => {
                  set(t);
                  history.replaceState(
                    null,
                    "",
                    location.pathname +
                      location.search +
                      (t === "Fans" ? "#fans" : ""),
                  );
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          {tab === "Scorecard" ? (
            <Card s={s} />
          ) : tab === "Ask" ? (
            <article>
              <h2>Ask the match</h2>
              <p>Ask about this innings. Answers use the saved scorecard.</p>
              <Form mode="ask" />
            </article>
          ) : tab === "Fans" ? (
            <>
              <Predict key={id} id={id} />
              <Ranking />
              <Chat />
              {"Notification" in window && navigator.serviceWorker && (
                <button
                  aria-pressed={alerts}
                  onClick={async () => {
                    try {
                      const active =
                        !alerts &&
                        (await Notification.requestPermission()) === "granted";
                      localStorage.wicketAlerts = active ? "yes" : "no";
                      setAlerts(active);
                      notice(
                        alerts
                          ? "Alerts off"
                          : active
                            ? "Alerts enabled while this page is open."
                            : "Allow notifications in the browser to enable alerts.",
                      );
                    } catch {
                      notice("Notifications are unavailable in this browser.");
                    }
                  }}
                >
                  {alerts
                    ? "Disable wicket alerts"
                    : "Enable wicket alerts while open"}
                </button>
              )}
              <p role="status">{notificationState}</p>
            </>
          ) : (
            <article className="feed" aria-label="Ball by ball commentary">
              {!list.length && <p>Waiting for the first delivery…</p>}
              {list.map((b) => (
                <div className="delivery" key={b.seq}>
                  <time>
                    {b.over - 1}.{b.ball}
                  </time>
                  {badge(b)}
                  <div>
                    <strong>
                      Bowler {b.bowler + 1} to Batter {b.batter + 1}
                    </strong>
                    <p>{b.ai || b.text}</p>
                  </div>
                  <span>
                    {b.score.runs}/{b.score.wickets}
                  </span>
                </div>
              ))}
            </article>
          )}
        </main>
        {tab !== "Fans" && (
          <aside>
            <Predict key={id} id={id} />
            <Ranking />
            <Chat />
          </aside>
        )}
      </div>
    </>
  );
}
function App() {
  const auth = path === "/signup" || path === "/login";
  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header>
        <div>
          <a className="logo" href="/">
            <img src="/ball.svg" alt="" width="28" height="28" /> Krikbuzz{" "}
            <b>LIVE</b>
          </a>
          <a href="/match/demo">Match centre</a>
          <a href="/leaderboard/demo">Leaderboard</a>
          {user?.role === "admin" && <a href="/admin">Admin</a>}
          {user ? (
            <button
              onClick={() => {
                localStorage.removeItem("user");
                location.href = "/";
              }}
            >
              Sign out
            </button>
          ) : (
            <a className="btn" href="/login">
              Sign in
            </a>
          )}
        </div>
      </header>
      <div className="wrap" tabIndex={-1} id="content">
        {auth ? (
          <article className="auth">
            <h1>{path === "/login" ? "Welcome back" : "Join Krikbuzz"}</h1>
            <Form mode={path.slice(1)} />
            <a href={path === "/login" ? "/signup" : "/login"}>
              {path === "/login" ? "Create an account" : "Sign in"}
            </a>
          </article>
        ) : path === "/admin" && user?.role !== "admin" ? (
          <article className="auth">
            <h1>Administrator access required</h1>
            <p>Only administrators can change the simulator.</p>
            <a href={user ? "/match/demo" : "/login"}>
              {user ? "Return to match" : "Sign in"}
            </a>
          </article>
        ) : path.startsWith("/leader") ? (
          <Ranking />
        ) : (
          <Match />
        )}
      </div>
    </>
  );
}
if (
  !["/login", "/signup", "/leaderboard/demo"].includes(path) &&
  (path !== "/admin" || user?.role === "admin")
)
  connect();
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
