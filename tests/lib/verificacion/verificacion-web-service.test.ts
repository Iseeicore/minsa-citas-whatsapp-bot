import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionEmissionOutcome as Emision } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import {
  NOW,
  createVerificacionServiceFixture,
  ENTRADA,
  OPERACION_ID,
  SOLICITUD,
  SOLICITUD_ID,
  TOKEN,
} from "@/tests/support/verificacion-web-service";
import { describe, expect, it } from "vitest";

describe("emisión de enlaces de verificación web", () => {
  it("un límite compartido agotado impide generar o persistir otro enlace", async () => {
    const { service, dependencies, solicitudStore } = createVerificacionServiceFixture();

    dependencies.limitStore.reserveVerificacionAttempt.mockResolvedValue({ permitido: false, reintentarEn: new Date(NOW) });

    expect(await service.issueVerificacionLink(ENTRADA)).toEqual({ tipo: Emision.UNAVAILABLE });

    expect(dependencies.createToken).not.toHaveBeenCalled();

    expect(dependencies.createId).not.toHaveBeenCalled();

    expect(solicitudStore.createSolicitudVerificacion).not.toHaveBeenCalled();
  });

  it("un fallo del limitador no permite emitir sin control compartido", async () => {
    const { service, dependencies, solicitudStore } = createVerificacionServiceFixture();

    const error = new TypeError("Fallo simulado del limitador");

    dependencies.limitStore.reserveVerificacionAttempt.mockRejectedValue(error);

    await expect(service.issueVerificacionLink(ENTRADA)).rejects.toBe(error);

    expect(solicitudStore.createSolicitudVerificacion).not.toHaveBeenCalled();
  });

  it("no genera secretos ni escribe cuando falta configuración válida", async () => {
    const { service, dependencies, solicitudStore } = createVerificacionServiceFixture();

    dependencies.getConfig.mockReturnValue(undefined);

    expect(await service.issueVerificacionLink(ENTRADA)).toEqual({ tipo: Emision.UNAVAILABLE });

    expect(solicitudStore.createSolicitudVerificacion).not.toHaveBeenCalled();

    expect(dependencies.createId).not.toHaveBeenCalled();

    expect(dependencies.createToken).not.toHaveBeenCalled();

    expect(dependencies.now).not.toHaveBeenCalled();
  });

  it("persiste solo la huella y devuelve el enlace con metadatos mínimos", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    const resultado = await service.issueVerificacionLink(ENTRADA);

    expect(solicitudStore.createSolicitudVerificacion).toHaveBeenCalledExactlyOnceWith({
      ...ENTRADA,

      id: SOLICITUD_ID,

      operacionId: OPERACION_ID,

      hashTokenInicio: TOKEN.hash,

      venceEn: SOLICITUD.venceEn,
    });

    expect(resultado).toEqual({
      tipo: Emision.ISSUED,

      solicitudId: SOLICITUD_ID,

      operacionId: OPERACION_ID,

      proposito: ENTRADA.proposito,

      generacion: 1,

      venceEn: SOLICITUD.venceEn,

      url: `https://responde.example.test/?v=${TOKEN.token}`,
    });

    expect(JSON.stringify(solicitudStore.createSolicitudVerificacion.mock.calls)).not.toContain(TOKEN.token);

    if (resultado.tipo !== Emision.ISSUED) return expect.fail("La emisión debe estar disponible.");

    const { url, ...metadatos } = resultado;

    expect(new URL(url).origin).toBe("https://responde.example.test");

    expect(JSON.stringify(metadatos)).not.toMatch(/hash|Cifrado|twofaId|waId|token/i);
  });

  it("conserva la operación al emitir de nuevo y delega la generación al solicitudStore", async () => {
    const { service, dependencies, solicitudStore } = createVerificacionServiceFixture();

    solicitudStore.createSolicitudVerificacion.mockResolvedValue({ ...SOLICITUD, generacion: 3 });

    expect(await service.issueVerificacionLink({ ...ENTRADA, operacionId: OPERACION_ID })).toMatchObject({
      tipo: Emision.ISSUED,

      operacionId: OPERACION_ID,

      generacion: 3,
    });

    expect(dependencies.createId).toHaveBeenCalledTimes(1);

    expect(solicitudStore.createSolicitudVerificacion.mock.calls[0][0]).not.toHaveProperty("generacion");
  });

  it("cada reenvío renueva el identificador y el secreto sin cambiar el propósito", async () => {
    const { service, dependencies, solicitudStore } = createVerificacionServiceFixture();

    const otroToken = generateVerificacionTokenFixture(() => Buffer.alloc(32, 14));

    dependencies.createToken.mockReturnValueOnce(TOKEN).mockReturnValueOnce(otroToken);

    await service.issueVerificacionLink({ ...ENTRADA, operacionId: OPERACION_ID });

    await service.issueVerificacionLink({ ...ENTRADA, operacionId: OPERACION_ID });

    const [primera, segunda] = solicitudStore.createSolicitudVerificacion.mock.calls.map(([entrada]) => entrada);

    expect(primera.id).not.toBe(segunda.id);

    expect(primera.hashTokenInicio).not.toBe(segunda.hashTokenInicio);

    expect(segunda).toMatchObject({
      operacionId: OPERACION_ID,

      proposito: ENTRADA.proposito,

      estadoReanudacion: ENTRADA.estadoReanudacion,
    });
  });

  it("devuelve la vigencia confirmada por persistencia", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    const venceEn = new Date(SOLICITUD.venceEn.getTime() - 1);

    solicitudStore.createSolicitudVerificacion.mockResolvedValue({ ...SOLICITUD, venceEn });

    expect(await service.issueVerificacionLink(ENTRADA)).toMatchObject({ tipo: Emision.ISSUED, venceEn });
  });

  it("propaga el error de custodia sin persistir un intento incompleto", async () => {
    const { service, dependencies, solicitudStore } = createVerificacionServiceFixture();

    const error = new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.TOKEN_FORMAT);

    dependencies.createToken.mockImplementation(() => {
      throw error;
    });

    await expect(service.issueVerificacionLink(ENTRADA)).rejects.toBe(error);

    expect(solicitudStore.createSolicitudVerificacion).not.toHaveBeenCalled();
  });

  it("no transforma los fallos de persistencia en una emisión exitosa", async () => {
    const { service, solicitudStore } = createVerificacionServiceFixture();

    const error = new TypeError("Fallo simulado de programación");

    solicitudStore.createSolicitudVerificacion.mockRejectedValue(error);

    await expect(service.issueVerificacionLink(ENTRADA)).rejects.toBe(error);
  });
});
