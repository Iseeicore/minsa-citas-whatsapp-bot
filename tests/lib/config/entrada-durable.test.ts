import { checkConfig } from "@/lib/config/config-errors";
import { describe, expect, it } from "vitest";

const valid = {
  NODE_ENV: "test",
  META_APP_SECRET: "meta-secret-test",
  META_ACCESS_TOKEN: "meta-token-test",
  META_PHONE_NUMBER_ID: "phone-id-test",
  MINSA_DIGITAL_APP_URL: "https://example.test",
  DATABASE_ENABLED: "true",
  DATABASE_URL: "postgresql://test:test@localhost/inbox_test",
  WEB_VERIFICATION_ENABLED: "false",
  DURABLE_INBOX_ENABLED: "true",
  WEB_VERIFICATION_ENCRYPTION_KEY: Buffer.alloc(32, 73).toString("base64"),
};

describe("durable inbox startup validation", () => {
  it("reports an invalid custody key independently of web verification", () => {
    const issues = checkConfig({ ...valid, WEB_VERIFICATION_ENCRYPTION_KEY: "invalid-key-test" });
    expect(issues.map(({ code }) => code)).toContain("DURABLE_INBOX_KEY_INVALID");
    expect(JSON.stringify(issues)).not.toContain("invalid-key-test");
  });

  it("requires persistence before accepting durable messages", () => {
    expect(checkConfig({ ...valid, DATABASE_ENABLED: "false" }).map(({ code }) => code)).toContain("DURABLE_INBOX_DATABASE_REQUIRED");
  });

  it.each(["TRUE", " true "])("accepts the normalized feature flag %j", (flag) => {
    expect(checkConfig({ ...valid, DURABLE_INBOX_ENABLED: flag })).toEqual([]);
  });

  it("rejects an unrecognized feature flag without enabling it", () => {
    expect(checkConfig({ ...valid, DURABLE_INBOX_ENABLED: "yes" }).map(({ code }) => code)).toContain("DURABLE_INBOX_ENABLED_INVALID");
  });

  it("keeps the legacy path free of durable configuration requirements by default", () => {
    expect(checkConfig({ ...valid, DURABLE_INBOX_ENABLED: undefined, WEB_VERIFICATION_ENCRYPTION_KEY: undefined })).toEqual([]);
  });

  it.each([undefined, "1", "invalid"])("reports invalid retention %s when only the durable inbox is active in production", (retention) => {
    const issues = checkConfig({ ...valid, NODE_ENV: "production", WEB_VERIFICATION_RETENTION_SECONDS: retention });
    expect(issues.map(({ code }) => code)).toContain("WEB_VERIFICATION_RETENTION_INVALID");
    expect(JSON.stringify(issues)).not.toContain('"value":"invalid"');
  });

  it("reports shared retention validation once when both features are active", () => {
    const issues = checkConfig({
      ...valid,
      NODE_ENV: "production",
      WEB_VERIFICATION_ENABLED: "true",
      WEB_VERIFICATION_RETENTION_SECONDS: "1",
    });
    expect(issues.filter(({ code }) => code === "WEB_VERIFICATION_RETENTION_INVALID")).toHaveLength(1);
  });
});
