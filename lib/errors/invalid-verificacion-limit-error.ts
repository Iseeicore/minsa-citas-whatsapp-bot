import { VerificacionLimitErrorCode } from "@/lib/enums/verificacion/verificacion-limit-error-code";
import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";

const LIMIT_ERROR_TEXTS: Readonly<Record<VerificacionLimitErrorCode, string>> = {
  [VerificacionLimitErrorCode.INVALID_POLICY]: "La política de límites de verificación no es válida.",
  [VerificacionLimitErrorCode.MISSING_KEY]: "La clave del límite de verificación es obligatoria.",
  [VerificacionLimitErrorCode.MISSING_RESERVATION]: "No se pudo reservar un intento de verificación.",
};

export class InvalidVerificacionLimitError extends Error {
  constructor(
    readonly code: VerificacionLimitErrorCode,
    cause?: DiagnosticCauseError,
  ) {
    super(LIMIT_ERROR_TEXTS[code], { cause });
    this.name = "InvalidVerificacionLimitError";
  }
}
