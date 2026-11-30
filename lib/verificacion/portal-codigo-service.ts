import { PORTAL_CODIGO_MAX_ATTEMPTS, PORTAL_CODIGO_MAX_RESENDS, PORTAL_VINCULO_TTL_MS } from "@/lib/constants/limits/portal-verificacion";
import { PORTAL_CODIGO_INVALID_TEXT } from "@/lib/constants/textos/portal-servicio";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalValidationCounter } from "@/lib/enums/verificacion/portal/portal-validation-counter";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { isValidOtpFormat } from "@/lib/fsm/parsing/text/identity-format";
import type { PortalCodigoService, PortalCodigoServiceDeps } from "@/lib/types/verificacion/portal/portal-codigo-service.types";
import type { PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { getCredencialExpiryWithinSolicitud } from "@/lib/verificacion/credencial-verificacion-expiry";

async function saveVerifiedCredencialAndNonce(
  dependencies: PortalCodigoServiceDeps,
  reservation: SolicitudVerificacion,
  credencial: string,
): Promise<SolicitudVerificacion> {
  const credencialVenceEn = getCredencialExpiryWithinSolicitud(credencial, reservation.venceEn);
  const nowMs = dependencies.now().getTime();
  const venceVinculoEn = new Date(Math.min(credencialVenceEn.getTime(), nowMs + PORTAL_VINCULO_TTL_MS));
  if (venceVinculoEn.getTime() <= nowMs) throw new PortalVerificacionError(PortalVerificacionErrorCode.EXPIRED);
  const nonce = dependencies.generateSecureToken();
  return dependencies.solicitudes.transitionSolicitudWithVersion(reservation, SolicitudVerificacionEvent.CODIGO_VERIFIED, {
    credencialVenceEn,
    venceVinculoEn,
    hashNonceVinculo: nonce.hash,
    bearerCifrado: dependencies.custody.encryptDatoProtegido(credencial, {
      solicitudId: reservation.id,
      tipo: VerificacionProtectedDatoKind.BEARER,
    }),
    nonceVinculoCifrado: dependencies.custody.encryptDatoProtegido(nonce.token, {
      solicitudId: reservation.id,
      tipo: VerificacionProtectedDatoKind.VINCULO_NONCE,
    }),
  });
}

async function verifyCodigoIdentidad(
  dependencies: PortalCodigoServiceDeps,
  sesionToken: string,
  codigo: string,
): Promise<PortalVerificacionView> {
  const solicitud = await dependencies.solicitudes.requireSolicitudBySesionToken(sesionToken);
  dependencies.solicitudes.assertSolicitudState(solicitud, EstadoSolicitudVerificacion.ESPERANDO_CODIGO);
  if (!isValidOtpFormat(codigo) || !solicitud.twofaId) throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_INPUT);
  const reservation = await dependencies.solicitudes.reserveValidationAttempt({
    solicitud,
    counter: PortalValidationCounter.CODIGO,
    limit: PORTAL_CODIGO_MAX_ATTEMPTS,
    event: SolicitudVerificacionEvent.CODIGO_REJECTED,
  });
  const validationResult = await dependencies.verifyCodigo(solicitud.twofaId, codigo);
  if (validationResult.status === VerifyCodeStatus.ERROR) throw new PortalVerificacionError(PortalVerificacionErrorCode.UNAVAILABLE);
  if (validationResult.status === VerifyCodeStatus.INVALID) {
    await dependencies.solicitudes.assertReservaUnchanged(sesionToken, reservation);
    if (reservation.intentosCodigo >= PORTAL_CODIGO_MAX_ATTEMPTS)
      return dependencies.solicitudes.getSolicitudVista(
        await dependencies.solicitudes.transitionSolicitudWithVersion(reservation, SolicitudVerificacionEvent.BLOCK),
        sesionToken,
      );
    return { ...(await dependencies.solicitudes.getSolicitudVista(reservation, sesionToken)), mensaje: PORTAL_CODIGO_INVALID_TEXT };
  }
  return dependencies.solicitudes.getSolicitudVista(
    await saveVerifiedCredencialAndNonce(dependencies, reservation, validationResult.token),
    sesionToken,
  );
}

async function resendCodigoIdentidad(dependencies: PortalCodigoServiceDeps, sesionToken: string): Promise<PortalVerificacionView> {
  const solicitud = await dependencies.solicitudes.requireSolicitudBySesionToken(sesionToken);
  dependencies.solicitudes.assertSolicitudState(solicitud, EstadoSolicitudVerificacion.ESPERANDO_CODIGO);
  if (!solicitud.documentoCifrado || !solicitud.tipoDocumento) throw new PortalVerificacionError(PortalVerificacionErrorCode.CONFLICT);
  const reservation = await dependencies.solicitudes.reserveValidationAttempt({
    solicitud,
    counter: PortalValidationCounter.RESEND,
    limit: PORTAL_CODIGO_MAX_RESENDS,
    event: SolicitudVerificacionEvent.CODIGO_RESENT,
  });
  const numeroDocumento = dependencies.custody.decryptDatoProtegido(solicitud.documentoCifrado, {
    solicitudId: solicitud.id,
    tipo: VerificacionProtectedDatoKind.DOCUMENTO,
  });
  const validationResult = await dependencies.validateDocumento(numeroDocumento, solicitud.tipoDocumento);
  if (validationResult.status !== ValidateUserStatus.VALID) throw new PortalVerificacionError(PortalVerificacionErrorCode.UNAVAILABLE);
  const currentSolicitud = await dependencies.solicitudes.transitionSolicitudWithVersion(
    reservation,
    SolicitudVerificacionEvent.CODIGO_RESENT,
    {
      twofaId: validationResult.twofaId,
    },
  );
  return dependencies.solicitudes.getSolicitudVista(currentSolicitud, sesionToken);
}

export function createPortalCodigoService(dependencies: PortalCodigoServiceDeps): PortalCodigoService {
  return {
    verifyCodigoIdentidad: (sesionToken, codigo) => verifyCodigoIdentidad(dependencies, sesionToken, codigo),
    resendCodigoIdentidad: (sesionToken) => resendCodigoIdentidad(dependencies, sesionToken),
  };
}
