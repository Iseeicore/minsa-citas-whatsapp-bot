import {
  PORTAL_CODIGO_TEXT,
  PORTAL_DOCUMENTO_TEXT,
  PORTAL_FINISHED_TEXT,
  PORTAL_VINCULO_TEXT,
} from "@/lib/constants/textos/portal-servicio";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { PortalVerificacionView, PortalVistaContext } from "@/lib/types/verificacion/portal/portal-verificacion.types";

const finishedView = { paso: PortalVerificacionStep.FINISHED, mensaje: PORTAL_FINISHED_TEXT } as const;
const PORTAL_VIEW_BY_STATE: Readonly<Record<EstadoSolicitudVerificacion, PortalVerificacionView>> = {
  [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO]: { paso: PortalVerificacionStep.DOCUMENTO, mensaje: PORTAL_DOCUMENTO_TEXT },
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO]: { paso: PortalVerificacionStep.CODIGO, mensaje: PORTAL_CODIGO_TEXT },
  [EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO]: { paso: PortalVerificacionStep.VINCULO, mensaje: PORTAL_VINCULO_TEXT },
  [EstadoSolicitudVerificacion.COMPLETADA]: finishedView,
  [EstadoSolicitudVerificacion.CANCELADA]: finishedView,
  [EstadoSolicitudVerificacion.VENCIDA]: finishedView,
  [EstadoSolicitudVerificacion.REEMPLAZADA]: finishedView,
  [EstadoSolicitudVerificacion.BLOQUEADA]: finishedView,
};

export function mapPortalVerificacionView({ solicitud, csrf, retorno, puedeReenviar }: PortalVistaContext): PortalVerificacionView {
  const currentView = PORTAL_VIEW_BY_STATE[solicitud.estado];
  if (currentView.paso === PortalVerificacionStep.FINISHED) return currentView;
  if (currentView.paso === PortalVerificacionStep.CODIGO) return { ...currentView, csrf, puedeReenviar };
  return { ...currentView, csrf, ...retorno };
}
