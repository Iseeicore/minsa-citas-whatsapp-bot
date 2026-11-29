import type { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";

export type SolicitudVerificacionSnapshot = { estado: EstadoSolicitudVerificacion; coincide: boolean; vencida: boolean };
export type ActiveSolicitudVerificacion = SolicitudVerificacion & { vencida: boolean };
export type VinculoVerificacionSnapshot = SolicitudVerificacion & { vencida: boolean; nonceCoincide: boolean; esUltimaGeneracion: boolean };
