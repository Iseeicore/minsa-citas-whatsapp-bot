import type { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import type { VerificacionRetentionResult } from "@/lib/types/verificacion/verificacion-retention.types";
import type { AppLogger } from "@/lib/observability/logger";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { SolicitudVerificacionStore } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type { EntradasDurablesDrainSummary } from "@/lib/types/whatsapp/entrada-durable.types";
import type { PrismaClient } from "@prisma/client";

export type VerificacionCleanupSummary = {
  [VerificacionMaintenanceCountKey.EXPIRED_SOLICITUDES]: number;
  [VerificacionMaintenanceCountKey.PURGED_CUSTODIAS]: number;
  [VerificacionMaintenanceCountKey.DELETED_SOLICITUDES]: number;
  [VerificacionMaintenanceCountKey.DELETED_ENTRADAS]: number;
  [VerificacionMaintenanceCountKey.UNHANDLED_EXPIRED_ENTRADAS]: number;
  [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: number;
  [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: number;
  retencionConfigurada: boolean;
};

export type VerificacionMaskProgress = {
  corteEn: Date;
  ultimaFecha: Date | null;
  ultimoId: string | null;
  completadoEn: Date | null;
};

export type VerificacionMaskSummary = {
  [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: number;
  historicoCompletado: boolean;
};

export type HistoricalVerificacionMensaje = { id: string; contenido: string | null; fechaCreacion: Date };

type VerificacionCleanupCountKey = Exclude<
  VerificacionMaintenanceCountKey,
  VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS | VerificacionMaintenanceCountKey.FAILED_ENTRADAS
>;
export type VerificacionCleanupCounts = Partial<Pick<VerificacionCleanupSummary, VerificacionCleanupCountKey>>;
export type VerificacionCleanupOptions = { limiteExpiracion: number; limitePurga: number; retencionMs: number | undefined };
export type VerificacionMaintenanceStoreDependencies = {
  client: PrismaClient;
  solicitudesStore: SolicitudVerificacionStore;
  hashEmisor: VerificacionHashGenerator;
  executor: PersistenciaExecutor;
  logger: AppLogger;
};
export type VerificacionMaintenanceRequest = { limite: number; enmascararHistorico?: boolean };
export type VerificacionMaintenanceSummary = VerificacionCleanupSummary & EntradasDurablesDrainSummary & VerificacionMaskSummary;
export type VerificacionMaintenanceServiceDependencies = {
  findRetention(): VerificacionRetentionResult;
  cleanVerificacionSolicitudes(cleanupOptions: VerificacionCleanupOptions): Promise<VerificacionCleanupSummary>;
  maskHistoricalMensajes(readLimit: number): Promise<VerificacionMaskSummary>;
  drainEntradasDurables(): Promise<EntradasDurablesDrainSummary>;
  logger: AppLogger;
};

export type VerificacionMaintenanceStore = {
  cleanVerificacionSolicitudes(cleanupOptions: VerificacionCleanupOptions): Promise<VerificacionCleanupSummary>;
};
export type VerificacionMaintenanceService = {
  runVerificacionMaintenance(maintenanceRequest: VerificacionMaintenanceRequest): Promise<VerificacionMaintenanceSummary>;
};
export type EnmascaradoMensajesStore = { maskHistoricalMensajes(readLimit: number): Promise<VerificacionMaskSummary> };
export type EnmascaradoMensajesStoreDependencies = { client: PrismaClient; executor: PersistenciaExecutor; processId: string };
