import {
  PORTAL_CANCELLATION_MAX_ATTEMPTS,
  PORTAL_CODIGO_MAX_RESENDS,
  PORTAL_DOCUMENTO_MAX_ATTEMPTS,
} from "@/lib/constants/limits/portal-verificacion";
import { PORTAL_UNREGISTERED_TEXT } from "@/lib/constants/textos/portal-servicio";
import { SOLICITUD_ACTIVE_STATES } from "@/lib/constants/verificacion/solicitud";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalValidationCounter } from "@/lib/enums/verificacion/portal/portal-validation-counter";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { isValidDocumentoFormat, tipoDocumentoDe } from "@/lib/fsm/parsing/text/identity-format";
import type { PortalAttemptReservation } from "@/lib/types/verificacion/portal/portal-codigo-service.types";
import type {
  PortalDocumentoInput,
  PortalSesionExchange,
  PortalVerificacionService,
  PortalVerificacionServiceDeps,
  PortalVerificacionView,
} from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type {
  SolicitudVerificacion,
  SolicitudVerificacionChanges,
  SolicitudVerificacionMutationOutcome,
} from "@/lib/types/verificacion/solicitud-verificacion.types";
import { createPortalCodigoService } from "@/lib/verificacion/portal-codigo-service";
import { createPortalEnabledGuard } from "@/lib/security/portal-enabled-guard";
import { mapPortalVerificacionView } from "@/lib/verificacion/portal-verificacion-view-dto";

function assertSolicitudNotExpired(solicitud: SolicitudVerificacion, now: Date): void {
  if (solicitud.venceEn.getTime() <= now.getTime()) throw new PortalVerificacionError(PortalVerificacionErrorCode.EXPIRED);
}

async function requireSolicitudBySesionToken(
  dependencies: PortalVerificacionServiceDeps,
  sesionToken: string,
): Promise<SolicitudVerificacion> {
  createPortalEnabledGuard(dependencies.isEnabled).assertPortalEnabled();
  const solicitud = await dependencies.portalStore.findSolicitudBySesionHash(dependencies.crypto.hashVerificacionToken(sesionToken));
  if (!solicitud) throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ACCESS);
  assertSolicitudNotExpired(solicitud, dependencies.now());
  return solicitud;
}

function requireAppliedSolicitud(mutation: SolicitudVerificacionMutationOutcome): SolicitudVerificacion {
  if (mutation.tipo === VerificacionSolicitudOutcome.APPLIED) return mutation.solicitud;
  const errorCode =
    mutation.tipo === VerificacionSolicitudOutcome.EXPIRED ? PortalVerificacionErrorCode.EXPIRED : PortalVerificacionErrorCode.CONFLICT;
  throw new PortalVerificacionError(errorCode);
}

function assertSolicitudState(solicitud: SolicitudVerificacion, expectedState: EstadoSolicitudVerificacion): void {
  if (solicitud.estado !== expectedState) throw new PortalVerificacionError(PortalVerificacionErrorCode.CONFLICT);
}

async function transitionSolicitudWithVersion(
  dependencies: PortalVerificacionServiceDeps,
  solicitud: SolicitudVerificacion,
  event: SolicitudVerificacionEvent,
  changes?: SolicitudVerificacionChanges,
): Promise<SolicitudVerificacion> {
  createPortalEnabledGuard(dependencies.isEnabled).assertPortalEnabled();
  return requireAppliedSolicitud(
    await dependencies.solicitudStore.applySolicitudTransition({ ...solicitud, evento: event, cambios: changes }),
  );
}

async function assertReservaUnchanged(
  dependencies: PortalVerificacionServiceDeps,
  sesionToken: string,
  reservation: SolicitudVerificacion,
): Promise<void> {
  const currentSolicitud = await requireSolicitudBySesionToken(dependencies, sesionToken);
  if (currentSolicitud.versionFila !== reservation.versionFila || currentSolicitud.estado !== reservation.estado)
    throw new PortalVerificacionError(PortalVerificacionErrorCode.CONFLICT);
}

