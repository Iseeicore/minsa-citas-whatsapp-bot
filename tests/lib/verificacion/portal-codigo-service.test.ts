import { PORTAL_CODIGO_MAX_ATTEMPTS, PORTAL_CODIGO_MAX_RESENDS } from "@/lib/constants/limits/portal-verificacion";
import { PORTAL_CODIGO_INVALID_TEXT } from "@/lib/constants/textos/portal-servicio";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalValidationCounter } from "@/lib/enums/verificacion/portal/portal-validation-counter";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import type { PortalCodigoServiceDeps } from "@/lib/types/verificacion/portal/portal-codigo-service.types";
import type { PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { createPortalCodigoService } from "@/lib/verificacion/portal-codigo-service";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createSolicitudVerificacionFixture } from "@/tests/support/solicitud-verificacion";
import { describe, expect, it, vi } from "vitest";

const identityPersistence = vi.hoisted(() => ({ saveDniVerificado: vi.fn() }));
vi.mock("@/lib/usuario/dni-verificado", () => identityPersistence);
type SolicitudActions = PortalCodigoServiceDeps["solicitudes"];

function createPortalCodigoFixture() {
  identityPersistence.saveDniVerificado.mockClear();
  const solicitud = createSolicitudVerificacionFixture({
    estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
    twofaId: "twofa-ficticio",
    tipoDocumento: TipoDocumento.DNI,
    intentosCodigo: 1,
  });
  const crypto = createVerificacionCryptoFixture();
  solicitud.documentoCifrado = crypto.encryptDatoProtegido("12345678", {
    solicitudId: solicitud.id,
    tipo: VerificacionProtectedDatoKind.DOCUMENTO,
  });
  const token = generateVerificacionTokenFixture();
  const view: PortalVerificacionView = { paso: PortalVerificacionStep.CODIGO };
  const dependencies = {
    now: () => new Date("2026-11-26T20:00:00Z"),
    generateSecureToken: vi.fn().mockReturnValue(token),
    custody: crypto,
    verifyCodigo: vi
      .fn<PortalCodigoServiceDeps["verifyCodigo"]>()
      .mockResolvedValue({ status: VerifyCodeStatus.VERIFIED, token: "bearer-ficticio" }),
    validateDocumento: vi
      .fn<PortalCodigoServiceDeps["validateDocumento"]>()
      .mockResolvedValue({ status: ValidateUserStatus.VALID, twofaId: "twofa-nuevo" }),
    solicitudes: {
      requireSolicitudBySesionToken: vi.fn<SolicitudActions["requireSolicitudBySesionToken"]>().mockResolvedValue(solicitud),
      assertSolicitudState: vi.fn<SolicitudActions["assertSolicitudState"]>(),
      reserveValidationAttempt: vi.fn<SolicitudActions["reserveValidationAttempt"]>().mockResolvedValue(solicitud),
      assertReservaUnchanged: vi.fn<SolicitudActions["assertReservaUnchanged"]>(),
      transitionSolicitudWithVersion: vi.fn<SolicitudActions["transitionSolicitudWithVersion"]>().mockResolvedValue(solicitud),
      getSolicitudVista: vi.fn<SolicitudActions["getSolicitudVista"]>().mockResolvedValue(view),
    },
  } satisfies PortalCodigoServiceDeps;
  return { solicitud, dependencies, crypto, token, view, service: createPortalCodigoService(dependencies) };
}

