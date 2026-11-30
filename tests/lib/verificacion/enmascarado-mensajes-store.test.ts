import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import type { VerificacionMaskProgress } from "@/lib/types/verificacion/verificacion-maintenance.types";
import { createPrismaEnmascaradoMensajesStore } from "@/lib/verificacion/enmascarado-mensajes-store";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import type { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

function createMaskFixture(progress: Partial<VerificacionMaskProgress> = {}) {
  const currentProgress: VerificacionMaskProgress = {
    corteEn: new Date("2026-11-26T20:00:00Z"),
    ultimaFecha: null,
    ultimoId: null,
    completadoEn: null,
    ...progress,
  };
  const query = vi.fn().mockResolvedValueOnce([currentProgress]).mockResolvedValueOnce([]);
  const execute = vi.fn().mockResolvedValue(0);
  const findMany = vi.fn().mockResolvedValue([]);
  const simulated = createPrismaClientFixture({ query: query, execute: execute });
  const transaction = new Proxy(simulated.transactionClient, {
    get(target, property) {
      if (property === "mensaje") return { findMany };
      return Reflect.get(target, property);
    },
  });
  const client = new Proxy(simulated.client, {
    get(target, property) {
      if (property === "$transaction") return (run: (transaction: Prisma.TransactionClient) => Promise<unknown>) => run(transaction);
      return Reflect.get(target, property);
    },
  });
  const store = createPrismaEnmascaradoMensajesStore({
    client,
    executor: createPersistenciaExecutorFixture(),
    processId: "historico-ficticio",
  });
  return { store, findMany, query, execute, currentProgress };
}

describe("lectura ORM del enmascarado histórico", () => {
  it("pagina mensajes procesados con corte estable y orden compuesto sin consultar contenido por SQL crudo", async () => {
    const fixture = createMaskFixture();
    expect(await fixture.store.maskHistoricalMensajes(2)).toEqual({ mensajesEnmascarados: 0, historicoCompletado: true });
    expect(fixture.findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        direccionMensajeId: DireccionMensajeId.ENTRANTE,
        procesadoEn: { not: null },
        fechaCreacion: { lte: fixture.currentProgress.corteEn },
      },
      orderBy: [{ fechaCreacion: "asc" }, { id: "asc" }],
      take: 2,
      select: { id: true, contenido: true, fechaCreacion: true },
    });
    expect(fixture.query).toHaveBeenCalledOnce();
  });

  it("continúa estrictamente después del cursor persistido de fecha e identificador", async () => {
    const ultimaFecha = new Date("2026-11-26T19:00:00Z");
    const ultimoId = "00000000-0000-4000-8000-000000000001";
    const fixture = createMaskFixture({ ultimaFecha, ultimoId });
    await fixture.store.maskHistoricalMensajes(2);
    expect(fixture.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [{ fechaCreacion: { gt: ultimaFecha } }, { fechaCreacion: ultimaFecha, id: { gt: ultimoId } }],
        }),
      }),
    );
  });
});
