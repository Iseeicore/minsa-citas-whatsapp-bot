import { ENTRADA_DURABLE_PROCESSING_MS } from "@/lib/constants/limits/entrada-durable";
import { WORKER_TIMEOUT_ERROR_NAME } from "@/lib/constants/verificacion/worker";
import { mapErrorCause } from "@/lib/db/error-cause";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import { getHttpSignal, getRemainingHttpTimeMs, withHttpSignal } from "@/lib/http/request-context";
import type {
  EntradaDurableProcessingResult,
  EntradaDurableService,
  EntradasDurablesDrainService,
  EntradasDurablesDrainServiceDependencies,
  EntradasDurablesDrainSummary,
} from "@/lib/types/whatsapp/entrada-durable.types";
async function drainEntradasDurables(dependencies: EntradasDurablesDrainServiceDependencies): Promise<EntradasDurablesDrainSummary> {
  const initialSummary = createEmptyDrainSummary();
  if (isDrainDeadlineExpired()) return initialSummary;
  getHttpSignal()?.throwIfAborted();
  const deadlineMonotonicMs = dependencies.nowMonotonicMs() + dependencies.workDeadlineMs;
  if (!(await dependencies.store.hasPendingEntradas())) return initialSummary;
  const entradaService = dependencies.getEntradaDurableService();
  const deadlineSignal = dependencies.createDeadlineSignal(dependencies.workDeadlineMs);
  return withHttpSignal(deadlineSignal, () => drainPendingEntradas(dependencies, entradaService, deadlineMonotonicMs), deadlineMonotonicMs);
}

function createEmptyDrainSummary(): EntradasDurablesDrainSummary {
  return { [VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS]: 0, [VerificacionMaintenanceCountKey.FAILED_ENTRADAS]: 0 };
}

async function drainPendingEntradas(
  dependencies: EntradasDurablesDrainServiceDependencies,
  entradaService: EntradaDurableService,
  deadlineMonotonicMs: number,
): Promise<EntradasDurablesDrainSummary> {
  const accumulatedSummary = createEmptyDrainSummary();
  while (!isDrainDeadlineExpired()) {
    const currentMonotonicMs = dependencies.nowMonotonicMs();
    const ownRemainingMs = deadlineMonotonicMs - currentMonotonicMs;
    const parentRemainingMs = getRemainingHttpTimeMs(currentMonotonicMs);
    const effectiveRemainingMs = parentRemainingMs === undefined ? ownRemainingMs : Math.min(ownRemainingMs, parentRemainingMs);
    if (effectiveRemainingMs < ENTRADA_DURABLE_PROCESSING_MS) break;
    const currentProcessing = await processEntradaAndCount(dependencies, entradaService);
    accumulatedSummary[VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS] +=
      currentProcessing[VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS];
    accumulatedSummary[VerificacionMaintenanceCountKey.FAILED_ENTRADAS] +=
      currentProcessing[VerificacionMaintenanceCountKey.FAILED_ENTRADAS];
    if (!currentProcessing.canContinue) break;
  }
  return accumulatedSummary;
}

function isDrainDeadlineExpired(): boolean {
  const activeSignal = getHttpSignal();
  return (
    activeSignal?.aborted === true && activeSignal.reason instanceof DOMException && activeSignal.reason.name === WORKER_TIMEOUT_ERROR_NAME
  );
}

async function processEntradaAndCount(
  dependencies: EntradasDurablesDrainServiceDependencies,
  entradaService: EntradaDurableService,
): Promise<EntradaDurableProcessingResult> {
  getHttpSignal()?.throwIfAborted();
  try {
    const isProcessed = await entradaService.processNextEntradaDurable();
    return {
      canContinue: isProcessed,
      [VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS]: isProcessed ? 1 : 0,
      [VerificacionMaintenanceCountKey.FAILED_ENTRADAS]: 0,
    };
  } catch (processingError) {
    if (isDrainDeadlineExpired())
      return {
        canContinue: false,
        ...createEmptyDrainSummary(),
      };
    getHttpSignal()?.throwIfAborted();
    dependencies.logger.error("entrada_durable.drain_failed", {
      diagnostico: mapErrorCause(processingError).getDiagnostic(),
    });
    return {
      canContinue: !(
        processingError instanceof InvalidEntradaDurableError && processingError.code === EntradaDurableErrorCode.CLAIM_FAILED
      ),
      ...createEmptyDrainSummary(),
      [VerificacionMaintenanceCountKey.FAILED_ENTRADAS]: 1,
    };
  }
}

export function createEntradasDurablesDrainService(dependencies: EntradasDurablesDrainServiceDependencies): EntradasDurablesDrainService {
  return {
    drainEntradasDurables: () => drainEntradasDurables(dependencies),
  };
}
