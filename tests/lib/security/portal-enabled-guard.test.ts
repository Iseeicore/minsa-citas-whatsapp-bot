import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { createPortalEnabledGuard } from "@/lib/security/portal-enabled-guard";
import { describe, expect, it } from "vitest";

describe("portal availability guard", () => {
  it("rechecks the current flag for every operation", () => {
    let enabled = false;
    const guard = createPortalEnabledGuard(() => enabled);
    expect(guard.assertPortalEnabled).toThrow(expect.objectContaining({ code: PortalVerificacionErrorCode.UNAVAILABLE }));
    enabled = true;
    expect(guard.assertPortalEnabled).not.toThrow();
    enabled = false;
    expect(guard.assertPortalEnabled).toThrow(expect.objectContaining({ code: PortalVerificacionErrorCode.UNAVAILABLE }));
  });
});
