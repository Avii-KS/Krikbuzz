import { cachedLine } from "./commentary";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createClient } from "redis";
import { fresh, play, draw, points, windowFor, type State } from "./engine";
export const env = process.env;
export const pool = env.DATABASE_URL
  ? new pg.Pool({
      connectionString: env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
      keepAlive: true,
      statement_timeout: 15000,
    })
  : null;
pool?.on("error", (err) =>
  console.error("Idle database connection failed", err.name),
);
const local = pool ? null : new PGlite(env.DATA_DIR || "./data-live");
export const redis = env.REDIS_URL
  ? createClient({ url: env.REDIS_URL, disableOfflineQueue: true }).on(
      "error",
      console.error,
    )
  : null;
if (redis) await redis.connect();
type Q = (sql: string, ...args: any[]) => Promise<any[]>;
export const dbStats = { queries: 0, lastMs: 0 };
const bind =
  (c: any): Q =>
  async (sql, ...args) => {
    const start = performance.now();
    try {
      return (await c.query(sql, args)).rows;
    } finally {
      dbStats.queries++;
      dbStats.lastMs = performance.now() - start;
    }
  };
export const q = bind(pool || local);
export async function tx<T>(f: (run: Q) => Promise<T>): Promise<T> {
  if (local) return local.transaction((c) => f(bind(c)));
  const c = await pool!.connect();
  try {
    await c.query("begin");
    const out = await f(bind(c));
    await c.query("commit");
    return out;
  } catch (e) {
    try {
      await c.query("rollback");
    } catch {
      /* connection already closed */
    }
    throw e;
  } finally {
    c.release();
  }
}
if (!pool || env.SCHEMA_READY !== "1")
  await tx(async (run) => {
    if (pool) await run("select pg_advisory_xact_lock(207)");
    for (const sql of readFileSync("schema.sql", "utf8").split(";"))
      if (sql.trim()) await run(sql);
    await run(
      "create table if not exists migrations(version text primary key)",
    );
    if (
      !(await run("select version from migrations where version='001'")).length
    ) {
      for (const sql of readFileSync("migrations/001.sql", "utf8").split(";"))
        if (sql.trim()) await run(sql);
      await run("insert into migrations values('001')");
    }
    await run(
      "insert into matches(id,state) values('demo',$1) on conflict do nothing",
      JSON.stringify(fresh()),
    );
  });
export async function emit(run: Q, data: any) {
  await run("insert into outbox(data) values($1)", JSON.stringify(data));
}
export const ranks = (run: Q = q) =>
  run(
    'select user_id as "userId",name,sum(points)::int as points,count(*)::int as picks from predictions join users on users.id=user_id where points is not null group by user_id,name order by points desc,user_id limit 50',
  );
export async function tick(action = "auto") {
  return tx(async (run) => {
    const [m] = await run("select * from matches for update");
    if (["pause", "resume"].includes(action)) {
      await run("update matches set paused=$1", action === "pause");
      return;
    }
    if (action === "auto" && (m.paused || Number(m.due) > Date.now())) return;
    let s: State = m.state;
    if (s.done) {
      s = fresh(s.id + 1, s.target ? 0 : s.runs + 1, s.seq);
      await emit(run, { type: "match_reset", score: s });
    }
    const b = {
        ...play(s, draw(env.OUTCOME_WEIGHTS?.split(",").map(Number))),
        cycle: Math.ceil(s.id / 2),
        recordedAt: Date.now(),
      },
      next = b.score,
      key = s.id + "-" + b.over;
    const commentary = cachedLine(b);
    Object.assign(b, {
      commentary,
      ai: commentary,
      commentarySource: "cached",
    });
    await run(
      "insert into balls(seq,data) values($1,$2)",
      b.seq,
      JSON.stringify(b),
    );
    await run(
      "insert into innings values($1,$2) on conflict(id) do update set state=excluded.state",
      s.id,
      JSON.stringify(next),
    );
    await run(
      "insert into overs values($1,$2,$3,$4) on conflict(id) do update set runs=excluded.runs",
      key,
      s.id,
      b.over,
      b.overRuns,
    );
    await run(
      "update matches set state=$1,due=$2",
      JSON.stringify(next),
      Date.now() + 2400,
    );
    await emit(run, b);
    if (next.done) {
      const { highlights } = await import("./stats");
      const lines = highlights(next);
      await run(
        "insert into summaries(innings_id,highlights) values($1,$2)",
        next.id,
        JSON.stringify(lines),
      );
      await emit(run, {
        type: "innings_summary",
        innings: next.id,
        highlights: lines,
      });
    }
    if (env.GEMINI_API_KEY)
      await run("insert into jobs(seq) values($1)", b.seq);
    if (b.end || next.done) {
      await settle(run, key, b.overRuns);
      if (next.done)
        await run(
          "update predictions set points=0,settled_at=now() where over_id=$1 and points is null",
          windowFor(s),
        );
      await emit(run, { type: "leaderboard_update", rows: await ranks(run) });
    }
    if (!s.legal || b.end || next.done || b.ball === 1)
      await emit(run, {
        type: "prediction_status",
        open: windowFor(next),
        locked: key,
      });
    return b;
  });
}

export async function settle(run: Q, key: string, runs: number) {
  await run(
    "update predictions set points=case bucket when '0-5' then $2::int when '6-10' then $3::int when '11+' then $4::int else 0 end,settled_at=now() where over_id=$1 and points is null",
    key,
    points("0-5", runs),
    points("6-10", runs),
    points("11+", runs),
  );
}
