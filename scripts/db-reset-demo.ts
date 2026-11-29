/** ALLOW_DB_RESET=1 pnpm db:reset-demo [--target main|eval]: restores mutable tables only. */
import { resetDemo } from "../src/db/seed/reset.ts";
import { loadTarget } from "./target.ts";

const { name, url } = loadTarget();
await resetDemo(url);
console.log(`Reset demo state on ${name}.`);
