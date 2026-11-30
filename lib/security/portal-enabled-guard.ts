import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";

export function createPortalEnabledGuard(isEnabled: () => boolean) {
  return {
    assertPortalEnabled(): void {
      if (!isEnabled()) throw new PortalVerificacionError(PortalVerificacionErrorCode.UNAVAILABLE);
    },
  };
}
