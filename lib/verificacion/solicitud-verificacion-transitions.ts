import { SOLICITUD_ACTIVE_STATES, SOLICITUD_EMPTY_CUSTODY } from "@/lib/constants/verificacion/solicitud";
import { SOLICITUD_VERIFICACION_TRANSITIONS } from "@/lib/constants/verificacion/transiciones-solicitud";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import type { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import type { SolicitudVerificacionChanges } from "@/lib/types/verificacion/solicitud-verificacion.types";
export function getSolicitudStateAfterEvent(
  currentState: EstadoSolicitudVerificacion,
  receivedEvent: SolicitudVerificacionEvent,
): EstadoSolicitudVerificacion | undefined {
  if (!Object.hasOwn(SOLICITUD_VERIFICACION_TRANSITIONS, currentState)) return undefined;
  return SOLICITUD_VERIFICACION_TRANSITIONS[currentState].get(receivedEvent);
}

export function getSolicitudCustodiaChanges(
  solicitudChanges: SolicitudVerificacionChanges | undefined,
  targetState: EstadoSolicitudVerificacion,
): SolicitudVerificacionChanges {
  if (!SOLICITUD_ACTIVE_STATES.has(targetState)) return { ...solicitudChanges, ...SOLICITUD_EMPTY_CUSTODY };
  if (targetState === EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO) return { ...solicitudChanges, twofaId: null };
  return { ...solicitudChanges };
}
