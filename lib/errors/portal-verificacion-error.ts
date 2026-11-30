import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";

export class PortalVerificacionError extends Error {
  constructor(
    readonly code: PortalVerificacionErrorCode,
    readonly retryAt?: Date,
  ) {
    super("No se pudo completar la verificación. Revisa el enlace o solicita uno nuevo desde tu chat.");
    this.name = "PortalVerificacionError";
  }
}
