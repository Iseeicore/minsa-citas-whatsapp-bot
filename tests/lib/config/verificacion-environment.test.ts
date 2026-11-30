import { getVerificacionEnvironmentPolicy } from "@/lib/config/verificacion-environment";
import { describe, expect, it } from "vitest";

describe("política central por ambiente", () => {
  it.each([
    { environment: "development", localHttp: true, developmentCsp: true, retention: false },
    { environment: "test", localHttp: true, developmentCsp: false, retention: false },
    { environment: "production", localHttp: false, developmentCsp: false, retention: true },
    { environment: "staging", localHttp: false, developmentCsp: false, retention: true },
    { environment: "__proto__", localHttp: false, developmentCsp: false, retention: true },
    { environment: undefined, localHttp: false, developmentCsp: false, retention: true },
  ])("aplica la política explícita o cerrada: $environment", ({ environment, localHttp, developmentCsp, retention }) => {
    const policy = getVerificacionEnvironmentPolicy({ NODE_ENV: environment });
    expect(policy.publicProtocols.has("http:")).toBe(localHttp);
    expect(policy.publicProtocols.has("https:")).toBe(true);
    expect(policy.allowDevelopmentCsp).toBe(developmentCsp);
    expect(policy.requireRetention).toBe(retention);
    expect(policy.requireRealMinsa).toBe(retention);
    expect(policy.requireWorker).toBe(retention);
  });
});
