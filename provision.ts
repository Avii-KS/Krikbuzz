import { env, pool, tx } from "./db";
const password = env.APP_DB_PASSWORD;
if (!pool || !password || !/^[a-f0-9]{64}$/i.test(password))
  throw Error("APP_DB_PASSWORD must be 32 random bytes encoded as hex");
try {
  await tx(async (run) => {
    await run("select pg_advisory_xact_lock(207)");
    const [role] = await run(
      "select rolsuper,rolcreatedb,rolcreaterole from pg_roles where rolname='krik_runtime'",
    );
    if (role?.rolsuper || role?.rolcreatedb || role?.rolcreaterole)
      throw Error("Unexpected privileged runtime role");
    const command = role ? "alter role" : "create role";
    const [row] = await run(
      "select format('" +
        command +
        " krik_runtime login password %L', $1::text) as ddl",
      password,
    );
    await run(row.ddl);
    await run("grant usage on schema public to krik_runtime");
    await run("grant usage on all sequences in schema public to krik_runtime");
    await run(
      "grant select,insert(email,name,password) on users to krik_runtime",
    );
    await run("grant select,insert on chat to krik_runtime");
    await run("grant select,insert,update(ai) on balls to krik_runtime");
    await run("grant select,update on matches to krik_runtime");
    await run(
      "grant select,insert,update on innings,overs,outbox,predictions,summaries,simulator_status to krik_runtime",
    );
    await run("grant select,insert,update,delete on jobs to krik_runtime");
  });
  console.log("Schema and runtime grants ready");
} catch {
  console.error(
    "Database provisioning failed. Check the database owner, schema and runtime role.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
