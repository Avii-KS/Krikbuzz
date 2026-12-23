import { cachedLine } from "./commentary";
import { ask } from "./stats";
import express from "express";
import jwt from "jsonwebtoken";
import argon from "argon2";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import { q, tx, tick, ranks, emit, env, redis, dbStats } from "./db";
import { buckets, windowFor } from "./engine";
import { moderate } from "./ai";
import { start } from "./worker";
const secret = env.JWT_SECRET || randomUUID();
if (env.DATABASE_URL && (!env.JWT_SECRET || secret.length < 32))
  throw Error("Set JWT_SECRET");
export const app = express();
app.disable("x-powered-by");
const corsOrigins = new Set((env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean));
const metrics = {
  apiErrors: 0,
  unauthorized: 0,
  replays: 0,
  recovered: 0,
  dispatchMs: 0,
};
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${env.CORS_ORIGINS ? env.CORS_ORIGINS.split(",").map((origin) => origin.trim()).filter(Boolean).join(" ") : ""} ws: wss:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'`,
  });
  const origin = req.headers.origin;
  if (origin && corsOrigins.has(origin)) {
    res.set({
      "Access-Control-Allow-Origin": origin,
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Authorization,Content-Type",
    });
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  res.on("finish", () => {
    if (res.statusCode >= 400) {
      metrics.apiErrors++;
      if ([401, 403].includes(res.statusCode)) metrics.unauthorized++;
      console.warn(JSON.stringify({ route: req.path, status: res.statusCode }));
    }
  });
  next();
});
app.use(express.json({ limit: "8kb" }));
function fail(status: number, message: string): never {
  throw Object.assign(Error(message), { status });
}
const attempts = new Map<string, number[]>();
setInterval(() => {
  for (const [k, v] of attempts)
    if (v.at(-1)! < Date.now() - 60000) attempts.delete(k);
}, 60000).unref();
async function limit(key: string, max = 5, ms = 10000) {
  const now = Date.now();
  if (redis) {
    const n = await redis.eval(
      "redis.call('zremrangebyscore',KEYS[1],0,ARGV[1]);redis.call('zadd',KEYS[1],ARGV[2],ARGV[3]);redis.call('pexpire',KEYS[1],ARGV[4]);return redis.call('zcard',KEYS[1])",
      {
        keys: [key],
        arguments: [String(now - ms), String(now), randomUUID(), String(ms)],
      },
    );
    if (Number(n) > max) fail(429, "Please slow down");
  } else {
    const list = (attempts.get(key) || []).filter((t) => now - t < ms);
    attempts.set(key, [...list, now].slice(-max));
    if (list.length >= max) fail(429, "Please slow down");
  }
}
const auth = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(8).max(128),
  name: z
    .string()
    .trim()
    .min(2)
    .max(32)
    .regex(/^[^<>\p{Cc}\p{Cf}]+$/u)
    .optional(),
});
app.post("/api/auth/:action", async (req, res) => {
  await limit("auth:" + req.ip, 90, 60000);
  const { email, password, name } = auth.parse(req.body);
  const identifier = createHash("sha256").update(email).digest("hex");
  await limit("auth:" + req.ip + ":" + identifier, 12, 60000);
  let user;
  if (req.params.action === "signup") {
    [user] = await q(
      "insert into users(email,name,password) values($1,$2,$3) returning *",
      email,
      name || "Fan " + randomUUID().slice(0, 6),
      await argon.hash(password, { type: argon.argon2id }),
    );
  } else if (req.params.action === "login") {
    [user] = await q("select * from users where email=$1", email);
    if (!user || !(await argon.verify(user.password, password)))
      fail(401, "Invalid credentials");
  } else fail(404, "Unknown action");
  const profile = { id: user.id, name: user.name, role: user.role };
  res.json({
    user: { ...profile, email: user.email },
    token: jwt.sign(profile, secret, { expiresIn: "8h" }),
  });
});
const path = "/api/matches/demo";
const match = async () => {
  const [m] = await q("select * from matches");
  return {
    ...m,
    innings: m.state.id,
    over: Math.min(20, Math.floor(m.state.legal / 6) + 1),
    seq: m.state.seq,
    open: windowFor(m.state),
  };
};
const since = (value: unknown) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(2147483647))
    .parse(value ?? "0");
const balls = (n: number) =>
  q("select data,ai from balls where seq>$1 order by seq limit 300", n).then(
    (rows) =>
      rows.map((r) => {
        const commentary = r.ai || cachedLine(r.data);
        return {
          ...r.data,
          commentary,
          ai: commentary,
          commentarySource: r.ai ? "live" : "cached",
        };
      }),
  );
