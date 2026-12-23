import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import WebSocket from "ws";
const secret = () => randomBytes(32).toString("hex");
const project = "krik-test-" + secret().slice(0, 12);
const env = {
  ...process.env,
  POSTGRES_PASSWORD: secret(),
  JWT_SECRET: secret(),
  APP_DB_PASSWORD: secret(),
  GEMINI_API_KEY: "",
  OUTCOME_WEIGHTS: "0,1,0,0,0,0,0,0,0,0,0",
};
mkdirSync("release-artifacts", { recursive: true });
const empty = "release-artifacts/test.env";
writeFileSync(empty, "# Test variables supplied by runner\n");
const compose = (...args) =>
  execFileSync(
    "docker",
    [
      "compose",
      "--env-file",
      empty,
      "-p",
      project,
      "-f",
      "compose.yaml",
      "-f",
      "compose.test.yaml",
      ...args,
    ],
    {
      encoding: "utf8",
      env,
      timeout: 120000,
      stdio: ["ignore", "pipe", "inherit"],
    },
  ).trim();
const sockets = [];
try {
  compose("up", "-d", "--no-build", "--wait", "--wait-timeout", "90");
  const urls = ["api", "api2"].map(
    (s) => "http://" + compose("port", s, "3010"),
  );
  assert.ok(urls.every((u) => /^http:\/\/127\.0\.0\.1:\d+$/.test(u)));
  async function api(i, path, data, token, expected = 200) {
    const res = await fetch(urls[i % 2] + "/api/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(res.status, expected, path + " returned " + res.status);
    return res.json();
  }
  const root = "matches/demo/";
  const current = async () => (await api(1, "matches"))[0];
  const owner = {
    name: "Controller",
    email: "controller@example.invalid",
    password: secret(),
  };
  await api(0, "auth/signup", owner);
  compose(
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "krik",
    "-c",
    "update users set role='admin' where email='controller@example.invalid'",
  );
  const admin = (await api(1, "auth/login", owner)).token;
  const control = (action) => api(0, root + "simulate", { action }, admin);
  await control("pause");
  const start = await current();
  assert.ok(start.open);
  const [innings, over] = start.open.split("-").map(Number);
  const users = [];
  for (let i = 0; i < 15; i++) {
    const account = {
      email: "user" + i + "@example.invalid",
      name: "Pilot " + i,
      password: secret(),
      role: "admin",
    };
    const fan = await api(i, "auth/signup", account);
    assert.equal(fan.user.role, "fan");
    const identity = await api(i + 1, "auth/login", account);
    assert.equal(identity.user.id, fan.user.id);
    users.push(identity);
  }
  assert.equal(new Set(users.map((u) => u.user.id)).size, 15);
  console.log("15 unique users registered and logged in across both gateways");
  const seen = [];
  await Promise.all(
    users.map(async ({ token }, i) => {
      await api(i, root + "simulate", { action: "step" }, token, 403);
      const pick = { innings, over, bucket: ["0-5", "6-10", "11+"][i % 3] };
      await api(i, root + "predictions", pick, token);
      await api(i + 1, root + "predictions", pick, token, 409);
      const socket = new WebSocket(
        urls[i % 2].replace("http", "ws") +
          "/ws?matchId=demo&since=" +
          start.seq,
      );
      sockets.push(socket);
      const log = { events: [], ranks: null };
      seen.push(log);
      socket.on("message", (msg) => {
        const e = JSON.parse(msg);
        if (e.type === "ball") log.events.push(e.seq);
        if (e.type === "leaderboard_update") log.ranks = e.rows;
      });
      await once(socket, "open");
    }),
  );
  await api(0, root + "chat", { text: "Great shot!" }, users[0].token, 503);
  assert.equal((await api(1, root + "chat")).length, 0);
  while ((await current()).state.legal < over * 6) await control("step");
  await wait(1500);
  const end = await current();
  const ranks = await api(1, root + "leaderboard");
  assert.equal(ranks.length, 15);
  for (const [i, { user }] of users.entries()) {
    const row = ranks.find((r) => r.userId === user.id);
    assert.equal(row.picks, 1);
    assert.equal(row.points, [3, 10, 3][i % 3]);
    assert.deepEqual(seen[i].ranks, ranks);
  }
  console.log(
    "All 15 picks settled once with live ranking events. Missing moderation provider blocked chat.",
  );
  compose("stop", "cache");
  try {
    await control("step");
    await wait(1700);
    for (const log of seen) assert.equal(log.events.at(-1), end.seq + 1);
    console.log("PostgreSQL caught up all sockets during Redis outage");
  } finally {
    compose("start", "cache");
  }
  await wait(4500);
  await control("step");
  await wait(1500);
  for (const log of seen)
    assert.deepEqual(
      log.events,
      Array.from(
        { length: end.seq + 2 - start.seq },
        (_, i) => start.seq + i + 1,
      ),
    );
  console.log("No missing or duplicated balls after Redis recovery");
} finally {
  for (const socket of sockets) socket.terminate();
  compose("down", "--volumes");
}
