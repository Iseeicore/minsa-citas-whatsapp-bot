import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacionCustodiaPurge } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createSolicitudStoreFixture } from "@/tests/support/solicitud-verificacion-store";
import { describe, expect, it } from "vitest";
const entrada: SolicitudVerificacionCustodiaPurge = {
  id: "00000000-0000-4000-8000-000000000001",
  waId: "chat-prueba-purga",
  proposito: PropositoVerificacion.CITA,
  operacionId: "00000000-0000-4000-8000-000000000002",
  generacion: 1,
  versionFila: 3,
};
describe("resultado de purgar la custodia", () => {
  it("devuelve ausencia sin exponer registros de otro propietario", async () => {
    const { store } = createSolicitudStoreFixture([]);
    const resultado = await store.purgeSolicitudCustodia(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_FOUND });
  });
  it("distingue el conflicto de versión sin devolver datos protegidos", async () => {
    const { store } = createSolicitudStoreFixture([{ estado: EstadoSolicitudVerificacion.COMPLETADA, coincide: false, vencida: true }]);
    const resultado = await store.purgeSolicitudCustodia(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
  });
  it("rechaza la purga de un intento que todavía espera verificación", async () => {
    const { store } = createSolicitudStoreFixture([
      { estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO, coincide: true, vencida: false },
    ]);
    const resultado = await store.purgeSolicitudCustodia(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_ALLOWED });
  });
  it("informa conflicto cuando otra purga ya consumió la versión", async () => {
    const { store } = createSolicitudStoreFixture([{ estado: EstadoSolicitudVerificacion.COMPLETADA, coincide: true, vencida: true }]);
    const resultado = await store.purgeSolicitudCustodia(entrada);
    expect(resultado).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
  });
});
