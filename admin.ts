import { q } from "./db";
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw Error("Specify the registered email");
const rows = await q(
  "update users set role='admin' where email=$1 returning id",
  email,
);
console.log(
  rows.length ? "Role changed. Sign in again." : "No matching account.",
);
process.exit(rows.length ? 0 : 1);
