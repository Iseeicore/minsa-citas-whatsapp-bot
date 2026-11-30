import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { configureLogger } from "@/lib/observability/logger";
import { createPortalVerificacionService } from "@/lib/verificacion/portal-verificacion-service";
import { createPortalHttpFixture } from "@/tests/support/portal-rutas";
import { createPortalFixture } from "@/tests/support/portal-verificacion";
import { describe, expect, it, vi } from "vitest";

function createVinculoViewFixture() {
  const preparado = createPortalFixture();
  const fila = preparado.state.fila;
  const sesion = preparado.dependencies.generateSecureToken();
  const nonce = preparado.dependencies.generateSecureToken();
  fila.waId = "AR.identificador-opaco-9933";
  fila.estado = EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO;
  fila.hashSesionWeb = sesion.hash;
  fila.credencialVenceEn = fila.venceEn;
  fila.venceVinculoEn = fila.venceEn;
  fila.hashNonceVinculo = nonce.hash;
  fila.nonceVinculoCifrado = preparado.dependencies.custody.encryptDatoProtegido(nonce.token, {
    solicitudId: fila.id,
    tipo: Dato.VINCULO_NONCE,
  });
  return preparado;
}

describe("número real de WhatsApp en la confirmación del portal", () => {
  it.each(["51911222333", " 51911222333 "])(
    "muestra únicamente el teléfono consultado y enmascarado aunque el destinatario sea opaco: %s",
    async (numero) => {
      const { state, retornoService, numeroWhatsappStore } = createVinculoViewFixture();
      vi.mocked(numeroWhatsappStore.findNumeroByWhatsappEmisor).mockResolvedValue(numero);
      const vista = await retornoService.createRetornoForChatBinding(state.fila);

      expect(numeroWhatsappStore.findNumeroByWhatsappEmisor).toHaveBeenCalledExactlyOnceWith("AR.identificador-opaco-9933");
      expect(vista.numeroWhatsappEnmascarado).toBe("****2333");
      expect(vista.urlWhatsapp).toContain("https://wa.me/51999000111?");
      expect(JSON.stringify(vista)).not.toMatch(/51911222333|AR\.identificador-opaco-9933/);
    },
  );

  it.each(["AR.identificador-opaco-9933", "12345678901234567890", "51987654321"])(
    "no interpreta el destinatario %s como teléfono cuando la consulta no devuelve un número",
    async (waId) => {
      const { state, retornoService, numeroWhatsappStore } = createVinculoViewFixture();
      state.fila.waId = waId;
      vi.mocked(numeroWhatsappStore.findNumeroByWhatsappEmisor).mockResolvedValue(undefined);
      const vista = await retornoService.createRetornoForChatBinding(state.fila);

      expect(vista.numeroWhatsappEnmascarado).toBeUndefined();
      expect(vista.urlWhatsapp).toContain("https://wa.me/51999000111?");
      expect(JSON.stringify(vista)).not.toContain(waId);
    },
  );

  it.each(["sin-número", "1234", "AR.51911222333"])("omite un teléfono consultado inválido: %s", async (numero) => {
    const { state, retornoService, numeroWhatsappStore } = createVinculoViewFixture();
    vi.mocked(numeroWhatsappStore.findNumeroByWhatsappEmisor).mockResolvedValue(numero);

    expect((await retornoService.createRetornoForChatBinding(state.fila)).numeroWhatsappEnmascarado).toBeUndefined();
  });

  it("conserva la identidad de los errores de programación del puerto", async () => {
    const { state, retornoService, numeroWhatsappStore } = createVinculoViewFixture();
    const error = new TypeError("Fallo de contrato reservado");
    vi.mocked(numeroWhatsappStore.findNumeroByWhatsappEmisor).mockRejectedValue(error);

    await expect(retornoService.createRetornoForChatBinding(state.fila)).rejects.toBe(error);
  });

  it("un fallo al consultar el teléfono produce diagnóstico seguro sin inventar un número", async () => {
    const { dependencies, crypto, tokenSesion, numeroWhatsappStore } = createVinculoViewFixture();
    const error = new TypeError("SQL privado 12345678 credencial-MARCADOR");
    error.stack = `${error.name}: ${error.message}\n    at consultar (C:/Users/persona_privada/proyecto/lib/composition/portal-verificacion.ts:42:7)`;
    vi.mocked(numeroWhatsappStore.findNumeroByWhatsappEmisor).mockRejectedValue(error);
    const lineas: string[] = [];
    const restaurar = configureLogger({ level: "error", sink: (_nivel, linea) => lineas.push(linea) });
    const controlador = createPortalHttpFixture(
      { dependencies, crypto },
      {
        reserveLimit: async () => ({ permitido: true, reintentarEn: new Date("2026-11-26T20:01:00Z") }),
        config: dependencies.config,
        service: createPortalVerificacionService(dependencies),
        now: dependencies.now,
        isEnabled: dependencies.isEnabled,
      },
    );
    try {
      const respuesta = await controlador.getSesion(
        new Request("https://responde.example.test/api/verificacion/sesion", {
          headers: { Cookie: `minsa_verificacion_web=${tokenSesion()}` },
        }),
      );
      expect(respuesta.status).toBe(503);
      expect(JSON.parse(lineas[0]).diagnostico).toMatchObject({
        sourceType: "TypeError",
      });
      expect(JSON.stringify(await respuesta.json())).not.toMatch(/SQL|12345678|credencial-MARCADOR|persona_privada/);
      expect(lineas.join("\n")).not.toMatch(/SQL|12345678|credencial-MARCADOR/);
      expect(JSON.parse(lineas[0]).diagnostico.sourceTrace).toEqual(expect.arrayContaining([expect.stringContaining("persona_privada")]));
    } finally {
      restaurar();
    }
  });
});
