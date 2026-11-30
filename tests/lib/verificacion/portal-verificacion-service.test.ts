import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PortalVerificacionErrorCode as Codigo } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalVerificacionStep as Paso } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { validateUser, verifyCode } from "@/lib/integrations/minsa/identity";
import { createPortalVerificacionService } from "@/lib/verificacion/portal-verificacion-service";
import { createPortalFixture, TOKEN_INICIO_PORTAL } from "@/tests/support/portal-verificacion";
import { describe, expect, it, vi } from "vitest";

async function openPortal() {
  const preparado = createPortalFixture();
  const servicio = createPortalVerificacionService(preparado.dependencies);
  await servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL);
  return { ...preparado, servicio };
}

describe("verificación en el portal seguro", () => {
  it("cada secreto es único y la preparación encuentra sesión y nonce por huella sin depender del orden", async () => {
    const preparado = createPortalFixture();
    const anterior = preparado.dependencies.generateSecureToken();
    const servicio = createPortalVerificacionService(preparado.dependencies);
    const apertura = await servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL);
    const intermedio = preparado.dependencies.generateSecureToken();
    expect(preparado.tokenSesion()).toBe(apertura.tokenSesion);
    await servicio.submitDocumentoForCodigo(preparado.tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    const vinculada = await servicio.verifyCodigoIdentidad(preparado.tokenSesion(), "1234");
    const nonce = preparado.nonceVinculo();
    expect(new Set([anterior.token, apertura.tokenSesion, intermedio.token, nonce]).size).toBe(4);
    expect(decodeURIComponent(vinculada.urlWhatsapp!)).toContain(nonce);
  });
  it("tres documentos rechazados bloquean la solicitud sin conservar identidad ni enviar códigos", async () => {
    const { servicio, state, dependencies, tokenSesion } = await openPortal();
    vi.mocked(dependencies.validateDocumento).mockResolvedValue({ status: ValidateUserStatus.NOT_VALID });
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    const tercera = await servicio.submitDocumentoForCodigo(tokenSesion(), {
      tipoDocumento: TipoDocumento.DNI,
      numeroDocumento: "12345678",
    });
    expect(tercera.paso).toBe(Paso.FINISHED);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.BLOQUEADA);
    expect(state.fila.intentosDocumento).toBe(3);
    expect(state.fila.documentoCifrado).toBeNull();
    expect(dependencies.validateDocumento).toHaveBeenCalledTimes(3);
    expect(dependencies.verifyCodigo).not.toHaveBeenCalled();
  });

  it.each([
    { caso: "máximo de cinco minutos", solicitud: "2026-11-26T20:10:00Z", credencial: undefined, vinculo: "2026-11-26T20:05:00Z" },
    { caso: "vence antes la solicitud", solicitud: "2026-11-26T20:02:00Z", credencial: undefined, vinculo: "2026-11-26T20:02:00Z" },
    {
      caso: "vence antes la credencial",
      solicitud: "2026-11-26T20:10:00Z",
      credencial: "2026-11-26T20:03:00Z",
      vinculo: "2026-11-26T20:03:00Z",
    },
  ])("el nonce respeta su vigencia cuando $caso y deja de recuperarse al vencer", async (caso) => {
    const { servicio, state, dependencies, tokenSesion, setCurrentDate } = await openPortal();
    state.fila.venceEn = new Date(caso.solicitud);
    if (caso.credencial) {
      const datos = Buffer.from(JSON.stringify({ exp: Date.parse(caso.credencial) / 1000 })).toString("base64url");
      vi.mocked(dependencies.verifyCodigo).mockResolvedValue({ status: VerifyCodeStatus.VERIFIED, token: `cabecera.${datos}.firma` });
    }
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    expect((await servicio.verifyCodigoIdentidad(tokenSesion(), "1234")).paso).toBe(Paso.VINCULO);
    expect(state.fila.venceVinculoEn).toEqual(new Date(caso.vinculo));
    setCurrentDate(new Date(caso.vinculo));
    await expect(servicio.getSesionVista(tokenSesion())).rejects.toMatchObject({ code: Codigo.EXPIRED });
  });

  it("un token de inicio vencido no puede canjearse ni crear una sesión", async () => {
    const preparado = createPortalFixture();
    preparado.state.fila.venceEn = preparado.dependencies.now();
    const servicio = createPortalVerificacionService(preparado.dependencies);
    await expect(servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL)).rejects.toMatchObject({ code: Codigo.EXPIRED });
    expect(preparado.dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
  });

  it("tres reenvíos agotan solo el reenvío y permiten verificar el código recibido", async () => {
    const { servicio, state, dependencies, tokenSesion } = await openPortal();
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    for (let intento = 1; intento <= 3; intento++) {
      const vista = await servicio.resendCodigoIdentidad(tokenSesion());
      expect(vista.puedeReenviar).toBe(intento < 3);
    }
    await expect(servicio.resendCodigoIdentidad(tokenSesion())).rejects.toMatchObject({ code: Codigo.LIMIT_REACHED });
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.ESPERANDO_CODIGO);
    expect(state.fila.documentoCifrado).toBeTruthy();
    expect(dependencies.validateDocumento).toHaveBeenCalledTimes(4);
    expect((await servicio.verifyCodigoIdentidad(tokenSesion(), "1234")).paso).toBe(Paso.VINCULO);
  });

  it("reintenta una cancelación si otra operación actualiza la versión de la solicitud", async () => {
    const { servicio, state, transition, tokenSesion } = await openPortal();
    transition.mockImplementationOnce(async () => {
      state.fila.versionFila++;
      return { tipo: VerificacionSolicitudOutcome.CONFLICT };
    });
    expect((await servicio.cancelSolicitudBySesion(tokenSesion())).paso).toBe(Paso.FINISHED);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.CANCELADA);
    expect(transition).toHaveBeenCalledTimes(2);
  });

  it("limita el reintento de cancelación a una segunda operación", async () => {
    const { servicio, state, transition, tokenSesion } = await openPortal();
    transition.mockResolvedValue({ tipo: VerificacionSolicitudOutcome.CONFLICT });
    await expect(servicio.cancelSolicitudBySesion(tokenSesion())).rejects.toMatchObject({ code: Codigo.CONFLICT });
    expect(transition).toHaveBeenCalledTimes(2);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO);
  });
  it("completa el recorrido con el proveedor simulado real y los datos de demostración", async () => {
    vi.stubEnv("SANDBOX_USE_REAL_MINSA", "false");
    const { dependencies, tokenSesion } = createPortalFixture();
    dependencies.validateDocumento = validateUser;
    dependencies.verifyCodigo = verifyCode;
    const servicio = createPortalVerificacionService(dependencies);
    try {
      await servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL);
      expect(
        (await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" })).paso,
      ).toBe(Paso.CODIGO);
      expect((await servicio.verifyCodigoIdentidad(tokenSesion(), "1234")).paso).toBe(Paso.VINCULO);
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it("canjea una sola vez y solo recupera el acceso con la misma cookie", async () => {
    const { servicio, state, dependencies, tokenSesion } = await openPortal();
    const repetido = await servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL, tokenSesion());

    expect(repetido.vista.paso).toBe(Paso.DOCUMENTO);
    expect(repetido.tokenSesion).toBe(tokenSesion());
    expect(state.fila.hashSesionWeb).not.toContain(tokenSesion());
    await expect(servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL)).rejects.toBeInstanceOf(PortalVerificacionError);
    expect(dependencies.portalStore.exchangeInicioTokenForSesionWeb).toHaveBeenCalledOnce();
  });

  it("consulta la cookie sin consumir el acceso ni escribir la fila", async () => {
    const { servicio, transition, dependencies, tokenSesion } = await openPortal();
    const version = (await dependencies.solicitudStore.findSolicitudById("id"))?.versionFila;

    expect((await servicio.getSesionVista(tokenSesion())).paso).toBe(Paso.DOCUMENTO);
    expect(transition).not.toHaveBeenCalled();
    expect((await dependencies.solicitudStore.findSolicitudById("id"))?.versionFila).toBe(version);
  });

  it("custodia el documento y el bearer sin vincularlos a la conversación", async () => {
    const { servicio, state, dependencies, tokenSesion, nonceVinculo } = await openPortal();
    const documento = await servicio.submitDocumentoForCodigo(tokenSesion(), {
      tipoDocumento: TipoDocumento.DNI,
      numeroDocumento: "12345678",
    });
    const verificada = await servicio.verifyCodigoIdentidad(tokenSesion(), "1234");

    expect(documento.paso).toBe(Paso.CODIGO);
    expect(verificada.paso).toBe(Paso.VINCULO);
    expect(verificada.urlWhatsapp).toBe(
      `https://wa.me/51999000111?text=${encodeURIComponent(`Continuar verificación MINSA-${nonceVinculo()}`)}`,
    );
    expect(verificada.numeroWhatsappEnmascarado).not.toContain(state.fila.waId);
    expect(JSON.stringify(verificada)).not.toMatch(/12345678|credencial-ficticia|desafio-ficticio/);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO);
    expect(
      dependencies.custody.decryptDatoProtegido(state.fila.documentoCifrado!, { solicitudId: state.fila.id, tipo: Dato.DOCUMENTO }),
    ).toBe("12345678");
    expect((await servicio.getSesionVista(tokenSesion())).urlWhatsapp).toBe(verificada.urlWhatsapp);
  });

  it("rechaza el portal apagado antes de acceder a persistencia o MINSA", async () => {
    const { dependencies, state } = createPortalFixture();
    state.habilitado = false;
    const servicio = createPortalVerificacionService(dependencies);

    await expect(servicio.exchangeInicioTokenForSesion(TOKEN_INICIO_PORTAL)).rejects.toBeInstanceOf(PortalVerificacionError);
    expect(dependencies.portalStore.findSolicitudByInicioHash).not.toHaveBeenCalled();
    expect(dependencies.portalStore.exchangeInicioTokenForSesionWeb).not.toHaveBeenCalled();
    expect(dependencies.validateDocumento).not.toHaveBeenCalled();
  });

  it("no reactiva una solicitud cancelada mientras el proveedor verificaba el código", async () => {
    const { servicio, dependencies, state, tokenSesion } = await openPortal();
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    vi.mocked(dependencies.verifyCodigo).mockImplementationOnce(async () => {
      await servicio.cancelSolicitudBySesion(tokenSesion());
      return { status: VerifyCodeStatus.VERIFIED, token: "credencial-tardia" };
    });

    await expect(servicio.verifyCodigoIdentidad(tokenSesion(), "1234")).rejects.toBeInstanceOf(PortalVerificacionError);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.CANCELADA);
    expect(state.fila.bearerCifrado).toBeNull();
    expect(state.fila.nonceVinculoCifrado).toBeNull();
  });

  it("ofrece registro sin revelar el documento cuando MINSA no lo encuentra", async () => {
    const { servicio, dependencies, tokenSesion } = await openPortal();
    vi.mocked(dependencies.validateDocumento).mockResolvedValueOnce({ status: ValidateUserStatus.NOT_VALID });

    const vista = await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });

    expect(vista.paso).toBe(Paso.DOCUMENTO);
    expect(vista.urlRegistro).toBe("https://digital.example.test/login");
    expect(JSON.stringify(vista)).not.toContain("12345678");
  });

  it("bloquea y elimina la custodia al agotar tres códigos incorrectos", async () => {
    const { servicio, dependencies, state, tokenSesion } = await openPortal();
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    vi.mocked(dependencies.verifyCodigo).mockResolvedValue({ status: VerifyCodeStatus.INVALID });

    await servicio.verifyCodigoIdentidad(tokenSesion(), "9999");
    await servicio.verifyCodigoIdentidad(tokenSesion(), "9999");
    const vista = await servicio.verifyCodigoIdentidad(tokenSesion(), "9999");

    expect(vista.paso).toBe(Paso.FINISHED);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.BLOQUEADA);
    expect(state.fila.documentoCifrado).toBeNull();
    expect(dependencies.verifyCodigo).toHaveBeenCalledTimes(3);
  });

  it("descarta un resultado inválido que llega después de cancelar", async () => {
    const { servicio, dependencies, state, tokenSesion } = await openPortal();
    vi.mocked(dependencies.validateDocumento).mockImplementationOnce(async () => {
      await servicio.cancelSolicitudBySesion(tokenSesion());
      return { status: ValidateUserStatus.NOT_VALID };
    });

    await expect(
      servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" }),
    ).rejects.toBeInstanceOf(PortalVerificacionError);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.CANCELADA);
  });

  it("descarta la credencial si el flag se apaga mientras MINSA valida el código", async () => {
    const { servicio, dependencies, state, tokenSesion } = await openPortal();
    await servicio.submitDocumentoForCodigo(tokenSesion(), { tipoDocumento: TipoDocumento.DNI, numeroDocumento: "12345678" });
    vi.mocked(dependencies.verifyCodigo).mockImplementationOnce(async () => {
      state.habilitado = false;
      return { status: VerifyCodeStatus.VERIFIED, token: "credencial-tardia" };
    });

    await expect(servicio.verifyCodigoIdentidad(tokenSesion(), "1234")).rejects.toBeInstanceOf(PortalVerificacionError);
    expect(state.fila.estado).toBe(EstadoSolicitudVerificacion.ESPERANDO_CODIGO);
    expect(state.fila.bearerCifrado).toBeNull();
  });
});
