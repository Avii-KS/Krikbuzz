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
const client = new QueryClient(),
  path = location.pathname,
  base = "/api/matches/demo/",
  user = JSON.parse(localStorage.user || "null");
async function api(url: string, data?: any) {
  const r = await fetch(url.startsWith("/") ? url : base + url, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + user?.token,
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const body = await r.json();
  if (!r.ok) throw Error(body.error);
  return body;
}
const useLive = create(() => ({ feed: [] as any[], online: false }));
function connect() {
  let ws: WebSocket,
    delay = 500,
    cursor = 0;
  const set = useLive.setState;
  async function open() {
    try {
      if (!cursor) {
        const [m] = await api("/api/matches");
        cursor = Math.max(0, m.state.seq - 50);
      }
      ws = new WebSocket(
        (location.protocol === "https:" ? "wss" : "ws") +
          "://" +
          location.host +
          "/ws?matchId=demo&since=" +
          cursor,
      );
      ws.onopen = () => {
        delay = 500;
        set({ online: true });
        client.invalidateQueries();
      };
      ws.onmessage = (ev) => {
        let e;
        try {
          e = JSON.parse(ev.data);
        } catch {
          ws.close();
          return;
        }
        if (e.type === "ball") {
          if (!Number.isInteger(e.seq) || e.score?.seq !== e.seq) {
            ws.close();
            return;
          }
          if (e.seq <= cursor) return;
          if (e.seq !== cursor + 1) {
            ws.close();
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
          set((s) => ({ feed: [e, ...s.feed].slice(0, 80) }));
        } else if (e.type === "commentary")
          set((s) => ({
            feed: s.feed.map((b) =>
              b.seq === e.seq ? { ...b, ai: e.text } : b,
            ),
          }));
        else if (
          [
            "leaderboard_update",
            "chat",
            "innings_summary",
            "match_reset",
          ].includes(e.type)
        )
          client.invalidateQueries();
      };
      ws.onclose = retry;
    } catch {
      retry();
    }
  }
  function retry() {
    set({ online: false });
    setTimeout(open, delay + Math.random() * 400);
    delay = Math.min(10000, delay * 2);
  }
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
    return <a href="/login">Sign in to join the chat →</a>;
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault();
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
            location.href = "/match/demo";
          } else {
            form.reset();
            if (data.answer) set(data.answer);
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
              placeholder="Display name"
              minLength={2}
              maxLength={32}
            />
          )}
          <input
            aria-label="Email"
            required
            name="email"
            type="email"
            placeholder="Email"
          />
          <input
            required
            type="password"
            aria-label="Password"
            name="password"
            minLength={8}
            placeholder="Password (8+ characters)"
          />
        </>
      ) : (
        <input
          required
          aria-label={mode}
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
      <p role="status">{status}</p>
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
          <div className="row" key={i}>
            <span>
              {i + 1}.　{r.name}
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
      <section aria-live="polite">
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
                disabled={!!pick}
                onClick={async () => {
                  if (!user) {
                    location.href = "/login";
                    return;
                  }
                  try {
                    const [innings, over] = id.split("-").map(Number);
                    await api("predictions", { bucket, innings, over });
                    localStorage[key] = bucket;
                    set(bucket);
                  } catch (e: any) {
                    show(e.message);
                  }
                }}
              >
                {bucket}
              </button>
            ))}
          </div>
          <p role="status">
            {error ||
              (pick
                ? "Prediction saved"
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
function badge(b: any) {
  return (
    <i key={b.seq} data-code={b.code}>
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
  const [alerts, setAlerts] = useState(localStorage.wicketAlerts === "yes");
  const { feed, online } = useLive(),
    [tab, set] = useState("Commentary"),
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
        <small className="live" role="status">
          {!navigator.onLine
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
            <div className="relative">
              <label>
                T20　 /　 {team ? "2ND" : "1ST"} INNINGS　 /　 SIMULATED
              </label>
              <h3>
                {names[team]} <span>batting</span>
              </h3>
              <div className="score" aria-live="polite" aria-atomic="true">
                {s.runs}/{s.wickets}{" "}
                <em>
                  {overs(s.legal)} <span>/ 20 ov</span>
                </em>
              </div>
              <div>
                CRR　
                <b>{s.legal ? ((s.runs * 6) / s.legal).toFixed(2) : "0.00"}</b>
                　{" "}
                {s.result ||
                  (s.target
                    ? "Need " + (s.target - s.runs) + " from " + (120 - s.legal)
                    : s.free
                      ? "Free hit"
                      : "")}
              </div>
              <div className="recent">
                Recent　{list.slice(0, 6).reverse().map(badge)}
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
          <details hidden={!summary.data}>
            <summary>Latest innings highlights</summary>
            {summary.data?.highlights.map((line: string) => (
              <p key={line}>{line}</p>
            ))}
          </details>
          <nav>
            {["Commentary", "Scorecard", "Ask", "Fans"].map((t) => (
              <button key={t} aria-pressed={tab === t} onClick={() => set(t)}>
                {t}
              </button>
            ))}
          </nav>
          {tab === "Scorecard" ? (
            <Card s={s} />
          ) : tab === "Ask" ? (
            <article>
              <h2>Ask the match</h2>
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
                    const active =
                      !alerts &&
                      (await Notification.requestPermission()) === "granted";
                    localStorage.wicketAlerts = active ? "yes" : "no";
                    setAlerts(active);
                  }}
                >
                  {alerts
                    ? "Disable wicket alerts"
                    : "Enable wicket alerts while open"}
                </button>
              )}
            </>
          ) : (
            <article className="feed">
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
      <header>
        <div>
          <a className="logo" href="/">
            ◒ Krikbuzz <b>LIVE</b>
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
      <div className="wrap">
        {auth ? (
          <article className="auth">
            <h1>{path === "/login" ? "Welcome back" : "Join Krikbuzz"}</h1>
            <Form mode={path.slice(1)} />
            <a href={path === "/login" ? "/signup" : "/login"}>
              {path === "/login" ? "Create an account" : "Sign in"}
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
if (!["/login", "/signup", "/leaderboard/demo"].includes(path)) connect();
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
