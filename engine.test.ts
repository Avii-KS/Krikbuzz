import { it, expect, vi } from "vitest";
import { fresh, play, points, windowFor } from "./engine";
// @ts-ignore supertest is used only in tests
import request from "supertest";
it("rotates and counts extras", () => {
  let s = fresh();
  for (const c of ["1", "0", "0", "0", "0", "Wd", "Nb"]) s = play(s, c).score;
  expect([s.runs, s.legal, s.a]).toEqual([3, 5, 1]);
  s = play(s, "W").score;
  expect([s.legal, s.wickets, s.a]).toEqual([6, 0, 0]);
  expect(play(s, "Lb").score.bowl[1].runs).toBe(0);
});
it("ends innings and chases", () => {
  expect(play({ ...fresh(), wickets: 9 }, "W").score.done).toBe(true);
  expect(play(fresh(2, 3), "4").score.done).toBe(true);
  expect(play({ ...fresh(), legal: 119 }, "0").score.done).toBe(true);
});
it("awards adjacent buckets", () =>
  expect([5, 6, 10, 11].map((n) => points("6-10", n))).toEqual([3, 10, 10, 3]));
it("transactions, identity, moderation and settlement", async () => {
  process.env.DATA_DIR = "memory://";
  delete process.env.DATABASE_URL;
  delete process.env.REDIS_URL;
  delete process.env.GEMINI_API_KEY;
  const { app } = await import("./server");
  const { q, tick, tx, settle } = await import("./db");
  await expect(
    tx(async (run) => {
      await run("update matches set paused=true");
      throw Error("rollback");
    }),
  ).rejects.toThrow("rollback");
  expect((await q("select paused from matches"))[0].paused).toBe(false);
  const http = request(app),
    base = "/api/matches/demo/";
  const account = { email: "fan@example.org", password: "example123" };
  await http.post("/api/auth/signup").send(account).expect(200);
  await http.get("/api/health").expect(200, { status: "ok" });
  const r = await http.post("/api/auth/login").send(account).expect(200);
  expect(r.body.user.role).toBe("fan");
  expect(r.body.user.password).toBeUndefined();
  const post = (op: string, data: any) =>
    http
      .post(base + op)
      .set("Authorization", "Bearer " + r.body.token)
      .send(data);
  await post("simulate", { action: "pause" }).expect(403);
  await http.post("/api/auth/signup").send(account).expect(409);
  await http
    .post("/api/auth/login")
    .send({ ...account, password: "incorrect" })
    .expect(401);
  await http
    .post(base + "simulate")
    .send({ action: "pause" })
    .expect(401);
  await q("update users set role='admin' where email=$1", account.email);
  const admin = (await http.post("/api/auth/login").send(account)).body.token;
  for (const action of ["pause", "resume"]) {
    await http
      .post(base + "simulate")
      .set("Authorization", "Bearer " + admin)
      .send({ action })
      .expect(200);
    expect((await q("select paused from matches"))[0].paused).toBe(
      action === "pause",
    );
  }
  const pick = { innings: 1, over: 2, bucket: "6-10" };
  await post("predictions", pick).expect(200);
  await post("predictions", pick).expect(409);
  for (let i = 0; i < 5; i++)
    await post("chat", { text: i ? "Great shot" : "spam" }).expect(
      i ? 200 : 422,
    );
  await post("chat", { text: "Wow" }).expect(429);
  for (let i = 0; i < 14; i++) await tick("step");
  await post("predictions", pick).expect(409);
  expect((await q("select count(*) n from balls"))[0].n * 1).toBe(14);
  while (!(await q("select settled_at from predictions"))[0].settled_at)
    await tick("step");
  const before = await q("select * from predictions");
  await tx((run) => settle(run, "1-2", 999));
  expect(await q("select * from predictions")).toEqual(before);
  expect(
    (await http.post(base + "ask").send({ question: "What is the weather?" }))
      .body.answer,
  ).toContain("match data");
  for (let i = 0; i < 160; i++) {
    const b = await tick("step");
    if (b?.score.done) break;
  }
  expect((await http.get(base + "summary")).body.highlights).toHaveLength(3);
  const history = await http.get(base + "balls?since=4").expect(200);
  expect(history.body.balls[0].seq).toBe(5);
  expect(
    history.body.balls.every(
      (b: any, i: number) => b.seq === i + 5 && b.commentary,
    ),
  ).toBe(true);
  expect(
    Object.keys(
      (
        await http
          .post(base + "ask")
          .send({ question: "Who is the top scorer?" })
      ).body,
    ),
  ).toEqual(["answer"]);
  const start = (await q("select state from matches"))[0].state.seq;
  for (let i = 0; i < 301; i++) await tick("step");
  const { balls: long } = (
    await http.get(base + "balls?since=" + start).expect(200)
  ).body;
  expect(long.length).toBe(301);
  expect(long[300].seq).toBe(start + 301);
  process.env.GEMINI_API_KEY = "test-only";
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("down")));
  await http
    .post("/api/auth/signup")
    .send({ ...account, email: "other@example.org" })
    .expect(200)
    .then(async (r: any) => {
      await http
        .post(base + "chat")
        .set("Authorization", "Bearer " + r.body.token)
        .send({ text: "Nice shot" })
        .expect(503);
    });
  const { commentary } = await import("./ai");
  await expect(commentary()).rejects.toThrow("down");
  expect((await tick("step"))?.seq).toBeGreaterThan(14);
  const { moderate } = await import("./ai");
  const provider = vi
    .fn()
    .mockRejectedValueOnce(Error("Provider 503"))
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"allowed":true}' }] } }],
      }),
    });
  vi.stubGlobal("fetch", provider);
  expect(await moderate("Nice shot")).toBe(true);
  expect(provider).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
  delete process.env.GEMINI_API_KEY;
  expect((await http.get(base + "leaderboard")).body[0].picks).toBe(1);
}, 60000);

import { change, forks } from "./replay";
it("replays the over without changing the match", () => {
  const a = play(fresh(), "1"),
    b = play(a.score, "W"),
    c = play(b.score, "4"),
    d = play(c.score, "Wd");
  const branch = forks([d, c, b, a]).find((f) => f.ball.seq === b.seq)!;
  const alt = change(branch, "6");
  expect([alt.runs, alt.wickets, alt.legal]).toEqual([12, 0, 3]);
  expect([d.score.runs, d.score.wickets]).toEqual([6, 1]);
});
it("ends a hypothetical chase on the winning delivery", () => {
  const a = play(fresh(2, 5), "1"),
    b = play(a.score, "0"),
    c = play(b.score, "1");
  const alt = change(forks([c, b, a])[1], "6");
  expect(alt.done).toBe(true);
  expect(alt.seq).toBe(b.seq);
});
