import { tx, tick, redis, env, pool, q } from "./db";
import { commentary, summarize } from "./ai";
export function start(send: (data: any) => void) {
  function loop(fn: () => Promise<unknown>, ms: number) {
    async function step() {
      try {
        await fn();
      } catch (e) {
        console.error(e);
      } finally {
        setTimeout(step, ms);
      }
    }
    void step();
  }
  let leader: import("pg").PoolClient | undefined;
  if (pool) pool.on("error", (e) => console.error(e.message));
  let last = 0;
  loop(async () => {
    if (pool && !leader) {
      const c = await pool.connect();
      try {
        if (
          !(await c.query("select pg_try_advisory_lock(208) active")).rows[0]
            .active
        ) {
          c.release();
          return;
        }
      } catch (e) {
        c.release(true);
        throw e;
      }
      leader = c;
      c.once("error", () => {
        leader = undefined;
        c.release(true);
      });
    }
    if (Date.now() - last > 2000) {
      last = Date.now();
      await q(
        "insert into simulator_status values(1,$1) on conflict(id) do update set heartbeat=excluded.heartbeat",
        last,
      );
    }
    await tick();
  }, 200);
  loop(
    () =>
      tx(async (run) => {
        for (const row of await run(
          "select * from outbox where not published order by id limit 50 for update skip locked",
        )) {
          const event = { ...row.data, eventId: row.id };
          if (redis) await redis.publish("live", JSON.stringify(event));
          else send(event);
          await run("update outbox set published=true where id=$1", row.id);
        }
      }),
    100,
  );
  if (env.GEMINI_API_KEY) {
    loop(commentary, 500);
    loop(summarize, 10000);
  }
}
if (env.WORKER === "1") {
  if (!redis) throw Error("Redis required");
  start(() => {});
}
