import { SessionState } from "@/lib/enums/session-state";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import { InvalidSolicitudVerificacionError } from "@/lib/errors/invalid-solicitud-verificacion-error";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { isEnumMember } from "@/lib/utils/type-guards";
import type { SolicitudVerificacion as FilaSolicitudVerificacion } from "@prisma/client";
export function toSolicitudVerificacion(solicitudRow: FilaSolicitudVerificacion): SolicitudVerificacion {
  if (
    !isEnumMember(EstadoSolicitudVerificacion, solicitudRow.estado) ||
    !isEnumMember(PropositoVerificacion, solicitudRow.proposito) ||
    !isEnumMember(SessionState, solicitudRow.estadoReanudacion) ||
    (solicitudRow.tipoDocumento !== null && !isEnumMember(TipoDocumento, solicitudRow.tipoDocumento))
  )
    throw new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.RECORD_FORMAT);
  return {
    ...solicitudRow,
    estado: solicitudRow.estado,
    proposito: solicitudRow.proposito,
    estadoReanudacion: solicitudRow.estadoReanudacion,
    tipoDocumento: solicitudRow.tipoDocumento,
  };
}
