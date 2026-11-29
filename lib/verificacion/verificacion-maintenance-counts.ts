import { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import type { VerificacionCleanupCounts, VerificacionCleanupSummary } from "@/lib/types/verificacion/verificacion-maintenance.types";
import { z } from "zod";

const countSchema = z.number().int().nonnegative();
export const maintenanceSummarySchema = z
  .object({
    [VerificacionMaintenanceCountKey.EXPIRED_SOLICITUDES]: countSchema,
    [VerificacionMaintenanceCountKey.PURGED_CUSTODIAS]: countSchema,
    [VerificacionMaintenanceCountKey.DELETED_SOLICITUDES]: countSchema,
    [VerificacionMaintenanceCountKey.DELETED_ENTRADAS]: countSchema,
    [VerificacionMaintenanceCountKey.UNHANDLED_EXPIRED_ENTRADAS]: countSchema,
    [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: countSchema,
    [VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS]: countSchema,
    [VerificacionMaintenanceCountKey.FAILED_ENTRADAS]: countSchema,
    [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: countSchema,
    historicoCompletado: z.boolean(),
    retencionConfigurada: z.boolean(),
  })
  .strict();

export function mergeVerificacionMaintenanceCounts(
  currentSummary: VerificacionCleanupSummary,
  additionalCounts: VerificacionCleanupCounts,
): VerificacionCleanupSummary {
  const mergedSummary = { ...currentSummary };
  for (const countKey of Object.values(VerificacionMaintenanceCountKey)) {
    if (countKey === VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS || countKey === VerificacionMaintenanceCountKey.FAILED_ENTRADAS)
      continue;
    mergedSummary[countKey] += additionalCounts[countKey] ?? 0;
  }
  return mergedSummary;
}
