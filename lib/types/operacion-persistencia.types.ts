import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";
export type PersistenciaOperation<T> = { operation: string; run(): Promise<T> };
export interface PersistenciaExecutor {
  executePersistenciaOperation<T>(operation: PersistenciaOperation<T>): Promise<T>;
}
export type PersistenciaExecutorDeps = {
  mapErrorCause(error: unknown): DiagnosticCauseError;
  reportFailure(diagnostic: { operation: string; diagnostico: ReturnType<DiagnosticCauseError["getDiagnostic"]> }): void;
};
