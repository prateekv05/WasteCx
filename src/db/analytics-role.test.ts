import { describe, expect, it } from "vitest";
import {
  buildAnalyticsRoleStatements,
  MIN_PASSWORD_LENGTH,
  validateAnalyticsPassword,
} from "./analytics-role";

const literal = "'already-quoted-by-postgres'";

describe("buildAnalyticsRoleStatements", () => {
  it("creates the role when it does not exist and alters it when it does", () => {
    expect(buildAnalyticsRoleStatements(literal, false)[0]).toBe(
      `CREATE ROLE analytics_job WITH LOGIN PASSWORD ${literal}`,
    );
    expect(buildAnalyticsRoleStatements(literal, true)[0]).toBe(
      `ALTER ROLE analytics_job WITH LOGIN PASSWORD ${literal}`,
    );
  });

  it("puts the password only in the role statement", () => {
    const [, ...rest] = buildAnalyticsRoleStatements(literal, false);
    expect(rest.some((s) => s.includes(literal))).toBe(false);
  });

  it("revokes everything before granting", () => {
    const sql = buildAnalyticsRoleStatements(literal, true);
    const firstGrant = sql.findIndex((s) => s.startsWith("GRANT"));
    const lastRevoke = sql.findLastIndex((s) => s.startsWith("REVOKE"));
    expect(lastRevoke).toBeGreaterThan(0);
    expect(firstGrant).toBeGreaterThan(lastRevoke);
  });

  it("grants read on evidence, column-limited accounts, and write on analytics tables only", () => {
    const grants = buildAnalyticsRoleStatements(literal, false).filter((s) => s.startsWith("GRANT"));
    expect(grants).toEqual([
      "GRANT USAGE ON SCHEMA public TO analytics_job",
      "GRANT SELECT ON complaints, districts, service_alerts, holidays TO analytics_job",
      "GRANT SELECT (id, district_code, address) ON accounts TO analytics_job",
      "GRANT SELECT, INSERT, DELETE ON analytics_runs, complaint_clusters, complaint_labels, complaint_spikes TO analytics_job",
    ]);
  });

  it("never grants UPDATE or write access on operational tables", () => {
    const all = buildAnalyticsRoleStatements(literal, false).join("\n");
    expect(all).not.toMatch(/UPDATE/);
    expect(all).not.toMatch(/INSERT[^\n]*\b(complaints|accounts|tickets)\b/);
  });
});

describe("validateAnalyticsPassword", () => {
  it("rejects a missing or short password without echoing it", () => {
    expect(() => validateAnalyticsPassword(undefined)).toThrow("not set");
    const short = "s3cret";
    expect(() => validateAnalyticsPassword(short)).toThrow(String(MIN_PASSWORD_LENGTH));
    try {
      validateAnalyticsPassword(short);
    } catch (e) {
      expect((e as Error).message).not.toContain(short);
    }
  });

  it("accepts a long password", () => {
    const pw = "x".repeat(MIN_PASSWORD_LENGTH);
    expect(validateAnalyticsPassword(pw)).toBe(pw);
  });
});
