import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacionChanges } from "@/lib/types/verificacion/solicitud-verificacion.types";

export const VERIFICACION_INVALIDATED_STATES: ReadonlySet<EstadoSolicitudVerificacion> = new Set([
  EstadoSolicitudVerificacion.CANCELADA,
  EstadoSolicitudVerificacion.VENCIDA,
  EstadoSolicitudVerificacion.REEMPLAZADA,
  EstadoSolicitudVerificacion.BLOQUEADA,
]);

export const VERIFICACION_EFFECTIVE_CANCELLATION_OUTCOMES: ReadonlySet<VerificacionSolicitudOutcome> = new Set([
  VerificacionSolicitudOutcome.APPLIED,
  VerificacionSolicitudOutcome.NOT_FOUND,
  VerificacionSolicitudOutcome.EXPIRED,
]);

export const SOLICITUD_ACTIVE_STATES: ReadonlySet<EstadoSolicitudVerificacion> = new Set([
  EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
  EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
  EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
]);

export const SOLICITUD_BINDABLE_STATES: ReadonlySet<EstadoSolicitudVerificacion> = new Set([
  EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
  EstadoSolicitudVerificacion.COMPLETADA,
]);

export const SOLICITUD_EMPTY_CUSTODY: Readonly<SolicitudVerificacionChanges> = {
  twofaId: null,
  tipoDocumento: null,
  documentoCifrado: null,
  bearerCifrado: null,
  credencialVenceEn: null,
  hashNonceVinculo: null,
  nonceVinculoCifrado: null,
  venceVinculoEn: null,
};