describe("createPortalCodigoService", () => {
  it.each(["123", "123456789", "ABCD"])("rejects malformed codigo %j before reserving an attempt or calling MINSA", async (codigo) => {
    const { service, dependencies } = createPortalCodigoFixture();
    await expect(service.verifyCodigoIdentidad("sesion", codigo)).rejects.toMatchObject({
      code: PortalVerificacionErrorCode.INVALID_INPUT,
    });
    expect(dependencies.solicitudes.reserveValidationAttempt).not.toHaveBeenCalled();
    expect(dependencies.verifyCodigo).not.toHaveBeenCalled();
  });

  it("reserves the codigo attempt before contacting MINSA", async () => {
    const { service, solicitud, dependencies } = createPortalCodigoFixture();
    await service.verifyCodigoIdentidad("sesion", "1234");
    expect(dependencies.solicitudes.reserveValidationAttempt).toHaveBeenCalledExactlyOnceWith({
      solicitud,
      counter: PortalValidationCounter.CODIGO,
      limit: PORTAL_CODIGO_MAX_ATTEMPTS,
      event: SolicitudVerificacionEvent.CODIGO_REJECTED,
    });
    expect(dependencies.verifyCodigo).toHaveBeenCalledExactlyOnceWith("twofa-ficticio", "1234");
    expect(dependencies.solicitudes.reserveValidationAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      dependencies.verifyCodigo.mock.invocationCallOrder[0],
    );
  });

  it("stores an encrypted bearer and nonce without associating the documento to WhatsApp", async () => {
    const { service, solicitud, dependencies, crypto, token } = createPortalCodigoFixture();
    await service.verifyCodigoIdentidad("sesion", "1234");
    const [storedSolicitud, event, changes] = dependencies.solicitudes.transitionSolicitudWithVersion.mock.calls[0];
    expect(storedSolicitud).toBe(solicitud);
    expect(event).toBe(SolicitudVerificacionEvent.CODIGO_VERIFIED);
    if (!changes?.bearerCifrado || !changes.nonceVinculoCifrado) expect.fail("Missing encrypted codigo verification result.");
    expect(changes.hashNonceVinculo).toBe(token.hash);
    expect(
      crypto.decryptDatoProtegido(changes.bearerCifrado, { solicitudId: solicitud.id, tipo: VerificacionProtectedDatoKind.BEARER }),
    ).toBe("bearer-ficticio");
    expect(
      crypto.decryptDatoProtegido(changes.nonceVinculoCifrado, {
        solicitudId: solicitud.id,
        tipo: VerificacionProtectedDatoKind.VINCULO_NONCE,
      }),
    ).toBe(token.token);
    expect(JSON.stringify(changes)).not.toContain("bearer-ficticio");
    expect(identityPersistence.saveDniVerificado).not.toHaveBeenCalled();
  });

  it("does not save new custodia when MINSA is unavailable", async () => {
    const { service, dependencies } = createPortalCodigoFixture();
    dependencies.verifyCodigo.mockResolvedValue({ status: VerifyCodeStatus.ERROR });
    await expect(service.verifyCodigoIdentidad("sesion", "1234")).rejects.toMatchObject({ code: PortalVerificacionErrorCode.UNAVAILABLE });
    expect(dependencies.solicitudes.transitionSolicitudWithVersion).not.toHaveBeenCalled();
    expect(dependencies.generateSecureToken).not.toHaveBeenCalled();
  });

  it("keeps the current view and explicit message for an invalid codigo below the limit", async () => {
    const { service, dependencies, view } = createPortalCodigoFixture();
    dependencies.verifyCodigo.mockResolvedValue({ status: VerifyCodeStatus.INVALID });
    expect(await service.verifyCodigoIdentidad("sesion", "1234")).toEqual({ ...view, mensaje: PORTAL_CODIGO_INVALID_TEXT });
    expect(dependencies.solicitudes.assertReservaUnchanged).toHaveBeenCalled();
    expect(dependencies.solicitudes.transitionSolicitudWithVersion).not.toHaveBeenCalled();
  });

  it("blocks the solicitud after the final invalid codigo", async () => {
    const { service, solicitud, dependencies } = createPortalCodigoFixture();
    solicitud.intentosCodigo = PORTAL_CODIGO_MAX_ATTEMPTS;
    dependencies.verifyCodigo.mockResolvedValue({ status: VerifyCodeStatus.INVALID });
    await service.verifyCodigoIdentidad("sesion", "1234");
    expect(dependencies.solicitudes.transitionSolicitudWithVersion).toHaveBeenCalledExactlyOnceWith(
      solicitud,
      SolicitudVerificacionEvent.BLOCK,
    );
    expect(dependencies.generateSecureToken).not.toHaveBeenCalled();
  });

  it("resends through the stored documento and replaces the twofa challenge", async () => {
    const { service, solicitud, dependencies } = createPortalCodigoFixture();
    await service.resendCodigoIdentidad("sesion");
    expect(dependencies.solicitudes.reserveValidationAttempt).toHaveBeenCalledExactlyOnceWith({
      solicitud,
      counter: PortalValidationCounter.RESEND,
      limit: PORTAL_CODIGO_MAX_RESENDS,
      event: SolicitudVerificacionEvent.CODIGO_RESENT,
    });
    expect(dependencies.validateDocumento).toHaveBeenCalledExactlyOnceWith("12345678", TipoDocumento.DNI);
    expect(dependencies.solicitudes.transitionSolicitudWithVersion).toHaveBeenCalledExactlyOnceWith(
      solicitud,
      SolicitudVerificacionEvent.CODIGO_RESENT,
      { twofaId: "twofa-nuevo" },
    );
  });

  it("does not resend without custodied documento data", async () => {
    const { service, solicitud, dependencies } = createPortalCodigoFixture();
    solicitud.documentoCifrado = null;
    await expect(service.resendCodigoIdentidad("sesion")).rejects.toMatchObject({ code: PortalVerificacionErrorCode.CONFLICT });
    expect(dependencies.solicitudes.reserveValidationAttempt).not.toHaveBeenCalled();
    expect(dependencies.validateDocumento).not.toHaveBeenCalled();
  });
});
