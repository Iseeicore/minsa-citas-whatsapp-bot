import { VerificacionWorkerErrorCode } from "@/lib/enums/verificacion/worker-error-code";

export class WorkerVerificacionError extends Error {
  constructor(
    readonly code: VerificacionWorkerErrorCode,
    readonly retryAt?: Date,
  ) {
    super("La operación interna de verificación no está disponible.");
    this.name = "WorkerVerificacionError";
  }
}
