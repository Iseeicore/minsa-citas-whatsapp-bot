import { PORTAL_WHATSAPP_PHONE_PATTERN, VERIFICACION_VINCULO_PREFIX } from "@/lib/constants/regex/verificacion";
import { VERIFICACION_WHATSAPP_TEXT_QUERY } from "@/lib/constants/verificacion/enlace";
import { PORTAL_WHATSAPP_URL } from "@/lib/constants/verificacion/portal";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import type {
  PortalVerificacionView,
  RetornoPortalService,
  RetornoPortalServiceDeps,
} from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { maskDocumento } from "@/lib/utils/mask-documento";

function requireVerifiedRetornoNonce(dependencies: RetornoPortalServiceDeps, solicitud: SolicitudVerificacion): string {
  const nowMs = dependencies.now().getTime();
  if (!solicitud.nonceVinculoCifrado || !solicitud.venceVinculoEn || !solicitud.credencialVenceEn)
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ACCESS);
  if (solicitud.venceVinculoEn.getTime() <= nowMs || solicitud.credencialVenceEn.getTime() <= nowMs)
    throw new PortalVerificacionError(PortalVerificacionErrorCode.EXPIRED);
  const nonce = dependencies.custody.decryptDatoProtegido(solicitud.nonceVinculoCifrado, {
    solicitudId: solicitud.id,
    tipo: VerificacionProtectedDatoKind.VINCULO_NONCE,
  });
  if (dependencies.crypto.hashVerificacionToken(nonce) !== solicitud.hashNonceVinculo)
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ACCESS);
  return nonce;
}

async function createRetornoForChatBinding(
  dependencies: RetornoPortalServiceDeps,
  solicitud: SolicitudVerificacion,
): Promise<Pick<PortalVerificacionView, "urlWhatsapp" | "numeroWhatsappEnmascarado">> {
  const nonce = requireVerifiedRetornoNonce(dependencies, solicitud);
  const whatsappPhone = (await dependencies.numeroWhatsappStore.findNumeroByWhatsappEmisor(solicitud.waId))?.trim();
  const urlWhatsapp = `${PORTAL_WHATSAPP_URL}${dependencies.config.telefonoWhatsapp}${VERIFICACION_WHATSAPP_TEXT_QUERY}${encodeURIComponent(`${VERIFICACION_VINCULO_PREFIX}${nonce}`)}`;
  if (!whatsappPhone) return { urlWhatsapp };
  if (!PORTAL_WHATSAPP_PHONE_PATTERN.test(whatsappPhone)) return { urlWhatsapp };
  return { urlWhatsapp, numeroWhatsappEnmascarado: maskDocumento(whatsappPhone) };
}

export function createRetornoPortalService(dependencies: RetornoPortalServiceDeps): RetornoPortalService {
  return { createRetornoForChatBinding: (solicitud) => createRetornoForChatBinding(dependencies, solicitud) };
}
