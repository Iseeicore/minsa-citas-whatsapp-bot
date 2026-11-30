import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { createPrismaVinculoVerificacionStore } from "@/lib/verificacion/vinculo-verificacion-store";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture, createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it, vi } from "vitest";

const vinculoInput = {
  solicitudId: "00000000-0000-4000-8000-000000000001",
  waId: "chat-ficticio",
  proposito: PropositoVerificacion.CITA,
  operacionId: "00000000-0000-4000-8000-000000000002",
  generacion: 1,
  hashNonceVinculo: "a".repeat(64),
};
const linkedSolicitud = {
  ...createSolicitudVerificacionFixture({
    id: vinculoInput.solicitudId,
    waId: vinculoInput.waId,
    operacionId: vinculoInput.operacionId,
    generacion: vinculoInput.generacion,
    estado: EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
    versionFila: 3,
  }),
  nonceCoincide: true,
  esUltimaGeneracion: true,
  vencida: false,
};

function createVinculoStoreFixture(queryRows: object[][]) {
  const query = vi.fn();
  for (const queryResult of queryRows) query.mockResolvedValueOnce(queryResult);
  const { client: cliente } = createPrismaClientFixture({ query: query });
  return {
    query,
    store: createPrismaVinculoVerificacionStore({
      client: cliente,
      hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 14)),
      executor: createPersistenciaExecutorFixture(),
    }),
  };
}

describe("persistencia de la vinculación del chat", () => {
  it("completa el vínculo con la fila bloqueada y devuelve la custodia", async () => {
    const completedSolicitud = { ...linkedSolicitud, estado: EstadoSolicitudVerificacion.COMPLETADA };
    const { store } = createVinculoStoreFixture([[linkedSolicitud], [completedSolicitud]]);
    expect(await store.confirmVinculo(vinculoInput)).toEqual({ tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: completedSolicitud });
  });

  it("recupera una completada del mismo vínculo sin volver a modificarla", async () => {
    const completedSolicitud = { ...linkedSolicitud, estado: EstadoSolicitudVerificacion.COMPLETADA };
    const { store, query } = createVinculoStoreFixture([[completedSolicitud]]);
    expect(await store.confirmVinculo(vinculoInput)).toEqual({ tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: completedSolicitud });
    expect(query).toHaveBeenCalledOnce();
  });

  it.each([
    [{ operacionId: "otra" }, VerificacionSolicitudOutcome.CONFLICT],
    [{ generacion: 2 }, VerificacionSolicitudOutcome.CONFLICT],
    [{ nonceCoincide: false }, VerificacionSolicitudOutcome.CONFLICT],
    [{ esUltimaGeneracion: false }, VerificacionSolicitudOutcome.CONFLICT],
    [{ vencida: true }, VerificacionSolicitudOutcome.EXPIRED],
    [{ custodiaPurgadaEn: new Date("2026-11-26T20:00:00Z") }, VerificacionSolicitudOutcome.NOT_ALLOWED],
    [{ estado: EstadoSolicitudVerificacion.CANCELADA }, VerificacionSolicitudOutcome.NOT_ALLOWED],
  ] as const)("rechaza una vinculación incoherente sin devolver datos: %j → %s", async (changes, outcome) => {
    const { store } = createVinculoStoreFixture([[{ ...linkedSolicitud, ...changes }]]);
    expect(await store.confirmVinculo(vinculoInput)).toEqual({ tipo: outcome });
  });
});
