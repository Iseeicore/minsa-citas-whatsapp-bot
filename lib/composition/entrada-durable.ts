import { requireVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { whatsappVerificationOptions } from "@/lib/composition/custodia-verificacion-whatsapp";
import { createVerificacionStoreDependencies } from "@/lib/composition/verificacion-dependencies";
import { WORKER_JOB_TIMEOUT_MS } from "@/lib/constants/limits/verificacion-worker";
import { randomUuid } from "@/lib/utils/random-uuid";
import { logger } from "@/lib/observability/logger";
import type { EntradaDurableService } from "@/lib/types/whatsapp/entrada-durable.types";
import { createEntradasDurablesDrainService } from "@/lib/whatsapp/inbound/entradas-durables-drain-service";
import { createEntradaDurableService } from "@/lib/whatsapp/inbound/entrada-durable-service";
import { createPrismaEntradaDurableStore } from "@/lib/whatsapp/inbound/entrada-durable-store";
import { answerFailure } from "@/lib/whatsapp/webhook/answer";
import { processValue } from "@/lib/whatsapp/webhook/process";

const entradaStore = createPrismaEntradaDurableStore(createVerificacionStoreDependencies());
let entradaService: EntradaDurableService | undefined;

export function getEntradaDurableService(): EntradaDurableService {
  if (entradaService) return entradaService;
  const cryptoProvider = requireVerificacionCryptoProvider();
  entradaService = createEntradaDurableService({
    store: entradaStore,
    custodia: cryptoProvider,
    createId: randomUuid,
    hashEmisor: (emisorId) => cryptoProvider.hashEmisor(emisorId),
    logger,
    createDeadlineSignal: (timeoutMs) => AbortSignal.timeout(timeoutMs),
    processWhatsappValue: (value) => processValue(value, whatsappVerificationOptions),
    notifyFailure: async (whatsappValue, processingError) => {
      for (const whatsappMessage of whatsappValue.messages ?? []) await answerFailure(whatsappMessage.from_user_id, processingError);
    },
  });
  return entradaService;
}

const drainService = createEntradasDurablesDrainService({
  store: entradaStore,
  getEntradaDurableService,
  logger,
  nowMonotonicMs: () => performance.now(),
  createDeadlineSignal: (timeoutMs) => AbortSignal.timeout(timeoutMs),
  workDeadlineMs: WORKER_JOB_TIMEOUT_MS,
});

export const drainEntradasDurables = () => drainService.drainEntradasDurables();
