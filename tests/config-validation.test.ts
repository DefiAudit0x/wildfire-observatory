/**
 * v2.6.0 — S-M12: GENERAL_LIMIT_MAX validation.
 * "abc" used to become NaN and "0" became 0 — both handed straight to
 * express-rate-limit as the request ceiling (bricking every request or
 * disabling the limiter). Malformed values now fall back to 100 with a
 * boot-time warning.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ORIGINAL = process.env.GENERAL_LIMIT_MAX;
const ORIGINAL_PORT = process.env.PORT;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_JWT_SECRET = process.env.JWT_SECRET;
const ORIGINAL_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ORIGINAL_ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH;
const ORIGINAL_SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD;
const ORIGINAL_SUPER_ADMIN_PASSWORD_HASH = process.env.SUPER_ADMIN_PASSWORD_HASH;

async function loadConfig(value: string | undefined): Promise<number> {
  vi.resetModules();
  if (value === undefined) delete process.env.GENERAL_LIMIT_MAX;
  else process.env.GENERAL_LIMIT_MAX = value;
  const mod = await import("../server/config.js");
  return mod.default.generalLimitMax;
}

async function loadPort(value: string | undefined): Promise<number> {
  vi.resetModules();
  if (value === undefined) delete process.env.PORT;
  else process.env.PORT = value;
  const mod = await import("../server/config.js");
  return mod.default.port;
}

async function loadProductionConfig(secret: string | undefined): Promise<void> {
  vi.resetModules();
  process.env.NODE_ENV = "production";
  if (secret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = secret;
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PASSWORD_HASH;
  delete process.env.SUPER_ADMIN_PASSWORD;
  delete process.env.SUPER_ADMIN_PASSWORD_HASH;
  await import("../server/config.js");
}

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.GENERAL_LIMIT_MAX;
  else process.env.GENERAL_LIMIT_MAX = ORIGINAL;
  if (ORIGINAL_PORT === undefined) delete process.env.PORT;
  else process.env.PORT = ORIGINAL_PORT;
  if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  if (ORIGINAL_JWT_SECRET === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = ORIGINAL_JWT_SECRET;
  if (ORIGINAL_ADMIN_PASSWORD === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = ORIGINAL_ADMIN_PASSWORD;
  if (ORIGINAL_ADMIN_PASSWORD_HASH === undefined) delete process.env.ADMIN_PASSWORD_HASH;
  else process.env.ADMIN_PASSWORD_HASH = ORIGINAL_ADMIN_PASSWORD_HASH;
  if (ORIGINAL_SUPER_ADMIN_PASSWORD === undefined) delete process.env.SUPER_ADMIN_PASSWORD;
  else process.env.SUPER_ADMIN_PASSWORD = ORIGINAL_SUPER_ADMIN_PASSWORD;
  if (ORIGINAL_SUPER_ADMIN_PASSWORD_HASH === undefined) delete process.env.SUPER_ADMIN_PASSWORD_HASH;
  else process.env.SUPER_ADMIN_PASSWORD_HASH = ORIGINAL_SUPER_ADMIN_PASSWORD_HASH;
});

describe("production JWT secret validation", () => {
  it("rejects the JWT_SECRET published in the production example", async () => {
    const example = readFileSync(resolve(process.cwd(), ".env.production.example"), "utf8");
    const exampleSecret = example.match(/^JWT_SECRET=(.*)$/m)?.[1] ?? "";
    expect(exampleSecret).toBe("");
    await expect(loadProductionConfig("change-this-to-a-random-64-char-string")).rejects.toThrow(/JWT_SECRET/);
  });

  it("rejects short production secrets", async () => {
    await expect(loadProductionConfig("short-secret-123")).rejects.toThrow(/JWT_SECRET/);
  });

  it("accepts a 64-character hex secret with 15 distinct symbols", async () => {
    await expect(loadProductionConfig(`${"0123456789abcde"}${"0".repeat(49)}`)).resolves.toBeUndefined();
  });

  it("continues rejecting missing, padded, and known placeholder secrets", async () => {
    await expect(loadProductionConfig(undefined)).rejects.toThrow(/JWT_SECRET/);
    await expect(loadProductionConfig(`${"a".repeat(32)} `)).rejects.toThrow(/JWT_SECRET/);
    await expect(loadProductionConfig("change-me-in-production")).rejects.toThrow(/JWT_SECRET/);
  });
});

describe("S-M12: GENERAL_LIMIT_MAX validation", () => {
  it("defaults to 100 when unset", async () => {
    expect(await loadConfig(undefined)).toBe(100);
  });

  it("falls back to 100 for NaN garbage", async () => {
    expect(await loadConfig("abc")).toBe(100);
  });

  it("falls back to 100 for 0 (would have disabled the limiter)", async () => {
    expect(await loadConfig("0")).toBe(100);
  });

  it("falls back to 100 for negatives and non-integers", async () => {
    expect(await loadConfig("-5")).toBe(100);
    expect(await loadConfig("12.5")).toBe(100);
  });

  it("honors a valid override", async () => {
    expect(await loadConfig("150")).toBe(150);
  });
});

describe("v2.15.0: PORT validation (parsePort no longer prefix-parses)", () => {
  it("falls back to 3000 for prefix-parsed garbage like 4000px", async () => {
    expect(await loadPort("4000px")).toBe(3000);
  });

  it("falls back to 3000 for non-integers like 4000.5", async () => {
    expect(await loadPort("4000.5")).toBe(3000);
  });

  it("honors a valid port", async () => {
    expect(await loadPort("4567")).toBe(4567);
  });

  it("rejects out-of-range values", async () => {
    expect(await loadPort("0")).toBe(3000);
    expect(await loadPort("70000")).toBe(3000);
    expect(await loadPort("-1")).toBe(3000);
  });
});
