import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

const docker = (...args) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();
const services = ["api", "api2", "worker", "cache", "db"];
const images = new Set();
for (const service of services) {
  const id = docker("compose", "ps", "-q", service);
  assert.ok(id, service + " is missing");
  const inspect = (field) =>
    docker("inspect", "--format", "{{" + field + "}}", id);
  assert.equal(inspect(".State.Health.Status"), "healthy", service);
  assert.equal(inspect(".HostConfig.RestartPolicy.Name"), "unless-stopped");
  if (["api", "api2", "worker"].includes(service)) {
    images.add(inspect(".Image"));
    assert.equal(inspect(".Config.User"), "node");
    assert.equal(inspect(".HostConfig.ReadonlyRootfs"), "true");
  } else assert.equal(inspect("len .HostConfig.PortBindings"), "0");
}
assert.equal(
  images.size,
  1,
  "Both gateways and worker should run the same build",
);
console.log(
  "Five healthy services. Private DB and Redis. One non-root read-only app image.",
);
const cache = docker("compose", "ps", "-q", "cache");
const volume = docker(
  "inspect", "--format",
  '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}',
  cache,
);
assert.ok(volume.endsWith("_redis-data"), "Redis needs its named data volume");
assert.equal(
  docker("compose", "exec", "-T", "cache", "redis-cli", "--raw", "config", "get", "appendonly"),
  "appendonly\nyes",
);
console.log("Redis append-only persistence configured");
const origins = [3020, 3021].map((port) => "http://127.0.0.1:" + port);
const login = docker(
  "compose",
  "exec",
  "-T",
  "worker",
  "node",
  "-e",
  "const c=new (require('pg').Client)({connectionString:process.env.DATABASE_URL}); c.connect().then(()=>c.query(\"select current_user,has_table_privilege(current_user,'users','update') as alter_user\")).then(({rows})=>{console.log(JSON.stringify({...rows[0],signing:!!process.env.JWT_SECRET}));return c.end()})",
);
assert.deepEqual(JSON.parse(login), {
  current_user: "krik_runtime",
  alter_user: false,
  signing: false,
});
console.log("Restricted database role and worker signing-key isolation passed");
const sequences = [];
for (const origin of origins) {
  const get = async (path) =>
    fetch(origin + path, { signal: AbortSignal.timeout(10000) });
  const res = await get("/api/health");
  assert.deepEqual(await res.json(), { status: "ok" });
  for (const [key, value] of [
    ["cache-control", "no-store"],
    ["x-content-type-options", "nosniff"],
    ["x-frame-options", "DENY"],
  ])
    assert.equal(res.headers.get(key), value);
  assert.match(
    res.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  const metrics = await (await get("/api/metrics")).json();
  assert.equal(metrics.redis, true);
  assert.equal(metrics.paused, false);
  assert.ok(
    Math.abs(Date.now() - Number(metrics.heartbeat)) < 15000,
    "Stale simulator heartbeat",
  );
  for (const path of [
    "/",
    "/match/demo",
    "/leaderboard/demo",
    "/admin",
    "/login",
    "/signup",
  ]) {
    const doc = await get(path);
    assert.equal(doc.status, 200);
    assert.match(await doc.text(), /id="root"/);
  }
  for (const path of [
    "/api/matches/demo/balls?since=-1",
    "/api/matches/demo/balls?since=1.5",
    "/api/matches/demo/balls?since=abc",
  ]) {
    assert.equal((await get(path)).status, 400);
  }
  assert.equal((await get("/api/matches/no-such-match/balls")).status, 404);
  const snapshot = (await (await get("/api/matches")).json())[0];
  sequences.push(snapshot.seq);
  const response = await (
    await get("/api/matches/demo/balls?since=" + Math.max(0, snapshot.seq - 10))
  ).json();
  assert.ok(response.balls.length >= Math.min(10, snapshot.seq));
  console.log(
    origin,
    "live sequence",
    snapshot.seq,
    "headers, routes and validation passed",
  );
}
await wait(3400);
const result = (await (await fetch(origins[1] + "/api/matches")).json())[0];
assert.ok(result.seq > Math.max(...sequences), "Simulator stalled");
console.log("Simulator advanced to", result.seq);
