import type { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";

export class PersistenciaOperationError extends Error {
  declare readonly cause: DiagnosticCauseError;

  constructor(
    readonly code: PersistenciaErrorCode,
    cause: DiagnosticCauseError,
  ) {
    super("No se pudo completar la operación de persistencia.", { cause });
    this.name = "PersistenciaOperationError";
  }
}
