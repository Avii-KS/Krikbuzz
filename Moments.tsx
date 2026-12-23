import React, { useEffect, useRef, useState } from "react";
import { scene } from "./arena";
import {
  change,
  forks,
  outcome,
  special,
  type Delivery,
  type Fork,
} from "./replay";
import "./moments.css";
const names: Record<string, string> = {
  W: "Bowled",
  4: "Four",
  6: "Six",
  0: "Dot",
  1: "Single",
  2: "Double",
  3: "Triple",
};
const label = (b: Delivery) =>
  b.over - 1 + "." + b.ball + " · " + names[b.code];
let audio: AudioContext | undefined;
function Film({ code, muted = false }: { code: string; muted?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(
    () =>
      scene(
        ref.current!,
        code,
        matchMedia("(prefers-reduced-motion: reduce)").matches,
        muted ? undefined : audio,
      ),
    [code, muted],
  );
  return (
    <canvas
      role="img"
      aria-label={names[code] + " animated cricket replay"}
      ref={ref}
    />
  );
}
export function LiveFilm({ ball }: { ball?: Delivery }) {
  const [moment, set] = useState<Delivery>();
  useEffect(() => {
    if (
      !ball?.gatewayAt ||
      !special(ball.code) ||
      document.hidden ||
      localStorage.effects === "off"
    )
      return;
    set(ball);
    const timer = setTimeout(() => set(undefined), 2210);
    return () => clearTimeout(timer);
  }, [ball?.seq]);
  return moment && moment.seq === ball?.seq ? (
    <div className="liveFilm" aria-live="polite">
      <Film
        key={moment.seq}
        code={moment.code}
        muted={localStorage.sounds !== "on"}
      />
      <div className="sr-only">{names[moment.code]}</div>
    </div>
  ) : null;
}
function scores(s: Delivery["score"]) {
  return s.runs + "/" + s.wickets;
}
function Experiment({ options }: { options: Fork[] }) {
  const [idx, pick] = useState(
    Math.max(
      0,
      options.findIndex((f) => special(f.ball.code)),
    ),
  );
  const f = options[idx];
  const [choice, choose] = useState("");
  const [copied, mark] = useState("");
  if (!f) return <p>Waiting for more deliveries. Try a replay above.</p>;
  const alt = choice || (f.ball.code === "6" ? "0" : "6");
  const simulated = change(f, alt);
  const delta = simulated.runs - f.actual.runs;
  const share =
    "Krikbuzz · Fork the Over — innings " +
    f.ball.innings +
    ", " +
    label(f.ball) +
    " → " +
    names[alt] +
    ". Actual " +
    scores(f.actual) +
    ", what if " +
    scores(simulated) +
    " (" +
    outcome(simulated) +
    ").";
  return (
    <div className="experiment">
      <h2>
        Fork the Over <small>WHAT IF?</small>
      </h2>
      <p>
        {f.rest.length
          ? "Replace one ball and replay the remaining deliveries in this over."
          : "Choose a different result for this delivery."}{" "}
        The live score stays unchanged.
      </p>
      <label htmlFor="forkPick">Choose a turning point</label>
      <select
        id="forkPick"
        value={idx}
        onChange={(e) => {
          pick(Number(e.target.value));
          choose("");
          mark("");
        }}
      >
        {options.map((o, i) => (
          <option key={o.ball.seq} value={i}>
            {label(o.ball)} · {scores(o.ball.score)}{" "}
            {o.before.free ? "· Free hit" : ""}
          </option>
        ))}
      </select>
      <div className="swap" role="group" aria-label="Replacement outcome">
        {["0", "1", "2", "4", "6", "W"].map((c) => (
          <button
            key={c}
            disabled={c === f.ball.code || (c === "W" && f.before.free)}
            aria-pressed={alt === c}
            onClick={() => {
              choose(c);
              mark("");
            }}
          >
            {names[c]}
          </button>
        ))}
      </div>
      <div className="compare" aria-live="polite">
        <div>
          Actual<strong>{scores(f.actual)}</strong>
          {outcome(f.actual)}
        </div>
        <div>
          With {names[alt].toLowerCase()}
          <strong>{scores(simulated)}</strong>
          {outcome(simulated)}
        </div>
      </div>
      <p>
        <b>
          {delta > 0 ? "+" : ""}
          {delta} runs
        </b>{" "}
        ·{" "}
        {simulated.wickets === f.actual.wickets
          ? "Same wickets"
          : simulated.wickets > f.actual.wickets
            ? "One more wicket"
            : "One wicket saved"}
        {simulated.done && simulated.seq < f.actual.seq
          ? " · Innings ends early"
          : ""}
      </p>
      <button
        className="quiet"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(share);
            mark("Copied");
          } catch {
            mark(share);
          }
        }}
      >
        Copy comparison
      </button>{" "}
      <span role="status">{copied}</span>
    </div>
  );
}
export default function Moments({ feed }: { feed: Delivery[] }) {
  const [open, toggle] = useState(false),
    [enabled, setEnabled] = useState(localStorage.effects !== "off"),
    [sound, unmute] = useState(false);
  const [clip, watch] = useState({ code: "W", id: 0, title: "Wicket preview" });
  const [frozen, capture] = useState<Delivery[]>([]);
  const options = forks(frozen);
  const big = feed.find((b) => special(b.code));
  function load() {
    capture(feed);
    watch({
      code: big?.code || "W",
      id: clip.id + 1,
      title: big ? "Replay • " + label(big) : "Wicket preview",
    });
  }
  return (
    <article className="moments">
      <div className="tools">
        <button
          aria-expanded={open}
          aria-controls={open ? "studio-panel" : undefined}
          onClick={() => {
            if (!open) load();
            toggle(!open);
          }}
          className="studio"
        >
          <svg width="27" height="27" viewBox="0 0 32 32" aria-hidden="true">
            <circle
              cx="16"
              cy="16"
              r="14"
              stroke="currentColor"
              fill="none"
              strokeWidth="2"
            />
            <path d="M13 9L23 16L13 23Z" fill="currentColor" />
          </svg>
          <span>
            Replay studio<em>Fork the Over</em>
          </span>{" "}
          {open ? "−" : "+"}
        </button>
        <button
          aria-pressed={enabled}
          className="quiet"
          onClick={() => {
            localStorage.effects = enabled ? "off" : "on";
            setEnabled(!enabled);
          }}
        >
          FX {enabled ? "on" : "off"}
        </button>
        {typeof AudioContext !== "undefined" && (
          <button
            className="quiet"
            aria-pressed={sound}
            onClick={() => {
              if (!sound) {
                audio ??= new AudioContext();
                void audio.resume();
              }
              localStorage.sounds = sound ? "off" : "on";
              unmute(!sound);
            }}
          >
            Sound {sound ? "on" : "off"}
          </button>
        )}
      </div>
      {open && (
        <div className="lab" id="studio-panel">
          <div className="movie">
            <Film key={clip.id} code={clip.code} muted={!sound} />
            <label aria-live="polite">{clip.title}</label>
          </div>
          <div className="swap">
            {["W", "4", "6"].map((code) => (
              <button
                key={code}
                aria-pressed={clip.code === code}
                onClick={() =>
                  watch({
                    code,
                    id: clip.id + 1,
                    title: names[code] + " preview",
                  })
                }
              >
                ▷ {names[code]}
              </button>
            ))}
          </div>
          <div className="tape" aria-label="Recent highlights">
            {frozen
              .filter((b) => special(b.code))
              .slice(0, 8)
              .map((b) => (
                <button
                  key={b.seq}
                  onClick={() =>
                    watch({
                      id: clip.id + 1,
                      code: b.code,
                      title: "Replay • " + label(b),
                    })
                  }
                >
                  {label(b)}
                </button>
              ))}
          </div>
          <div className="refresh">
            Snapshot · {frozen.length ? "ball #" + frozen[0].seq : "waiting"}
            <button className="quiet" onClick={load}>
              Refresh balls ↻
            </button>
          </div>
          <Experiment key={frozen[0]?.seq} options={options} />
        </div>
      )}
    </article>
  );
}
