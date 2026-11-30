import { VERIFICACION_LINK_TTL_MS, VERIFICACION_MAX_ISSUES_PER_WINDOW } from "@/lib/constants/limits/verificacion";
import { VERIFICACION_START_PARAMETER, VERIFICACION_START_PATH } from "@/lib/constants/verificacion/enlace";
import { VERIFICACION_EFFECTIVE_CANCELLATION_OUTCOMES, VERIFICACION_INVALIDATED_STATES } from "@/lib/constants/verificacion/solicitud";
import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacion, SolicitudVerificacionTransition } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type {
  SolicitudVerificacionReference,
  VerificacionEmissionRequest,
  VerificacionEmissionResult,
  VerificacionWebService,
  VerificacionWebServiceDependencies,
} from "@/lib/types/verificacion/verificacion-web-service.types";

async function issueVerificacionLink(
  dependencies: VerificacionWebServiceDependencies,
  emissionRequest: VerificacionEmissionRequest,
): Promise<VerificacionEmissionResult> {
  const configuration = dependencies.getConfig();
  if (!configuration) return { tipo: VerificacionEmissionOutcome.UNAVAILABLE };
  const reservation = await dependencies.limitStore.reserveVerificacionAttempt({
    ambito: AmbitoLimiteVerificacion.EMISION,
    clave: emissionRequest.waId,
    limite: VERIFICACION_MAX_ISSUES_PER_WINDOW,
    ventanaMs: VERIFICACION_LINK_TTL_MS,
  });
  if (!reservation.permitido) return { tipo: VerificacionEmissionOutcome.UNAVAILABLE };
  const { token, hash } = dependencies.createToken();
  const url = new URL(VERIFICACION_START_PATH, configuration.urlPublica);
  url.searchParams.set(VERIFICACION_START_PARAMETER, token);
  const solicitud = await dependencies.solicitudStore.createSolicitudVerificacion({
    waId: emissionRequest.waId,
    proposito: emissionRequest.proposito,
    estadoReanudacion: emissionRequest.estadoReanudacion,
    id: dependencies.createId(),
    operacionId: emissionRequest.operacionId ?? dependencies.createId(),
    hashTokenInicio: hash,
    venceEn: new Date(dependencies.now().getTime() + VERIFICACION_LINK_TTL_MS),
  });
  return {
    tipo: VerificacionEmissionOutcome.ISSUED,
    solicitudId: solicitud.id,
    operacionId: solicitud.operacionId,
    proposito: solicitud.proposito,
    generacion: solicitud.generacion,
    venceEn: solicitud.venceEn,
    url: url.toString(),
  };
}

function isSolicitudOwnedByReference(
  solicitud: SolicitudVerificacion | undefined,
  solicitudReference: SolicitudVerificacionReference,
): solicitud is SolicitudVerificacion {
  if (!solicitud) return false;
  return (
    solicitud.id === solicitudReference.solicitudId &&
    solicitud.waId === solicitudReference.waId &&
    solicitud.proposito === solicitudReference.proposito
  );
}

async function cancelVerificacionRequest(
  dependencies: VerificacionWebServiceDependencies,
  solicitudReference: SolicitudVerificacionReference,
): Promise<VerificacionSolicitudOutcome> {
  const solicitud = await dependencies.solicitudStore.findSolicitudById(solicitudReference.solicitudId);
  if (!isSolicitudOwnedByReference(solicitud, solicitudReference)) return VerificacionSolicitudOutcome.APPLIED;
  if (solicitud.operacionId !== solicitudReference.operacionId || solicitud.generacion !== solicitudReference.generacion)
    return VerificacionSolicitudOutcome.CONFLICT;
  if (VERIFICACION_INVALIDATED_STATES.has(solicitud.estado)) return VerificacionSolicitudOutcome.APPLIED;
  if (solicitud.estado === EstadoSolicitudVerificacion.COMPLETADA) return VerificacionSolicitudOutcome.NOT_ALLOWED;
  const transition: SolicitudVerificacionTransition = {
    id: solicitud.id,
    waId: solicitud.waId,
    proposito: solicitud.proposito,
    operacionId: solicitud.operacionId,
    generacion: solicitud.generacion,
    estado: solicitud.estado,
    versionFila: solicitud.versionFila,
    evento: SolicitudVerificacionEvent.CANCEL,
  };
  let transitionOutcome = await dependencies.solicitudStore.applySolicitudTransition(transition);
  if (transitionOutcome.tipo === VerificacionSolicitudOutcome.EXPIRED)
    transitionOutcome = await dependencies.solicitudStore.applySolicitudTransition({
      ...transition,
      evento: SolicitudVerificacionEvent.EXPIRE,
    });
  return VERIFICACION_EFFECTIVE_CANCELLATION_OUTCOMES.has(transitionOutcome.tipo)
    ? VerificacionSolicitudOutcome.APPLIED
    : transitionOutcome.tipo;
}

async function purgeCompletedVerificacionCustody(
  dependencies: VerificacionWebServiceDependencies,
  solicitudReference: SolicitudVerificacionReference,
): Promise<VerificacionSolicitudOutcome> {
  const solicitud = await dependencies.solicitudStore.findSolicitudById(solicitudReference.solicitudId);
  if (!solicitud) return VerificacionSolicitudOutcome.APPLIED;
  if (!isSolicitudOwnedByReference(solicitud, solicitudReference)) return VerificacionSolicitudOutcome.NOT_FOUND;
  if (solicitud.operacionId !== solicitudReference.operacionId || solicitud.generacion !== solicitudReference.generacion)
    return VerificacionSolicitudOutcome.CONFLICT;
  if (solicitud.estado !== EstadoSolicitudVerificacion.COMPLETADA) return VerificacionSolicitudOutcome.NOT_ALLOWED;
  if (solicitud.custodiaPurgadaEn !== null) return VerificacionSolicitudOutcome.APPLIED;
  return (await dependencies.solicitudStore.purgeSolicitudCustodia(solicitud)).tipo;
}

export function createVerificacionWebService(dependencies: VerificacionWebServiceDependencies): VerificacionWebService {
  return {
    issueVerificacionLink: (emissionRequest: VerificacionEmissionRequest) => issueVerificacionLink(dependencies, emissionRequest),
    cancelVerificacionRequest: (solicitudReference: SolicitudVerificacionReference) =>
      cancelVerificacionRequest(dependencies, solicitudReference),
    purgeCompletedVerificacionCustody: (solicitudReference: SolicitudVerificacionReference) =>
      purgeCompletedVerificacionCustody(dependencies, solicitudReference),
  };
}
