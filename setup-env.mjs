import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parseEnv } from "node:util";
const env = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {};
const missing = ["POSTGRES_PASSWORD", "APP_DB_PASSWORD", "JWT_SECRET"].filter(
  (key) => !(key in env) && !process.env[key],
);
if (missing.length) {
  appendFileSync(
    ".env",
    "\n" +
      missing
        .map((key) => key + "=" + randomBytes(32).toString("hex"))
        .join("\n") +
      "\n",
    { mode: 0o600 },
  );
  console.log("Created missing local secrets:", missing.join(", "));
}
