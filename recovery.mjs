import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import WebSocket from "ws";
import { setTimeout as wait } from "node:timers/promises";
const compose = (...args) =>
  execFileSync("docker", ["compose", ...args], { encoding: "utf8" });
const get = async () =>
  (await (await fetch("http://127.0.0.1:3021/api/matches")).json())[0].state
    .seq;
const start = await get();
assert.ok(start > 10);
const feed = (cursor, stop) =>
  new Promise((resolve, reject) => {
    const ws = new WebSocket(
      "ws://127.0.0.1:3020/ws?matchId=demo&since=" + cursor,
    );
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(Error("replay timeout"));
    }, 20000);
    ws.on("error", reject);
    ws.on("message", (raw) => {
      const e = JSON.parse(raw);
      if (e.type !== "ball") return;
      assert.equal(e.seq, ++cursor);
      if (cursor >= stop) {
        clearTimeout(timeout);
        ws.close();
        resolve(cursor);
      }
    });
  });
const cursor = await feed(start - 10, start + 1);
console.log("Historical replay into live stream passed", cursor);
compose("restart", "api");
await wait(5500);
const next = await get();
assert.ok(next > cursor);
console.log("Gateway restart and catch-up", await feed(cursor, next + 1));
compose("up", "-d", "--scale", "worker=2", "--no-recreate", "worker");
try {
  await wait(5000);
  const locks = compose(
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "krik",
    "-Atc",
    "select count(*) from pg_locks where locktype='advisory' and objid=208 and granted",
  );
  assert.equal(Number(locks), 1);
  console.log("Single simulator leader with two workers passed");
} finally {
  compose("up", "-d", "--scale", "worker=1", "--no-recreate", "worker");
}
const n = await get();
compose("restart", "worker");
await wait(7000);
assert.ok((await get()) > n);
console.log("Durable sequence after worker restart passed");
