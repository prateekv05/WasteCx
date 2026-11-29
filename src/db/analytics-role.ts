/**
 * Least-privilege role for the Python analytics job (docs/DATA_MODEL.md, D012).
 * Pure: builds SQL only, so it is unit tested without a database.
 */

export const ANALYTICS_ROLE = "analytics_job";

/** Evidence the pipeline reads. accounts is column-limited: no names or balances. */
export const ANALYTICS_READ_TABLES = ["complaints", "districts", "service_alerts", "holidays"];
export const ANALYTICS_ACCOUNT_COLUMNS = ["id", "district_code", "address"];

/** Tables the pipeline rewrites on each run. No UPDATE: runs replace rows, they do not edit them. */
export const ANALYTICS_WRITE_TABLES = [
  "analytics_runs",
  "complaint_clusters",
  "complaint_labels",
  "complaint_spikes",
];

/** Neon rejects weak passwords for roles created over SQL; fail early with a clear message. */
export const MIN_PASSWORD_LENGTH = 16;

export function validateAnalyticsPassword(password: string | undefined): string {
  if (!password) throw new Error("ANALYTICS_DB_PASSWORD is not set.");
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`ANALYTICS_DB_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  return password;
}

/**
 * @param passwordLiteral the password already quoted by Postgres `quote_literal()`,
 *   so no client-side escaping can go wrong.
 * @param roleExists rerunning rotates the password and resets grants (idempotent).
 */
export function buildAnalyticsRoleStatements(passwordLiteral: string, roleExists: boolean): string[] {
  const role = ANALYTICS_ROLE;
  return [
    roleExists
      ? `ALTER ROLE ${role} WITH LOGIN PASSWORD ${passwordLiteral}`
      : `CREATE ROLE ${role} WITH LOGIN PASSWORD ${passwordLiteral}`,
    // Start from nothing so a rerun also removes grants that are no longer listed.
    `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`,
    `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${role}`,
    `REVOKE CREATE ON SCHEMA public FROM ${role}`,
    `GRANT USAGE ON SCHEMA public TO ${role}`,
    `GRANT SELECT ON ${ANALYTICS_READ_TABLES.join(", ")} TO ${role}`,
    `GRANT SELECT (${ANALYTICS_ACCOUNT_COLUMNS.join(", ")}) ON accounts TO ${role}`,
    `GRANT SELECT, INSERT, DELETE ON ${ANALYTICS_WRITE_TABLES.join(", ")} TO ${role}`,
  ];
}
