import WebSocket from "ws";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const host = (i) => "http://127.0.0.1:" + (3020 + (i % 2));
async function call(i, path, data, token, expected = 200) {
  const res = await fetch(host(i) + "/api/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(data),
  });
  assert.equal(res.status, expected, path + " returned " + res.status);
  return res.json();
}
const base = "matches/demo/";
const state = async () => (await call(0, "matches"))[0];
const begin = await state();
if (process.argv.includes("--load")) {
  let connected = 0,
    errors = 0,
    count = 0;
  const sockets = [],
    latencies = [],
    gateway = [],
    events = new Map();
  for (let i = 0; i < 1000; i++) {
    const socket = new WebSocket(
      host(i).replace("http", "ws") +
        "/ws?matchId=demo&since=" +
        begin.state.seq,
    );
    sockets.push(socket);
    let cursor = begin.state.seq;
    socket.on("open", () => connected++);
    socket.on("error", () => errors++);
    socket.on("message", (raw) => {
      const b = JSON.parse(raw);
      if (b.type !== "ball") return;
      if (b.seq !== ++cursor) errors++;
      const score = JSON.stringify(b.score);
      if (events.has(b.seq) && events.get(b.seq) !== score) errors++;
      events.set(b.seq, score);
      if (count && b.seq > count) {
        latencies.push(Date.now() - b.recordedAt);
        if (b.gatewayAt) gateway.push(b.gatewayAt - b.recordedAt);
      }
    });
    if (i % 50 === 49) await wait(150);
  }
  await wait(2000);
  count = (await state()).state.seq;
  await wait(15500);
  const p99 = (a) => a.sort((x, y) => x - y)[Math.floor(a.length * 0.99)];
  console.log({
    connected,
    errors,
    open: sockets.filter((s) => s.readyState === 1).length,
    deliveries: events.size,
    samples: latencies.length,
    p99ms: p99(latencies),
    gatewayMs: p99(gateway),
  });
  sockets.forEach((s) => s.close());
  assert.equal(connected, 1000);
  assert.equal(errors, 0);
  assert.ok(latencies.length >= 4000);
  assert.ok(p99(latencies) < 1000);
} else {
  const acct = {
    name: "QA fan",
    email: crypto.randomUUID() + "@example.invalid",
    password: crypto.randomUUID(),
    role: "admin",
  };
  const u = await call(0, "auth/signup", acct);
  assert.equal(u.user.role, "fan");
  await call(1, "auth/signup", acct, null, 409);
  const { token } = await call(1, "auth/login", acct);
  await call(0, base + "simulate", { action: "pause" }, token, 403);
  await call(1, base + "predictions", {}, null, 401);
  console.log("Auth and cross-instance RBAC passed");
  const overId = (await state()).open;
  if (overId) {
    const results = await Promise.all(
      [0, 1].map((i) =>
        fetch(host(i) + "/api/" + base + "predictions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          body: JSON.stringify({
            innings: Number(overId.split("-")[0]),
            over: Number(overId.split("-")[1]),
            bucket: "6-10",
          }),
        }).then((r) => r.status),
      ),
    );
    assert.deepEqual(results.sort(), [200, 409]);
    console.log("Concurrent predictions passed");
  }
  for (let i = 0; i < 6; i++)
    await call(i, base + "chat", { text: "spam" }, token, i === 5 ? 429 : 422);
  console.log("Distributed limiter passed");
  const answer = await call(0, base + "ask", {
    question: "Who is the top scorer?",
  });
  assert.match(answer.answer, /Batter|No batter has scored/i);
  console.log(
    answer,
    await call(1, base + "ask", {
      question: "Who is the president of France?",
    }),
  );
  await wait(10500);
  const watcher = new WebSocket(
    host(1).replace("http", "ws") +
      "/ws?matchId=demo&since=" +
      (await state()).seq,
  );
  try {
    const seen = new Map();
    watcher.on("message", (raw) => {
      const e = JSON.parse(raw);
      if (e.type === "chat") seen.set(e.id, e.text);
    });
    await new Promise((resolve, reject) => {
      watcher.once("open", resolve);
      watcher.once("error", reject);
    });
    const chat = await call(0, base + "chat", { text: "Great shot!" }, token);
    assert.ok((await call(1, base + "chat")).some((row) => row.id === chat.id));
    for (let i = 0; i < 40 && !seen.has(chat.id); i++) await wait(100);
    assert.equal(seen.get(chat.id), chat.text);
    console.log(
      "Moderation, persistence and second-gateway WebSocket chat passed",
    );
  } finally {
    watcher.close();
  }
  const end = await state(),
    { balls } = await call(
      0,
      base + "balls?since=" + Math.max(0, end.state.seq - 30),
    );
  console.log(
    {
      live: balls.filter((b) => b.commentarySource === "live").length,
      cached: balls.filter((b) => b.commentarySource === "cached").length,
      seq: end.state.seq,
    },
    await call(0, "health"),
  );
  assert.ok(end.state.seq > begin.state.seq);
}