app.get("/api/health", async (_, res) => {
  await q("select 1");
  res.json({ status: "ok" });
});
app.get("/api/metrics", async (_, res) =>
  res.json({
    ok: true,
    metrics,
    dbStats,
    redis: redis?.isReady ?? null,
    clients: wss.clients.size,
    ...(
      await q(
        "select (select count(*) from outbox where not published) pending,(select heartbeat from simulator_status limit 1) heartbeat,(select count(*) from jobs where attempts>=3) failed, (select count(*) from jobs where attempts<3) jobs,due,paused from matches",
      )
    )[0],
  }),
);
app.get(path + "/summary", async (_, res) =>
  res.json(
    (await q("select * from summaries order by innings_id desc limit 1"))[0] ||
      null,
  ),
);
app.get("/api/matches", async (_, res) => res.json([await match()]));
app.get(path + "/balls", async (req, res) => {
  let cursor = since(req.query.since);
  const high = (await match()).state.seq;
  res.type("json").write('{"balls":[');
  let first = true;
  while (cursor < high && !res.destroyed) {
    const rows = await balls(cursor);
    if (!rows.length) throw Error("Missing history");
    const page = rows.filter((b) => b.seq <= high);
    if (!page.length) throw Error("Gap in history");
    const ready = res.write(
      (first ? "" : ",") + page.map((b) => JSON.stringify(b)).join(","),
    );
    first = false;
    cursor = page.at(-1).seq;
    if (!ready && !res.destroyed)
      await new Promise<void>((resolve) => {
        const done = () => {
          res.off("close", done);
          res.off("drain", done);
          resolve();
        };
        res.once("close", done);
        res.once("drain", done);
      });
  }
  res.end("]}");
});
app.get(path + "/leaderboard", async (_, res) => res.json(await ranks()));
app.get(path + "/chat", async (_, res) =>
  res.json(
    await q("select *,message as text from chat order by id desc limit 40"),
  ),
);
app.post(path + "/ask", async (req, res) => {
  await limit("ask" + req.ip, 30);
  const question = z.string().trim().min(2).max(240).parse(req.body?.question);
  const { answer } = await ask(question);
  res.json({ answer });
});
app.post(path + "/:op", async (req, res) => {
  let claims: jwt.JwtPayload;
  try {
    const token = /^Bearer +([^\s]+)$/i.exec(
      req.headers.authorization ?? "",
    )?.[1];
    if (!token) throw Error("Missing token");
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof decoded === "string" || !Number.isSafeInteger(decoded.id))
      throw Error("Invalid user");
    claims = decoded;
  } catch {
    fail(401, "Sign in to continue");
  }
  const [user] = await q(
    "select id,name,role from users where id=$1",
    claims.id,
  );
  if (!user) fail(401, "Sign in to continue");
  const op = req.params.op;
  if (op === "simulate") {
    if (user.role !== "admin" || claims.role !== "admin")
      fail(403, "Admin access required");
    await tick(
      z.enum(["pause", "resume", "step"]).parse(req.body?.action ?? "step"),
    );
    res.json(await match());
    return;
  }
  if (op === "predictions") {
    const { bucket, innings, over } = z
      .object({
        bucket: z.enum(buckets),
        innings: z.number().int().positive(),
        over: z.number().int().min(1).max(20),
      })
      .parse(req.body);
    const overId = innings + "-" + over;
    await tx(async (run) => {
      const [{ state: s }] = await run("select state from matches for update");
      if (windowFor(s) !== overId) fail(409, "Prediction window closed");
      await run(
        "insert into overs values($1,$2,$3,0) on conflict do nothing",
        overId,
        s.id,
        Math.floor(s.legal / 6) + 2,
      );
      await run(
        "insert into predictions(user_id,over_id,bucket) values($1,$2,$3)",
        user.id,
        overId,
        bucket,
      );
    });
    res.json({ bucket, innings, over });
    return;
  }
  if (op !== "chat") fail(404, "Unknown action");
  await limit("chat" + user.id);
  const message = z
    .string()
    .trim()
    .min(1)
    .max(240)
    .regex(/^[^\p{Cc}]+$/u)
    .parse(req.body?.text);
  if (/https?:|www\.|\b(spam|idiot|fuck|shit|kill|hate)\b/i.test(message))
    fail(422, "Message blocked");
  if (env.DATABASE_URL && !env.GEMINI_API_KEY)
    fail(503, "Moderation unavailable");
  if (env.GEMINI_API_KEY) {
    const allowed = await moderate(message);
    if (allowed === null) fail(503, "Moderation unavailable");
    if (!allowed) fail(422, "Message blocked");
  }
  res.json(
    await tx(async (run) => {
      const [row] = await run(
        "insert into chat(name,message) values($1,$2) returning *,message as text",
        user.name,
        message,
      );
      await emit(run, { type: "chat", ...row });
      return row;
    }),
  );
});
app.use("/api", (_, res) => res.sendStatus(404));
app.use(express.static("dist"));
app.get("/{*rest}", (_, res) =>
  res.sendFile("dist/index.html", { root: process.cwd() }),
);
app.use(((e: any, req, res, next) => {
  if (res.headersSent) return next(e);
  const status =
    e.code === "23505" ? 409 : e instanceof z.ZodError ? 400 : e.status || 500;
  if (status >= 500)
    console.error(JSON.stringify({ status, code: e.code || e.name }));
  res.status(status).json({
    error:
      e.code === "23505"
        ? "Already registered or prediction submitted"
        : status === 400
          ? "Check your input"
          : status === 503
            ? "Moderation unavailable. Try again shortly."
            : status >= 500
              ? "Service unavailable"
              : e.message,
  });
}) as express.ErrorRequestHandler);
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const cursors = new Map<WebSocket, number>();
let high = 0;
function send(ws: WebSocket, payload: string) {
  if (ws.bufferedAmount > 2000000) return ws.terminate();
  if (ws.readyState === WebSocket.OPEN) ws.send(payload);
}
const busy = new Set<WebSocket>();
async function recover(ws: WebSocket) {
  if (busy.has(ws) || !cursors.has(ws) || cursors.get(ws)! >= high) return;
  busy.add(ws);
  metrics.replays++;
  try {
    while (cursors.has(ws) && cursors.get(ws)! < high) {
      // A long history can span many MB. Wait for the peer instead of
      // repeatedly disconnecting it at the live feed's buffer limit.
      if (ws.bufferedAmount > 512 * 1024) {
        await delay(25);
        continue;
      }
      const rows = await balls(cursors.get(ws)!);
      if (!rows.length) break;
      for (const b of rows) {
        if (!cursors.has(ws) || ws.readyState !== WebSocket.OPEN) return;
        if (b.seq !== cursors.get(ws)! + 1)
          throw Error("Non-contiguous history");
        metrics.recovered++;
        send(ws, JSON.stringify(b));
        cursors.set(ws, b.seq);
      }
    }
  } catch {
    ws.terminate();
  } finally {
    busy.delete(ws);
  }
}
function broadcast(e: any) {
  if (e.type === "ball") {
    e.gatewayAt = Date.now();
    metrics.dispatchMs = e.gatewayAt - e.recordedAt;
  }
  if (e.type === "ball") high = Math.max(high, e.seq);
  const payload = JSON.stringify(e);
  for (const [ws, n] of cursors) {
    if (e.type !== "ball") send(ws, payload);
    else if (!busy.has(ws) && n + 1 === e.seq) {
      send(ws, payload);
      cursors.set(ws, e.seq);
    } else if (n < e.seq) void recover(ws);
  }
}
if (env.NODE_ENV !== "test") {
  const pinged = new Set<WebSocket>();
  setInterval(() => {
    for (const ws of wss.clients) {
      if (pinged.has(ws)) {
        ws.terminate();
        continue;
      }
      pinged.add(ws);
      ws.ping();
    }
  }, 30000).unref();
  const server = app.listen(
    Number(env.PORT || 3010),
    env.HOST || "127.0.0.1",
    () => console.log("Krikbuzz listening"),
  );
  server.on("upgrade", (req, socket, head) => {
    try {
      const origin = req.headers.origin;
      if (origin && corsOrigins.size && !corsOrigins.has(origin)) throw Error();
      const url = new URL(req.url!, "http://localhost");
      const n = since(url.searchParams.get("since"));
      if (url.pathname !== "/ws" || url.searchParams.get("matchId") !== "demo")
        throw Error();
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.on("error", () => ws.terminate());
        ws.on("pong", () => pinged.delete(ws));
        ws.on("close", () => {
          pinged.delete(ws);
          cursors.delete(ws);
        });
        cursors.set(ws, n);
        void recover(ws);
      });
    } catch {
      socket.destroy();
    }
  });
  async function check() {
    high = Math.max(high, (await match()).state.seq);
    for (const ws of cursors.keys()) void recover(ws);
  }
  await check();
  setInterval(() => check().catch(console.error), 500);
  if (redis) {
    const sub = redis.duplicate();
    sub.on("error", console.error);
    await sub.connect();
    await sub.subscribe("live", (v) => broadcast(JSON.parse(v)));
  } else start(broadcast);
}
