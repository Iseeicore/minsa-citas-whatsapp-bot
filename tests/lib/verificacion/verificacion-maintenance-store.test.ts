import { VERIFICACION_PURGE_BATCH_SIZE } from "@/lib/constants/limits/verificacion";
import { createPrismaVerificacionMaintenanceStore } from "@/lib/verificacion/verificacion-maintenance-store";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it, vi } from "vitest";

function createCleanupFixture() {
  const databaseTime = new Date("2099-01-01T00:00:00Z");
  const query = vi.fn().mockResolvedValue([{ actual: databaseTime }]);
  const execute = vi.fn().mockResolvedValue(0);
  const findMany = vi.fn().mockResolvedValue([]);
  const count = vi.fn().mockResolvedValue(0);
  const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
  const simulated = createPrismaClientFixture({ query: query, execute: execute });
  const cliente = new Proxy(simulated.client, {
    get(target, property) {
      if (property === "solicitudVerificacion") return { ...target.solicitudVerificacion, findMany };
      if (property === "entradaDurableWhatsapp") return { count };
      if (property === "limiteVerificacion") return { deleteMany };
      return Reflect.get(target, property);
    },
  });
  const executor = createPersistenciaExecutorFixture();
  const hashEmisor = createVerificacionHashFixture(Buffer.alloc(32, 13));
  const solicitudesStore = createPrismaSolicitudVerificacionStore({ client: cliente, hashEmisor, executor });
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const store = createPrismaVerificacionMaintenanceStore({ client: cliente, solicitudesStore, hashEmisor, executor, logger });
  return { store, query, execute, findMany, count, deleteMany, databaseTime, logger };
}

describe("aislamiento de fallos en el mantenimiento persistido", () => {
  it("cuenta un fallo al seleccionar retención y continúa atendiendo la cola y los límites", async () => {
    const fixture = createCleanupFixture();
    fixture.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockRejectedValueOnce(new TypeError("SELECT documento=12345678"));
    fixture.count.mockResolvedValue(2);
    const summary = await fixture.store.cleanVerificacionSolicitudes({
      limiteExpiracion: 2,
      limitePurga: VERIFICACION_PURGE_BATCH_SIZE,
      retencionMs: 86_400_000,
    });
    expect(summary).toMatchObject({ erroresLimpieza: 1, entradasVencidasSinAtender: 2, retencionConfigurada: true });
    expect(fixture.execute).toHaveBeenCalledOnce();
    expect(fixture.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { venceEn: { lt: fixture.databaseTime } } });
    expect(fixture.logger.error).toHaveBeenCalledOnce();
    expect(JSON.stringify(fixture.logger.error.mock.calls)).not.toMatch(/SELECT|12345678/);
  });

  it("pagina las lecturas simples y cuenta pendientes con ORM usando un único reloj de PostgreSQL", async () => {
    const fixture = createCleanupFixture();
    const retentionMs = 86_400_000;
    await fixture.store.cleanVerificacionSolicitudes({
      limiteExpiracion: 2,
      limitePurga: VERIFICACION_PURGE_BATCH_SIZE,
      retencionMs: retentionMs,
    });
    expect(fixture.findMany).toHaveBeenCalledTimes(3);
    expect(fixture.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ venceEn: { lte: fixture.databaseTime } }),
        orderBy: { venceEn: "asc" },
        take: 2,
      }),
    );
    expect(fixture.findMany).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        where: expect.objectContaining({ venceEn: { lt: new Date(fixture.databaseTime.getTime() - retentionMs) } }),
        take: 2,
      }),
    );
    expect(fixture.count).toHaveBeenCalledOnce();
    expect(fixture.query).toHaveBeenCalledOnce();
  });

  it("cuenta un fallo al eliminar límites sin perder los conteos de la limpieza", async () => {
    const fixture = createCleanupFixture();
    fixture.deleteMany.mockRejectedValueOnce(new TypeError("DELETE secreto=12345678"));
    const summary = await fixture.store.cleanVerificacionSolicitudes({
      limiteExpiracion: 2,
      limitePurga: VERIFICACION_PURGE_BATCH_SIZE,
      retencionMs: undefined,
    });
    expect(summary).toMatchObject({ erroresLimpieza: 1, vencidas: 0, purgadas: 0, retencionConfigurada: false });
    expect(fixture.logger.error).toHaveBeenCalledOnce();
    expect(JSON.stringify(fixture.logger.error.mock.calls)).not.toMatch(/DELETE|12345678/);
  });
});
