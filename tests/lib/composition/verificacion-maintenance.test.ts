import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";
import { beforeEach, describe, expect, it, vi } from "vitest";

const wiring = vi.hoisted(() => ({
  createStore: vi.fn(),
  createMaskStore: vi.fn(),
  clean: vi.fn(),
  mask: vi.fn(),
  drain: vi.fn(),
  findRetention: vi.fn(),
  requireCrypto: vi.fn(),
}));

vi.mock("@/lib/verificacion/verificacion-maintenance-store", () => ({ createPrismaVerificacionMaintenanceStore: wiring.createStore }));
vi.mock("@/lib/verificacion/enmascarado-mensajes-store", () => ({ createPrismaEnmascaradoMensajesStore: wiring.createMaskStore }));
vi.mock("@/lib/composition/entrada-durable", () => ({ drainEntradasDurables: wiring.drain }));
vi.mock("@/lib/config/verificacion-retention", () => ({ findVerificacionRetention: wiring.findRetention }));
vi.mock("@/lib/composition/verificacion-crypto", () => ({ requireVerificacionCryptoProvider: wiring.requireCrypto }));

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  wiring.createStore.mockReturnValue({ cleanVerificacionSolicitudes: wiring.clean });
  wiring.createMaskStore.mockReturnValue({ maskHistoricalMensajes: wiring.mask });
  wiring.requireCrypto.mockReturnValue(createVerificacionCryptoFixture());
  wiring.findRetention.mockReturnValue({ status: VerificacionRetentionStatus.ABSENT });
  wiring.clean.mockResolvedValue({
    vencidas: 0,
    purgadas: 0,
    eliminadas: 0,
    entradasEliminadas: 0,
    entradasVencidasSinAtender: 0,
    mensajesEnmascarados: 0,
    erroresLimpieza: 0,
    retencionConfigurada: false,
  });
  wiring.drain.mockResolvedValue({ entradasProcesadas: 0, entradasFallidas: 0 });
  wiring.mask.mockResolvedValue({ mensajesEnmascarados: 1, historicoCompletado: true });
});

describe("composición del mantenimiento de verificaciones", () => {
  it("reutiliza las dependencias ya compuestas entre ejecuciones", async () => {
    const composition = await import("@/lib/composition/verificacion-maintenance");
    await composition.runVerificacionMaintenance({ limite: 1 });
    await composition.runVerificacionMaintenance({ limite: 2 });
    expect(wiring.requireCrypto).toHaveBeenCalledOnce();
    expect(wiring.createStore).toHaveBeenCalledOnce();
    expect(wiring.createMaskStore).toHaveBeenCalledOnce();
    expect(wiring.clean).toHaveBeenCalledTimes(2);
    expect(wiring.findRetention).toHaveBeenCalledTimes(2);
  });

  it("conecta el histórico explícito y drena sin depender de las banderas de admisión", async () => {
    const composition = await import("@/lib/composition/verificacion-maintenance");
    const summary = await composition.runVerificacionMaintenance({ limite: 3, enmascararHistorico: true });
    expect(wiring.mask).toHaveBeenCalledExactlyOnceWith(3);
    expect(wiring.drain).toHaveBeenCalledExactlyOnceWith();
    expect(summary).toMatchObject({ mensajesEnmascarados: 1, historicoCompletado: true, retencionConfigurada: false });
  });
});
