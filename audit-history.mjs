import { fresh, play } from "./engine.ts";
import assert from "node:assert/strict";
const get = async (path) =>
  (await fetch("http://127.0.0.1:3020/api/matches" + path)).json();
const [{ state: target }] = await get("");
let s = fresh();
while (s.seq < target.seq) {
  const { balls: rows } = await get("/demo/balls?since=" + s.seq);
  assert.ok(rows.length);
  for (const b of rows) {
    if (b.seq > target.seq) break;
    if (s.done) s = fresh(s.id + 1, s.target ? 0 : s.runs + 1, s.seq);
    s = play(s, b.code).score;
    assert.deepEqual(s, b.score);
  }
}
assert.deepEqual(s, target);
console.log("Rebuilt", s.seq, "deliveries, innings", s.id);
if (s.id > 1) {
  const summary = await get("/demo/summary");
  assert.equal(summary.highlights.length, 3);
  console.log("Validated summary length for innings", summary.innings_id);
}