async function reserveValidationAttempt(
  dependencies: PortalVerificacionServiceDeps,
  reservation: PortalAttemptReservation,
): Promise<SolicitudVerificacion> {
  const { solicitud, counter, limit, event } = reservation;
  if (!SOLICITUD_ACTIVE_STATES.has(solicitud.estado)) throw new PortalVerificacionError(PortalVerificacionErrorCode.CONFLICT);
  if (solicitud[counter] >= limit) {
    if (counter !== PortalValidationCounter.RESEND)
      await transitionSolicitudWithVersion(dependencies, solicitud, SolicitudVerificacionEvent.BLOCK);
    throw new PortalVerificacionError(PortalVerificacionErrorCode.LIMIT_REACHED, solicitud.venceEn);
  }
  return transitionSolicitudWithVersion(dependencies, solicitud, event, { [counter]: solicitud[counter] + 1 });
}

async function getSolicitudVista(
  dependencies: PortalVerificacionServiceDeps,
  solicitud: SolicitudVerificacion,
  sesionToken: string,
): Promise<PortalVerificacionView> {
  const csrf = dependencies.crypto.createSesionCsrf(sesionToken);
  const retorno =
    solicitud.estado === EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO
      ? await dependencies.retornoService.createRetornoForChatBinding(solicitud)
      : undefined;
  const puedeReenviar = solicitud.reenviosCodigo < PORTAL_CODIGO_MAX_RESENDS;
  return mapPortalVerificacionView({ solicitud, csrf, retorno, puedeReenviar });
}

async function exchangeInicioTokenForSesion(
  dependencies: PortalVerificacionServiceDeps,
  inicioToken: string,
  previousSesionToken?: string,
): Promise<PortalSesionExchange> {
  createPortalEnabledGuard(dependencies.isEnabled).assertPortalEnabled();
  const hashTokenInicio = dependencies.crypto.hashVerificacionToken(inicioToken);
  const solicitud = await dependencies.portalStore.findSolicitudByInicioHash(hashTokenInicio);
  if (!solicitud || !SOLICITUD_ACTIVE_STATES.has(solicitud.estado))
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ACCESS);
  assertSolicitudNotExpired(solicitud, dependencies.now());
  if (solicitud.hashSesionWeb) {
    if (!previousSesionToken || dependencies.crypto.hashVerificacionToken(previousSesionToken) !== solicitud.hashSesionWeb)
      throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ACCESS);
    return {
      vista: await getSolicitudVista(dependencies, solicitud, previousSesionToken),
      tokenSesion: previousSesionToken,
      venceEn: solicitud.venceEn,
    };
  }
  const newSesion = dependencies.generateSecureToken();
  const currentSolicitud = requireAppliedSolicitud(
    await dependencies.portalStore.exchangeInicioTokenForSesionWeb({ hashTokenInicio, hashSesionWeb: newSesion.hash }),
  );
  return {
    vista: await getSolicitudVista(dependencies, currentSolicitud, newSesion.token),
    tokenSesion: newSesion.token,
    venceEn: currentSolicitud.venceEn,
  };
}

async function cancelSolicitudBySesion(dependencies: PortalVerificacionServiceDeps, sesionToken: string): Promise<PortalVerificacionView> {
  for (let attempt = 0; attempt < PORTAL_CANCELLATION_MAX_ATTEMPTS; attempt++) {
    const solicitud = await requireSolicitudBySesionToken(dependencies, sesionToken);
    if (!SOLICITUD_ACTIVE_STATES.has(solicitud.estado)) throw new PortalVerificacionError(PortalVerificacionErrorCode.CONFLICT);
    const cancellation = { ...solicitud, evento: SolicitudVerificacionEvent.CANCEL };
    let mutation = await dependencies.solicitudStore.applySolicitudTransition(cancellation);
    if (mutation.tipo === VerificacionSolicitudOutcome.EXPIRED)
      mutation = await dependencies.solicitudStore.applySolicitudTransition({
        ...cancellation,
        evento: SolicitudVerificacionEvent.EXPIRE,
      });
    if (mutation.tipo === VerificacionSolicitudOutcome.CONFLICT && attempt + 1 < PORTAL_CANCELLATION_MAX_ATTEMPTS) continue;
    return getSolicitudVista(dependencies, requireAppliedSolicitud(mutation), sesionToken);
  }
  throw new PortalVerificacionError(PortalVerificacionErrorCode.CONFLICT);
}

