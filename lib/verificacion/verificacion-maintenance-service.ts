import { VERIFICACION_MAX_MAINTENANCE_BATCH_SIZE, VERIFICACION_PURGE_BATCH_SIZE } from "@/lib/constants/limits/verificacion";
import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";
import { InvalidVerificacionContractError } from "@/lib/errors/invalid-verificacion-contract-error";
import type {
  VerificacionMaintenanceService,
  VerificacionMaintenanceServiceDependencies,
  VerificacionMaintenanceRequest,
  VerificacionMaintenanceSummary,
} from "@/lib/types/verificacion/verificacion-maintenance.types";

async function runVerificacionMaintenance(
  dependencies: VerificacionMaintenanceServiceDependencies,
  maintenanceRequest: VerificacionMaintenanceRequest,
): Promise<VerificacionMaintenanceSummary> {
  if (
    !Number.isSafeInteger(maintenanceRequest.limite) ||
    maintenanceRequest.limite <= 0 ||
    maintenanceRequest.limite > VERIFICACION_MAX_MAINTENANCE_BATCH_SIZE
  )
    throw new InvalidVerificacionContractError(VerificacionContractErrorCode.MAINTENANCE_BATCH);
  const retention = dependencies.findRetention();
  if (retention.status === VerificacionRetentionStatus.INVALID)
    dependencies.logger.error("verificacion.retencion_failed", { code: retention.code });
  const cleanupSummary = await dependencies.cleanVerificacionSolicitudes({
    limiteExpiracion: maintenanceRequest.limite,
    limitePurga: VERIFICACION_PURGE_BATCH_SIZE,
    retencionMs: retention.status === VerificacionRetentionStatus.VALID ? retention.milliseconds : undefined,
  });
  const historicalSummary = maintenanceRequest.enmascararHistorico
    ? await dependencies.maskHistoricalMensajes(maintenanceRequest.limite)
    : { [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: 0, historicoCompletado: false };
  const drainSummary = await dependencies.drainEntradasDurables();
  const maintenanceSummary = { ...cleanupSummary, ...historicalSummary, ...drainSummary };
  if (maintenanceSummary[VerificacionMaintenanceCountKey.UNHANDLED_EXPIRED_ENTRADAS] > 0)
    dependencies.logger.error("verificacion.mantenimiento", maintenanceSummary);
  else dependencies.logger.info("verificacion.mantenimiento", maintenanceSummary);
  return maintenanceSummary;
}

export function createVerificacionMaintenanceService(
  dependencies: VerificacionMaintenanceServiceDependencies,
): VerificacionMaintenanceService {
  return {
    runVerificacionMaintenance: (maintenanceRequest) => runVerificacionMaintenance(dependencies, maintenanceRequest),
  };
}
