import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";

export const PORTAL_QUERY_LIMIT_PREFIX = "consulta:";
export const PORTAL_LIMIT_SCOPES: Readonly<
  Record<Exclude<PortalVerificacionOperation, PortalVerificacionOperation.CANCEL>, AmbitoLimiteVerificacion>
> = {
  [PortalVerificacionOperation.SESSION]: AmbitoLimiteVerificacion.CANJE,
  [PortalVerificacionOperation.DOCUMENTO]: AmbitoLimiteVerificacion.DOCUMENTO,
  [PortalVerificacionOperation.CODIGO]: AmbitoLimiteVerificacion.CODIGO,
  [PortalVerificacionOperation.RESEND]: AmbitoLimiteVerificacion.REENVIO,
};
