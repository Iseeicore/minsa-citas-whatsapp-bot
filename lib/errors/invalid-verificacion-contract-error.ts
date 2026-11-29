import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";

const CONTRACT_ERROR_TEXTS: Readonly<Record<VerificacionContractErrorCode, string>> = {
  [VerificacionContractErrorCode.JSON_BODY]: "El cuerpo JSON no es válido.",
  [VerificacionContractErrorCode.PORTAL_RESPONSE]: "La respuesta del portal de verificación no cumple su contrato.",
  [VerificacionContractErrorCode.WORKER_RESPONSE]: "El resultado interno de mantenimiento no cumple el contrato.",
  [VerificacionContractErrorCode.MAINTENANCE_BATCH]: "El tamaño del lote de mantenimiento no es válido.",
};

export class InvalidVerificacionContractError extends Error {
  constructor(
    readonly code: VerificacionContractErrorCode,
    cause?: DiagnosticCauseError,
  ) {
    super(CONTRACT_ERROR_TEXTS[code], { cause });
    this.name = "InvalidVerificacionContractError";
  }
}
