import { PERSISTENCIA_ERROR_CODES, PRISMA_ERROR_TYPES } from "@/lib/constants/persistence-diagnostic";
import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import type { PersistenciaExecutor, PersistenciaExecutorDeps, PersistenciaOperation } from "@/lib/types/operacion-persistencia.types";

function isPrismaError(error: unknown): boolean {
  return PRISMA_ERROR_TYPES.some((errorType) => error instanceof errorType);
}

async function executePersistenciaOperation<T>(
  dependencies: PersistenciaExecutorDeps,
  { operation, run }: PersistenciaOperation<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!isPrismaError(error)) throw error;
    const safeCause = dependencies.mapErrorCause(error);
    dependencies.reportFailure({ operation, diagnostico: safeCause.getDiagnostic() });
    const errorCode = PERSISTENCIA_ERROR_CODES.get(safeCause.sourceCode ?? "") ?? PersistenciaErrorCode.UNAVAILABLE;
    throw new PersistenciaOperationError(errorCode, safeCause);
  }
}
export function createPersistenciaExecutor(dependencies: PersistenciaExecutorDeps): PersistenciaExecutor {
  return { executePersistenciaOperation: (operation) => executePersistenciaOperation(dependencies, operation) };
}
