import { SessionState } from "@/lib/enums/session-state";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it, vi } from "vitest";
describe("vigencia al crear una solicitud", () => {
  it("propaga el vencimiento del alta sin convertirlo en fallo del intento anterior", async () => {
    const consultas = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ generacion: 1 }])
      .mockResolvedValueOnce([]);
    const { client: cliente } = createPrismaClientFixture({ query: consultas });
    const repositorio = createPrismaSolicitudVerificacionStore({
      client: cliente,
      hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 14)),
      executor: createPersistenciaExecutorFixture(),
    });
    const resultado = repositorio.createSolicitudVerificacion({
      id: "00000000-0000-4000-8000-000000000001",
      waId: "chat-prueba-alta-vencida",
      proposito: PropositoVerificacion.CITA,
      operacionId: "00000000-0000-4000-8000-000000000002",
      estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO,
      hashTokenInicio: "0".repeat(64),
      venceEn: new Date("2026-11-26T00:00:00Z"),
    });
    await expect(resultado).rejects.toMatchObject({ code: SolicitudVerificacionErrorCode.EXPIRED });
    await expect(resultado).rejects.toHaveProperty("cause", undefined);
  });
});