async function getRejectedDocumentoVista(
  dependencies: PortalVerificacionServiceDeps,
  reservation: SolicitudVerificacion,
  sesionToken: string,
  hasNoSeguro: boolean,
): Promise<PortalVerificacionView> {
  await assertReservaUnchanged(dependencies, sesionToken, reservation);
  if (hasNoSeguro)
    return getSolicitudVista(
      dependencies,
      await transitionSolicitudWithVersion(dependencies, reservation, SolicitudVerificacionEvent.CANCEL),
      sesionToken,
    );
  if (reservation.intentosDocumento >= PORTAL_DOCUMENTO_MAX_ATTEMPTS)
    return getSolicitudVista(
      dependencies,
      await transitionSolicitudWithVersion(dependencies, reservation, SolicitudVerificacionEvent.BLOCK),
      sesionToken,
    );
  return {
    ...(await getSolicitudVista(dependencies, reservation, sesionToken)),
    mensaje: PORTAL_UNREGISTERED_TEXT,
    urlRegistro: dependencies.config.urlRegistro,
  };
}

async function submitDocumentoForCodigo(
  dependencies: PortalVerificacionServiceDeps,
  sesionToken: string,
  submittedDocumento: PortalDocumentoInput,
): Promise<PortalVerificacionView> {
  const solicitud = await requireSolicitudBySesionToken(dependencies, sesionToken);
  assertSolicitudState(solicitud, EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO);
  const numeroDocumento = submittedDocumento.numeroDocumento.trim();
  if (!isValidDocumentoFormat(numeroDocumento) || tipoDocumentoDe(numeroDocumento) !== submittedDocumento.tipoDocumento)
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_INPUT);
  const reservation = await reserveValidationAttempt(dependencies, {
    solicitud,
    counter: PortalValidationCounter.DOCUMENTO,
    limit: PORTAL_DOCUMENTO_MAX_ATTEMPTS,
    event: SolicitudVerificacionEvent.DOCUMENTO_REJECTED,
  });
  const validationResult = await dependencies.validateDocumento(numeroDocumento, submittedDocumento.tipoDocumento);
  if (validationResult.status === ValidateUserStatus.ERROR) throw new PortalVerificacionError(PortalVerificacionErrorCode.UNAVAILABLE);
  if (validationResult.status !== ValidateUserStatus.VALID)
    return getRejectedDocumentoVista(dependencies, reservation, sesionToken, validationResult.status === ValidateUserStatus.NO_INSURANCE);
  const currentSolicitud = await transitionSolicitudWithVersion(dependencies, reservation, SolicitudVerificacionEvent.DOCUMENTO_VALIDATED, {
    tipoDocumento: submittedDocumento.tipoDocumento,
    documentoCifrado: dependencies.custody.encryptDatoProtegido(numeroDocumento, {
      solicitudId: reservation.id,
      tipo: VerificacionProtectedDatoKind.DOCUMENTO,
    }),
    twofaId: validationResult.twofaId,
  });
  return getSolicitudVista(dependencies, currentSolicitud, sesionToken);
}

export function createPortalVerificacionService(dependencies: PortalVerificacionServiceDeps): PortalVerificacionService {
  const codigoService = createPortalCodigoService({
    ...dependencies,
    solicitudes: {
      requireSolicitudBySesionToken: (sesionToken) => requireSolicitudBySesionToken(dependencies, sesionToken),
      assertSolicitudState,
      reserveValidationAttempt: (reservation) => reserveValidationAttempt(dependencies, reservation),
      assertReservaUnchanged: (sesionToken, reservation) => assertReservaUnchanged(dependencies, sesionToken, reservation),
      transitionSolicitudWithVersion: (solicitud, event, changes) =>
        transitionSolicitudWithVersion(dependencies, solicitud, event, changes),
      getSolicitudVista: (solicitud, sesionToken) => getSolicitudVista(dependencies, solicitud, sesionToken),
    },
  });
  return {
    exchangeInicioTokenForSesion: (inicioToken, previousSesionToken) =>
      exchangeInicioTokenForSesion(dependencies, inicioToken, previousSesionToken),
    getSesionVista: async (sesionToken) =>
      getSolicitudVista(dependencies, await requireSolicitudBySesionToken(dependencies, sesionToken), sesionToken),
    submitDocumentoForCodigo: (sesionToken, documento) => submitDocumentoForCodigo(dependencies, sesionToken, documento),
    verifyCodigoIdentidad: codigoService.verifyCodigoIdentidad,
    resendCodigoIdentidad: codigoService.resendCodigoIdentidad,
    cancelSolicitudBySesion: (sesionToken) => cancelSolicitudBySesion(dependencies, sesionToken),
  };
}
