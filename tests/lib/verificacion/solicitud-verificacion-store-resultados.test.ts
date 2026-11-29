import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacionTransition } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createSolicitudStoreFixture } from "@/tests/support/solicitud-verificacion-store";
import { describe, expect, it } from "vitest";
const entrada: SolicitudVerificacionTransition = {
  id: "00000000-0000-4000-8000-000000000001",
  waId: "chat-prueba-resultados",
  proposito: PropositoVerificacion.CITA,
  operacionId: "00000000-0000-4000-8000-000000000002",
  generacion: 1,
  versionFila: 1,
  estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
  evento: SolicitudVerificacionEvent.DOCUMENTO_REJECTED,
  cambios: { intentosDocumento: 1 },
};
const situacion = {
  operacionId: entrada.operacionId,
  generacion: entrada.generacion,
  versionFila: entrada.versionFila,
  estado: entrada.estado,
  custodiaPurgadaEn: null,
  vencida: false,
  coincide: true,
};
describe("resultados de la actualización de una solicitud", () => {
  it("distingue la ausencia sin devolver información de otro propietario", async () => {
    const { store, query, outerQuery } = createSolicitudStoreFixture([]);
    const resultado = await store.applySolicitudTransition(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_FOUND });
    expect(query).toHaveBeenCalledTimes(2);
    expect(outerQuery).not.toHaveBeenCalled();
  });
  it.each([
    ["versión", { versionFila: entrada.versionFila + 1 }],
    ["estado", { estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO }],
    ["operación", { operacionId: "00000000-0000-4000-8000-000000000003" }],
    ["generación", { generacion: entrada.generacion + 1 }],
  ])("clasifica el cambio de %s como conflicto sin adjuntar la solicitud", async (_campo, cambio) => {
    const { store, outerQuery } = createSolicitudStoreFixture([{ ...situacion, ...cambio, coincide: false }]);
    const resultado = await store.applySolicitudTransition(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
    expect(outerQuery).not.toHaveBeenCalled();
  });
  it("informa vencimiento después de verificar la identidad y versión del intento", async () => {
    const { store } = createSolicitudStoreFixture([{ ...situacion, vencida: true }]);
    const resultado = await store.applySolicitudTransition(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.EXPIRED });
  });
  it("rechaza vencer un intento que todavía está vigente", async () => {
    const { store } = createSolicitudStoreFixture([situacion]);
    const resultado = await store.applySolicitudTransition({ ...entrada, evento: SolicitudVerificacionEvent.EXPIRE, cambios: undefined });
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_ALLOWED });
  });
  it("clasifica como conflicto una guarda de actualización que no se satisface", async () => {
    const { store } = createSolicitudStoreFixture([situacion]);
    const resultado = await store.applySolicitudTransition(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
  });
});
