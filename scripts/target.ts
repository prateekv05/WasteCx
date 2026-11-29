import { existsSync } from "node:fs";
import { parseArgs } from "node:util";

/** Loads .env.local and resolves `--target main|eval` (default main) to a database URL. */
export function loadTarget(): { name: string; url: string } {
  // loadEnvFile never overrides variables already set in the shell.
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const { values } = parseArgs({ options: { target: { type: "string", default: "main" } } });
  const name = values.target;
  if (name !== "main" && name !== "eval") throw new Error("--target must be main or eval.");
  const main = process.env.DATABASE_URL;
  const url = name === "eval" ? process.env.EVAL_DATABASE_URL : main;
  if (!url) throw new Error(`The database URL for "${name}" is not set.`);
  if (name === "eval" && url === main) {
    throw new Error("EVAL_DATABASE_URL must differ from DATABASE_URL.");
  }
  return { name, url };
}
