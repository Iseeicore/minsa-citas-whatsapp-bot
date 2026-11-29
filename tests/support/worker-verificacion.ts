import type { VerificacionMaintenanceSummary } from "@/lib/types/verificacion/verificacion-maintenance.types";
import { createVerificacionWorkerService } from "@/scripts/verificacion-worker.mjs";

export function createVerificacionMaintenanceSummary(
  changes: Partial<VerificacionMaintenanceSummary> = {},
): VerificacionMaintenanceSummary {
  return {
    vencidas: 0,
    purgadas: 0,
    eliminadas: 0,
    entradasEliminadas: 0,
    entradasVencidasSinAtender: 0,
    mensajesEnmascarados: 0,
    entradasProcesadas: 0,
    entradasFallidas: 0,
    erroresLimpieza: 0,
    historicoCompletado: false,
    retencionConfigurada: true,
    ...changes,
  };
}

export async function runVerificacionWorkerFixture(options: {
  env: Record<string, string | undefined>;
  send: typeof fetch;
  write: (record: unknown) => void;
  once?: boolean;
  backfill?: boolean;
  signal?: AbortSignal;
  wait?: () => Promise<void>;
}): Promise<boolean> {
  const worker = createVerificacionWorkerService({
    send: options.send,
    write: options.write,
    wait:
      options.wait ??
      (() => {
        throw new Error("No se esperaba una pausa en esta prueba");
      }),
  });
  return worker.runVerificacionWorker({ env: options.env, once: options.once, backfill: options.backfill, signal: options.signal });
}
