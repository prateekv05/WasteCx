import { describe, expect, it } from "vitest";
import {
  parseClockEnv,
  parseDatabaseEnv,
  parseDispatchEnv,
  parseServerEnv,
  parseSessionEnv,
} from "./env";

const valid = {
  DATABASE_URL: "postgres://user:pw@localhost:5432/wastecx",
  ANTHROPIC_API_KEY: "sk-ant-test",
  OPENAI_API_KEY: "sk-test",
  SESSION_SECRET: "x".repeat(32),
};

describe("parseServerEnv", () => {
  it("accepts the required keys and applies defaults", () => {
    const env = parseServerEnv(valid);
    expect(env.ANTHROPIC_CHAT_MODEL).toBe("claude-haiku-5-5");
    expect(env.ANTHROPIC_JUDGE_MODEL).toBe("claude-haiku-5-5");
    expect(env.OPENAI_EMBEDDING_MODEL).toBe("text-embedding-3-small");
    expect(env.DAILY_MESSAGE_CAP).toBe(200);
    expect(env.DISPATCH_FAIL).toBe(false);
    expect(env.ALLOW_DB_RESET).toBe(false);
  });

  it("treats empty strings from a copied .env.example as unset", () => {
    const env = parseServerEnv({ ...valid, EVAL_DATABASE_URL: "", DEMO_NOW: "" });
    expect(env.EVAL_DATABASE_URL).toBeUndefined();
    expect(env.DEMO_NOW).toBeUndefined();
  });

  it("parses 0/1 flags and numeric caps", () => {
    const env = parseServerEnv({ ...valid, DISPATCH_FAIL: "1", DAILY_MESSAGE_CAP: "50" });
    expect(env.DISPATCH_FAIL).toBe(true);
    expect(env.DAILY_MESSAGE_CAP).toBe(50);
  });

  it("names missing keys without printing any secret value", () => {
    const secret = "sk-ant-super-secret-value";
    let message = "";
    try {
      parseServerEnv({ ANTHROPIC_API_KEY: secret, SESSION_SECRET: "short" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("SESSION_SECRET");
    expect(message).not.toContain(secret);
    expect(message).not.toContain("short");
  });

  it("rejects an unknown flag value", () => {
    expect(() => parseServerEnv({ ...valid, DISPATCH_FAIL: "yes" })).toThrow(/DISPATCH_FAIL/);
  });
});

describe("parseClockEnv", () => {
  it("accepts DEMO_NOW with an offset", () => {
    expect(parseClockEnv({ DEMO_NOW: "2026-12-02T14:00:00-06:00" }).DEMO_NOW).toBe(
      "2026-12-02T14:00:00-06:00",
    );
  });

  it("rejects DEMO_NOW without an offset (ambiguous instant)", () => {
    expect(() => parseClockEnv({ DEMO_NOW: "2026-12-02T14:00:00" })).toThrow(/DEMO_NOW/);
  });

  it("does not require secrets", () => {
    expect(parseClockEnv({})).toEqual({ DEMO_NOW: undefined });
  });
});

describe("parseDatabaseEnv", () => {
  it("needs only DATABASE_URL, so scripts run without API keys", () => {
    expect(parseDatabaseEnv({ DATABASE_URL: valid.DATABASE_URL }).DATABASE_URL).toBe(valid.DATABASE_URL);
  });

  it("names the missing key without printing values", () => {
    expect(() => parseDatabaseEnv({ DATABASE_URL: "" })).toThrow("DATABASE_URL");
  });
});

describe("parseSessionEnv", () => {
  it("needs only SESSION_SECRET, so sign-in works without API keys", () => {
    expect(parseSessionEnv({ SESSION_SECRET: valid.SESSION_SECRET })).toEqual({
      SESSION_SECRET: valid.SESSION_SECRET,
    });
  });

  it("names a short secret without printing it", () => {
    let message = "";
    try {
      parseSessionEnv({ SESSION_SECRET: "tiny-secret" });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("SESSION_SECRET");
    expect(message).not.toContain("tiny-secret");
  });
});

describe("parseDispatchEnv", () => {
  it.each([
    [{}, false],
    [{ DISPATCH_FAIL: "0" }, false],
    [{ DISPATCH_FAIL: "1" }, true],
  ])("reads %j", (source, expected) => {
    expect(parseDispatchEnv(source)).toEqual({ DISPATCH_FAIL: expected });
  });

  it("rejects an unknown value", () => {
    expect(() => parseDispatchEnv({ DISPATCH_FAIL: "true" })).toThrow(/DISPATCH_FAIL/);
  });
});
