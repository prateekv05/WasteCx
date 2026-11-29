/**
 * Creates or updates the analytics_job role. Run after migrations:
 *   pnpm db:analytics-role
 * Connects with DATABASE_URL (an owner role) and reads ANALYTICS_DB_PASSWORD.
 * Never prints the password. Safe to rerun: it rotates the password and resets grants.
 */
import { existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import {
  ANALYTICS_ROLE,
  buildAnalyticsRoleStatements,
  validateAnalyticsPassword,
} from "../src/db/analytics-role.ts";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set.");
const password = validateAnalyticsPassword(process.env.ANALYTICS_DB_PASSWORD);

const sql = neon(url);

// Postgres quotes the literal itself, so no client-side escaping is involved.
const [quoted] = await sql.query("select quote_literal($1) as lit", [password]);
const [existing] = await sql.query("select 1 from pg_roles where rolname = $1", [ANALYTICS_ROLE]);

const statements = buildAnalyticsRoleStatements(String(quoted?.lit), existing !== undefined);
await sql.transaction(statements.map((s) => sql.query(s)));

console.log(`${existing ? "Updated" : "Created"} role ${ANALYTICS_ROLE} and reset its grants.`);
