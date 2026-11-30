import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";

const ENTRADA_ERROR_TEXTS: Readonly<Record<EntradaDurableErrorCode, string>> = {
  [EntradaDurableErrorCode.CLAIM_FAILED]: "No se pudo reservar la entrada durable.",
  [EntradaDurableErrorCode.LEASE_EXPIRED]: "La reserva de la entrada durable ya no está vigente.",
  [EntradaDurableErrorCode.PROCESSING_FAILED]: "No se pudo procesar la entrada durable.",
  [EntradaDurableErrorCode.INVALID_VALUE]: "El contenido de la entrada durable no es válido.",
};

export class InvalidEntradaDurableError extends Error {
  constructor(
    readonly code: EntradaDurableErrorCode,
    cause?: DiagnosticCauseError,
  ) {
    super(ENTRADA_ERROR_TEXTS[code], { cause });
    this.name = "InvalidEntradaDurableError";
  }
}
