import { VERIFICACION_PURGE_BATCH_SIZE } from "@/lib/constants/limits/verificacion";
import { logger } from "@/lib/observability/logger";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import type { EntradaDurableLease, EntradaDurableStore } from "@/lib/types/whatsapp/entrada-durable.types";
import { createPrismaVerificacionMaintenanceStore } from "@/lib/verificacion/verificacion-maintenance-store";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createEntradaDurableService } from "@/lib/whatsapp/inbound/entrada-durable-service";
import { createPrismaEntradaDurableStore } from "@/lib/whatsapp/inbound/entrada-durable-store";
import type { WhatsAppValue } from "@/lib/whatsapp/webhook/payload";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createDisposablePostgresClient, createSolicitudesPostgresFixture } from "@/tests/support/smoke-postgres";
import { Prisma, type PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, expect, vi } from "vitest";

export function requireEntradaDurableLease(lease: EntradaDurableLease | undefined): EntradaDurableLease {
  expect(lease).toBeDefined();
  if (!lease) return expect.fail("La prueba requiere un permiso durable vigente.");
  return lease;
}

export function cleanVerificacionPostgresFixture(readLimit: number, retentionMs: number | undefined, client: PrismaClient) {
  const executor = createPersistenciaExecutorFixture();
  const hashEmisor = createVerificacionHashFixture(Buffer.alloc(32, 57));
  const solicitudesStore = createPrismaSolicitudVerificacionStore({ client, hashEmisor, executor });
  return createPrismaVerificacionMaintenanceStore({
    client,
    solicitudesStore,
    hashEmisor,
    executor,
    logger,
  }).cleanVerificacionSolicitudes({ limiteExpiracion: readLimit, limitePurga: VERIFICACION_PURGE_BATCH_SIZE, retencionMs: retentionMs });
}

function createEntradaServiceForFixture(
  store: EntradaDurableStore,
  custodia: VerificacionCryptoProvider,
  hashEmisor: VerificacionHashGenerator,
  processWhatsappValue: (whatsappValue: WhatsAppValue) => Promise<void>,
) {
  return createEntradaDurableService({
    store,
    custodia,
    createId: randomUUID,
    hashEmisor,
    processWhatsappValue,
    notifyFailure: vi.fn(async () => undefined),
    logger,
    createDeadlineSignal: (timeoutMs) => AbortSignal.timeout(timeoutMs),
  });
}

export function createOperacionPostgresFixture(name: string) {
  let client: PrismaClient;
  let solicitudes: ReturnType<typeof createSolicitudesPostgresFixture>;
  let entradaStore: ReturnType<typeof createPrismaEntradaDurableStore>;
  const deduplicationKeys: string[] = [];
  const hashEmisor = createVerificacionHashFixture(Buffer.alloc(32, 57));
  const custodia = createVerificacionCryptoFixture(Buffer.alloc(32, 57));
  beforeAll(() => {
    client = createDisposablePostgresClient();
    solicitudes = createSolicitudesPostgresFixture(client, name, Buffer.alloc(32, 57));
    entradaStore = createPrismaEntradaDurableStore({ client, executor: createPersistenciaExecutorFixture() });
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    if (deduplicationKeys.length)
      await client.$executeRaw`DELETE FROM chatbot.entrada_durable_whatsapp WHERE clave_deduplicacion IN (${Prisma.join(deduplicationKeys)})`;
    deduplicationKeys.length = 0;
  });
  afterAll(async () => {
    if (client) await solicitudes.clear();
    await client?.$disconnect();
  });
  const createEntradaService = (processWhatsappValue: (whatsappValue: WhatsAppValue) => Promise<void> = vi.fn(async () => undefined)) =>
    createEntradaServiceForFixture(entradaStore, custodia, hashEmisor, processWhatsappValue);
  const saveEntradaFixture = async () => {
    const clave = `${solicitudes.prefix}-${randomUUID()}`;
    const valor = {
      messages: [{ id: clave, from_user_id: `${solicitudes.prefix}-chat`, timestamp: "1", type: "text", text: { body: "12345678" } }],
    };
    const cola = createEntradaService();
    await cola.saveEntradaDurable(valor, clave);
    deduplicationKeys.push(hashEmisor(clave));
    return { clave, valor, cola };
  };
  return {
    get client() {
      return client;
    },
    get solicitudes() {
      return solicitudes;
    },
    get entradaStore() {
      return entradaStore;
    },
    deduplicationKeys,
    hashEmisor,
    custodia,
    createEntradaService,
    saveEntradaFixture,
  };
}
