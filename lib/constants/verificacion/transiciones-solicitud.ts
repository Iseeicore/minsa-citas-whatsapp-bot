import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";

const SOLICITUD_CLOSING_TRANSITIONS: ReadonlyMap<SolicitudVerificacionEvent, EstadoSolicitudVerificacion> = new Map([
  [SolicitudVerificacionEvent.CANCEL, EstadoSolicitudVerificacion.CANCELADA],
  [SolicitudVerificacionEvent.EXPIRE, EstadoSolicitudVerificacion.VENCIDA],
  [SolicitudVerificacionEvent.REPLACE, EstadoSolicitudVerificacion.REEMPLAZADA],
]);
const SOLICITUD_EMPTY_TRANSITIONS: ReadonlyMap<SolicitudVerificacionEvent, EstadoSolicitudVerificacion> = new Map();

export const SOLICITUD_VERIFICACION_TRANSITIONS: Readonly<
  Record<EstadoSolicitudVerificacion, ReadonlyMap<SolicitudVerificacionEvent, EstadoSolicitudVerificacion>>
> = {
  [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO]: new Map([
    ...SOLICITUD_CLOSING_TRANSITIONS,
    [SolicitudVerificacionEvent.DOCUMENTO_VALIDATED, EstadoSolicitudVerificacion.ESPERANDO_CODIGO],
    [SolicitudVerificacionEvent.DOCUMENTO_REJECTED, EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO],
    [SolicitudVerificacionEvent.BLOCK, EstadoSolicitudVerificacion.BLOQUEADA],
  ]),
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO]: new Map([
    ...SOLICITUD_CLOSING_TRANSITIONS,
    [SolicitudVerificacionEvent.CODIGO_RESENT, EstadoSolicitudVerificacion.ESPERANDO_CODIGO],
    [SolicitudVerificacionEvent.CODIGO_REJECTED, EstadoSolicitudVerificacion.ESPERANDO_CODIGO],
    [SolicitudVerificacionEvent.CODIGO_VERIFIED, EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO],
    [SolicitudVerificacionEvent.BLOCK, EstadoSolicitudVerificacion.BLOQUEADA],
  ]),
  [EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO]: SOLICITUD_CLOSING_TRANSITIONS,
  [EstadoSolicitudVerificacion.COMPLETADA]: SOLICITUD_EMPTY_TRANSITIONS,
  [EstadoSolicitudVerificacion.CANCELADA]: SOLICITUD_EMPTY_TRANSITIONS,
  [EstadoSolicitudVerificacion.VENCIDA]: SOLICITUD_EMPTY_TRANSITIONS,
  [EstadoSolicitudVerificacion.REEMPLAZADA]: SOLICITUD_EMPTY_TRANSITIONS,
  [EstadoSolicitudVerificacion.BLOQUEADA]: SOLICITUD_EMPTY_TRANSITIONS,
};
