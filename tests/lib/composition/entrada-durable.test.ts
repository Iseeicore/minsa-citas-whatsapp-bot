import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import type { EntradaDurableStore } from "@/lib/types/whatsapp/entrada-durable.types";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createEntradaDurableStoreFixture } from "@/tests/support/entrada-durable";
import { beforeEach, describe, expect, it, vi } from "vitest";

const wiring = vi.hoisted(() => ({
  createStore: vi.fn<() => EntradaDurableStore>(),
  requireCrypto: vi.fn<() => VerificacionCryptoProvider>(),
}));

vi.mock("@/lib/whatsapp/inbound/entrada-durable-store", () => ({ createPrismaEntradaDurableStore: wiring.createStore }));
vi.mock("@/lib/composition/verificacion-crypto", () => ({ requireVerificacionCryptoProvider: wiring.requireCrypto }));
vi.mock("@/lib/whatsapp/webhook/process", () => ({ processValue: vi.fn(async () => undefined) }));
vi.mock("@/lib/whatsapp/webhook/answer", () => ({ answerFailure: vi.fn(async () => undefined) }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  wiring.createStore.mockReturnValue(createEntradaDurableStoreFixture());
  wiring.requireCrypto.mockReturnValue(createVerificacionCryptoFixture(Buffer.alloc(32, 21)));
});

describe("composición de la entrada durable", () => {
  it("conecta la custodia y un reloj inyectable al procesador de ejecución", async () => {
    const store = createEntradaDurableStoreFixture();
    wiring.createStore.mockReturnValue(store);
    const composition = await import("@/lib/composition/entrada-durable");
    const { processValue } = await import("@/lib/whatsapp/webhook/process");
    const service = composition.getEntradaDurableService();
    const value = {
      messages: [{ id: "runtime-verificacion", from_user_id: "chat-runtime", type: "text", timestamp: "1", text: { body: "continuar" } }],
    };
    await service.saveEntradaDurable(value, "runtime-verificacion");
    const stored = store.saveEntradaDurable.mock.calls[0][0];
    store.claimNextEntradaDurable.mockImplementationOnce(async (tokenReclamo) => ({
      ...stored,
      tokenReclamo,
      versionReclamo: 1,
      intentos: 1,
      agotada: false,
      fechaRecepcion: new Date("2026-11-27T12:00:00Z"),
    }));

    expect(await service.processNextEntradaDurable()).toBe(true);
    expect(processValue).toHaveBeenCalledExactlyOnceWith(value, {
      now: expect.any(Function),
      custody: { captureSolicitudBeforeVinculo: expect.any(Function), purgeCustodiaAfterCheckpoint: expect.any(Function) },
    });
  });
  it("reutiliza el servicio y el proveedor ya compuesto entre llamadas", async () => {
    const composition = await import("@/lib/composition/entrada-durable");
    const firstService = composition.getEntradaDurableService();
    expect(composition.getEntradaDurableService()).toBe(firstService);
    expect(wiring.requireCrypto).toHaveBeenCalledOnce();
    expect(wiring.createStore).toHaveBeenCalledOnce();
  });

  it("falla cerrado al necesitar un proveedor que no tiene clave", async () => {
    wiring.requireCrypto.mockImplementation(() => {
      throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.MISSING_KEY);
    });
    const composition = await import("@/lib/composition/entrada-durable");
    expect(composition.getEntradaDurableService).toThrow(InvalidVerificacionCryptoError);
  });

  it("no exige clave ni construye el servicio si la cola ya está vacía", async () => {
    const store = createEntradaDurableStoreFixture();
    store.hasPendingEntradas.mockResolvedValue(false);
    wiring.createStore.mockReturnValue(store);
    wiring.requireCrypto.mockImplementation(() => {
      throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.MISSING_KEY);
    });
    const composition = await import("@/lib/composition/entrada-durable");
    expect(await composition.drainEntradasDurables()).toEqual({ entradasProcesadas: 0, entradasFallidas: 0 });
    expect(wiring.requireCrypto).not.toHaveBeenCalled();
    expect(store.claimNextEntradaDurable).not.toHaveBeenCalled();
  });
});
