import assert from "node:assert/strict";
import WebSocket from "ws";
import { setTimeout as wait } from "node:timers/promises";
const urls = (
  process.env.TEST_URL || "http://127.0.0.1:3020,http://127.0.0.1:3021"
).split(",");
async function get(path) {
  const res = await fetch(urls[0] + "/api/" + path);
  assert.equal(res.status, 200);
  return res.json();
}
const current = async () =>
  (await get("matches")).find((m) => m.id === "demo").state.seq;
assert.deepEqual(await get("health"), { status: "ok" });
const initial = await current();
const connections = [];
let worst = 0,
  interval = 0;
try {
  await Promise.all(
    Array.from(
      { length: 50 },
      (_, i) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(
            urls[i % urls.length].replace(/^http/, "ws") +
              "/ws?matchId=demo&since=" +
              initial,
          );
          const log = new Map();
          connections.push({ ws, log });
          ws.once("open", resolve);
          ws.once("error", reject);
          ws.on("message", (raw) => {
            const b = JSON.parse(raw);
            if (b.type !== "ball") return;
            assert.equal(b.seq, initial + log.size + 1);
            assert.ok(b.commentary);
            log.set(b.seq, { received: Date.now(), score: b.score });
          });
        }),
    ),
  );
  const start = await current();
  await wait(17500);
  const end = await current();
  await wait(1050);
  const { balls } = await get("matches/demo/balls?since=" + start);
  assert.ok(end - start >= 5);
  assert.ok(balls.length >= end - start);
  for (let i = 0; i < end - start; i++) {
    const b = balls[i];
    assert.equal(b.seq, start + i + 1);
    if (i)
      interval = Math.max(interval, b.recordedAt - balls[i - 1].recordedAt);
    for (const { log, ws } of connections) {
      assert.equal(ws.readyState, 1);
      const entry = log.get(b.seq);
      assert.ok(entry, "missing seq " + b.seq);
      assert.deepEqual(entry.score, b.score);
      worst = Math.max(worst, entry.received - b.recordedAt);
    }
  }
  console.log({
    clients: connections.length,
    balls: end - start,
    checks: 50 * (end - start),
    maxLatencyMs: worst,
    maxIntervalMs: interval,
  });
  assert.ok(interval <= 3000);
  assert.ok(worst < 1000);
} finally {
  for (const { ws } of connections) ws.close();
}
