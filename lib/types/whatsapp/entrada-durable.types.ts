import type { AppLogger } from "@/lib/observability/logger";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { VerificacionCustody } from "@/lib/types/verificacion/verificacion-crypto.types";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { WhatsAppValue } from "@/lib/whatsapp/webhook/payload";
import type { PrismaClient } from "@prisma/client";
import type { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";

export type EntradaDurableLease = {
  id: string;
  contenidoCifrado: string;
  tokenReclamo: string;
  versionReclamo: number;
  intentos: number;
  agotada: boolean;
  fechaRecepcion: Date;
};

export type EntradaDurableStore = {
  hasPendingEntradas(): Promise<boolean>;
  saveEntradaDurable(entrada: {
    id: string;
    claveDeduplicacion: string;
    claveOrden: string;
    contenidoCifrado: string;
    mensajeMetaId: string | null;
  }): Promise<void>;
  claimNextEntradaDurable(tokenReclamo: string): Promise<EntradaDurableLease | undefined>;
  renewEntradaLease(entrada: EntradaDurableLease): Promise<boolean>;
  assertEntradaLeaseActive(entrada: EntradaDurableLease): Promise<void>;
  completeEntradaDurable(entrada: EntradaDurableLease): Promise<boolean>;
  retryEntradaDurable(entrada: EntradaDurableLease): Promise<boolean>;
  failEntradaDurable(entrada: EntradaDurableLease): Promise<boolean>;
};

export type EntradaDurableServiceDependencies = {
  store: EntradaDurableStore;
  custodia: VerificacionCustody;
  createId(): string;
  hashEmisor: VerificacionHashGenerator;
  logger: AppLogger;
  createDeadlineSignal(timeoutMs: number): AbortSignal;
  processWhatsappValue(whatsappValue: WhatsAppValue): Promise<void>;
  notifyFailure(whatsappValue: WhatsAppValue, processingError: Error): Promise<void>;
};

export type EntradasDurablesDrainSummary = {
  [VerificacionMaintenanceCountKey.PROCESSED_ENTRADAS]: number;
  [VerificacionMaintenanceCountKey.FAILED_ENTRADAS]: number;
};

export type EntradaDurableService = {
  saveEntradaDurable(valor: WhatsAppValue, clave: string): Promise<void>;
  processNextEntradaDurable(): Promise<boolean>;
};

export type EntradasDurablesDrainServiceDependencies = {
  store: Pick<EntradaDurableStore, "hasPendingEntradas">;
  getEntradaDurableService(): EntradaDurableService;
  logger: AppLogger;
  nowMonotonicMs(): number;
  createDeadlineSignal(timeoutMs: number): AbortSignal;
  workDeadlineMs: number;
};

export type EntradasDurablesDrainService = { drainEntradasDurables(): Promise<EntradasDurablesDrainSummary> };

export type EntradaDurableProcessingResult = EntradasDurablesDrainSummary & { canContinue: boolean };

export type EntradaDurableEvent = { valor: WhatsAppValue; clave: string };

export type EntradaDurableStoreDependencies = { client: PrismaClient; executor: PersistenciaExecutor };
