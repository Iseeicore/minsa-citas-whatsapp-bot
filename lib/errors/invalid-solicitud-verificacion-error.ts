import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";

const SOLICITUD_ERROR_TEXTS: Readonly<Record<SolicitudVerificacionErrorCode, string>> = {
  [SolicitudVerificacionErrorCode.RECORD_FORMAT]: "La solicitud de verificación no cumple su contrato.",
  [SolicitudVerificacionErrorCode.CLOSURE_FAILED]: "No se pudo cerrar la solicitud de verificación anterior.",
  [SolicitudVerificacionErrorCode.EXPIRED]: "La solicitud de verificación ya venció.",
};

export class InvalidSolicitudVerificacionError extends Error {
  constructor(
    readonly code: SolicitudVerificacionErrorCode,
    cause?: DiagnosticCauseError,
  ) {
    super(SOLICITUD_ERROR_TEXTS[code], { cause });
    this.name = "InvalidSolicitudVerificacionError";
  }
}
