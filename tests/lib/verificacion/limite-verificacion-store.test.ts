import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { VerificacionLimitErrorCode } from "@/lib/enums/verificacion/verificacion-limit-error-code";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it, vi } from "vitest";
const entrada = { ambito: AmbitoLimiteVerificacion.CANJE, clave: "identificador-privado", limite: 3, ventanaMs: 60000 };
function createLimitFixture(filas: object[][]) {
  const consultar = vi.fn();
  for (const fila of filas) consultar.mockResolvedValueOnce(fila);
  const { client: cliente } = createPrismaClientFixture({ query: consultar });
  return {
    limitador: createPrismaLimiteVerificacionStore({
      client: cliente,
      hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 14)),
      executor: createPersistenciaExecutorFixture(),
    }),
    consultar,
  };
}
describe("límite compartido de verificación", () => {
  it("reserva en la base sin almacenar la clave en texto plano", async () => {
    const venceEn = new Date("2026-11-26T20:00:00Z");
    const { limitador, consultar } = createLimitFixture([[{ venceEn }]]);
    expect(await limitador.reserveVerificacionAttempt(entrada)).toEqual({ permitido: true, reintentarEn: venceEn });
    expect(JSON.stringify(consultar.mock.calls)).not.toContain(entrada.clave);
  });
  it("deniega conservando el vencimiento de la ventana compartida", async () => {
    const venceEn = new Date("2026-11-26T20:00:00Z");
    const { limitador } = createLimitFixture([[], [{ venceEn }]]);
    expect(await limitador.reserveVerificacionAttempt(entrada)).toEqual({ permitido: false, reintentarEn: venceEn });
  });
  it.each([0, -1, 1.5, Number.NaN])("rechaza una política inválida %s antes de consultar", async (limite) => {
    const { limitador, consultar } = createLimitFixture([]);
    await expect(limitador.reserveVerificacionAttempt({ ...entrada, limite })).rejects.toMatchObject({
      code: VerificacionLimitErrorCode.INVALID_POLICY,
    });
    expect(consultar).not.toHaveBeenCalled();
  });
});
