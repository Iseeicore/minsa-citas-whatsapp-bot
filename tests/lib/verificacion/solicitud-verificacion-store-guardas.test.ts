import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacionChanges, SolicitudVerificacionTransition } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createSolicitudStoreFixture } from "@/tests/support/solicitud-verificacion-store";
import { describe, expect, it } from "vitest";
const comandoBase: SolicitudVerificacionTransition = {
  id: "00000000-0000-4000-8000-000000000001",
  waId: "chat-unitario-verificacion",
  proposito: PropositoVerificacion.CITA,
  operacionId: "00000000-0000-4000-8000-000000000002",
  generacion: 1,
  versionFila: 1,
  estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
  evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
};
describe("guardas de persistencia de la verificación", () => {
  it("rechaza una transición inválida antes de abrir una transacción", async () => {
    const { store, transaction, query } = createSolicitudStoreFixture();
    expect(
      await store.applySolicitudTransition({
        ...comandoBase,
        estado: EstadoSolicitudVerificacion.COMPLETADA,
        evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
      }),
    ).toEqual({
      tipo: VerificacionSolicitudOutcome.NOT_ALLOWED,
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
  it("el repositorio genérico no completa una solicitud aunque el comando no cambie la custodia", async () => {
    const { store, transaction } = createSolicitudStoreFixture();
    expect(
      await store.applySolicitudTransition({
        ...comandoBase,
        estado: EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
        evento: "VINCULO_CONFIRMADO" as SolicitudVerificacionEvent,
      }),
    ).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_ALLOWED });
    expect(transaction).not.toHaveBeenCalled();
  });
  it.each<[string, SolicitudVerificacionChanges]>([
    ["credencial", { bearerCifrado: "credencial-que-no-debe-sustituirse" }],
    ["confirmación", { hashNonceVinculo: "0".repeat(64) }],
    ["vigencia de credencial", { credencialVenceEn: new Date("2026-11-26T18:00:00Z") }],
    ["vigencia de confirmación", { venceVinculoEn: new Date("2026-11-26T18:00:00Z") }],
  ])("impide reescribir %s durante la vinculación sin acceder a la base", async (_campo, cambios) => {
    const { store, transaction, query } = createSolicitudStoreFixture();
    expect(
      await store.applySolicitudTransition({
        ...comandoBase,
        estado: EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
        evento: "VINCULO_CONFIRMADO" as SolicitudVerificacionEvent,
        cambios,
      }),
    ).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_ALLOWED });
    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
  it.each<[string, Partial<SolicitudVerificacionTransition>]>([
    ["documento", { cambios: { documentoCifrado: "12345678" } }],
    [
      "bearer",
      {
        estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
        evento: SolicitudVerificacionEvent.CODIGO_VERIFIED,
        cambios: { bearerCifrado: "credencial-minsa-ficticia-en-claro" },
      },
    ],
  ])("rechaza %s en claro antes de que pueda llegar a la base", async (_campo, entrada) => {
    const { store, transaction, query } = createSolicitudStoreFixture();
    await expect(store.applySolicitudTransition({ ...comandoBase, ...entrada })).rejects.toMatchObject({
      code: VerificacionCryptoErrorCode.ENVELOPE_FORMAT,
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
  it("devuelve ausencia cuando no existe la solicitud consultada", async () => {
    const { store, transaction, query } = createSolicitudStoreFixture();
    query.mockResolvedValueOnce([]);
    expect(await store.findSolicitudById(comandoBase.id)).toBeUndefined();
    expect(transaction).not.toHaveBeenCalled();
  });
});
