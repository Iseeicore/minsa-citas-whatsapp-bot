import { requireVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { drainEntradasDurables } from "@/lib/composition/entrada-durable";
import { createVerificacionStoreDependencies } from "@/lib/composition/verificacion-dependencies";
import { findVerificacionRetention } from "@/lib/config/verificacion-retention";
import { VERIFICACION_HISTORICAL_MASK_PROCESS_ID } from "@/lib/constants/verificacion/privacidad";
import { logger } from "@/lib/observability/logger";
import type {
  VerificacionMaintenanceService,
  VerificacionMaintenanceRequest,
} from "@/lib/types/verificacion/verificacion-maintenance.types";
import { createPrismaEnmascaradoMensajesStore } from "@/lib/verificacion/enmascarado-mensajes-store";
import { createVerificacionMaintenanceService } from "@/lib/verificacion/verificacion-maintenance-service";
import { createPrismaVerificacionMaintenanceStore } from "@/lib/verificacion/verificacion-maintenance-store";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";

let maintenanceService: VerificacionMaintenanceService | undefined;

export function runVerificacionMaintenance(maintenanceRequest: VerificacionMaintenanceRequest) {
  if (!maintenanceService) {
    const cryptoProvider = requireVerificacionCryptoProvider();
    const storeDependencies = createVerificacionStoreDependencies(cryptoProvider);
    const solicitudesStore = createPrismaSolicitudVerificacionStore(storeDependencies);
    const maintenanceStore = createPrismaVerificacionMaintenanceStore({
      ...storeDependencies,
      solicitudesStore,
      logger,
    });
    const maskStore = createPrismaEnmascaradoMensajesStore({
      ...storeDependencies,
      processId: VERIFICACION_HISTORICAL_MASK_PROCESS_ID,
    });
    maintenanceService = createVerificacionMaintenanceService({
      findRetention: findVerificacionRetention,
      cleanVerificacionSolicitudes: (cleanupOptions) => maintenanceStore.cleanVerificacionSolicitudes(cleanupOptions),
      maskHistoricalMensajes: (readLimit) => maskStore.maskHistoricalMensajes(readLimit),
      drainEntradasDurables,
      logger,
    });
  }
  return maintenanceService.runVerificacionMaintenance(maintenanceRequest);
}
