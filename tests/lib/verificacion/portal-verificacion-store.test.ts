import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { createPrismaPortalVerificacionStore } from "@/lib/verificacion/portal-verificacion-store";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture, createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it, vi } from "vitest";

function createPortalStoreFixture(queryRows: object[][]) {
  const query = vi.fn();
  for (const queryResult of queryRows) query.mockResolvedValueOnce(queryResult);
  const { client: cliente } = createPrismaClientFixture({ query: query });
  return createPrismaPortalVerificacionStore({ client: cliente, executor: createPersistenciaExecutorFixture() });
}

describe("persistencia de la sesión del portal", () => {
  it("localiza el intento por huella sin recibir el secreto del enlace", async () => {
    const solicitudRow = createSolicitudVerificacionFixture();
    const store = createPortalStoreFixture([[solicitudRow]]);
    expect(await store.findSolicitudByInicioHash("b".repeat(64))).toEqual(solicitudRow);
  });

  it("canjea un enlace mediante una única mutación de sesión", async () => {
    const solicitudRow = createSolicitudVerificacionFixture();
    const store = createPortalStoreFixture([[solicitudRow]]);
    expect(await store.exchangeInicioTokenForSesionWeb({ hashTokenInicio: "b".repeat(64), hashSesionWeb: "c".repeat(64) })).toEqual({
      tipo: VerificacionSolicitudOutcome.APPLIED,
      solicitud: solicitudRow,
    });
  });

  it.each([
    [{ estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, estaVencida: true }, VerificacionSolicitudOutcome.EXPIRED],
    [{ estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, estaVencida: false }, VerificacionSolicitudOutcome.CONFLICT],
    [{ estado: EstadoSolicitudVerificacion.CANCELADA, estaVencida: false }, VerificacionSolicitudOutcome.NOT_ALLOWED],
  ] as const)("clasifica un canje rechazado sin adjuntar custodia: %j → %s", async (solicitudRow, outcome) => {
    const store = createPortalStoreFixture([[], [solicitudRow]]);
    expect(await store.exchangeInicioTokenForSesionWeb({ hashTokenInicio: "b".repeat(64), hashSesionWeb: "c".repeat(64) })).toEqual({
      tipo: outcome,
    });
  });
});
