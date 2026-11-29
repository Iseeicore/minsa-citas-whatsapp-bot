import { findVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { createVerificacionStoreDependencies, getVerificacionNow } from "@/lib/composition/verificacion-dependencies";
import { isVerificacionWebEnabled } from "@/lib/config/features";
import { getPortalVerificacionConfig } from "@/lib/config/verificacion-web";
import { PORTAL_ACCESS_LIMIT, PORTAL_LIMIT_WINDOW_MS, PORTAL_MINSA_TIMEOUT_MS } from "@/lib/constants/limits/portal-verificacion";
import { isDatabaseEnabled } from "@/lib/db/persistence";
import { createPortalVerificacionHttp, createPortalVerificacionResponder } from "@/lib/http/portal-verificacion";
import { validateUser, verifyCode } from "@/lib/integrations/minsa/identity";
import { createPortalVerificacionGuard } from "@/lib/security/portal-verificacion-guard";
import type { PortalVerificacionHttp } from "@/lib/types/verificacion/portal/portal-http.types";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";
import { createPrismaNumeroWhatsappStore } from "@/lib/verificacion/numero-whatsapp-store";
import { createPortalVerificacionService } from "@/lib/verificacion/portal-verificacion-service";
import { createPrismaPortalVerificacionStore } from "@/lib/verificacion/portal-verificacion-store";
import { createRetornoPortalService } from "@/lib/verificacion/retorno-portal-service";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";

function getPortalVerificacionHttp(): PortalVerificacionHttp | undefined {
  const config = getPortalVerificacionConfig();
  const crypto = findVerificacionCryptoProvider();
  if (!config || !crypto) return undefined;
  const isEnabled = () => isVerificacionWebEnabled() && isDatabaseEnabled();
  const storeDependencies = createVerificacionStoreDependencies(crypto);
  const solicitudStore = createPrismaSolicitudVerificacionStore(storeDependencies);
  const portalStore = createPrismaPortalVerificacionStore(storeDependencies);
  const numeroWhatsappStore = createPrismaNumeroWhatsappStore(storeDependencies);
  const retornoService = createRetornoPortalService({ custody: crypto, crypto, numeroWhatsappStore, config, now: getVerificacionNow });
  const service = createPortalVerificacionService({
    config,
    isEnabled,
    now: getVerificacionNow,
    crypto,
    solicitudStore,
    portalStore,
    retornoService,
    custody: crypto,
    generateSecureToken: () => crypto.generateSecureToken(),
    validateDocumento: (numeroDocumento, tipoDocumento) =>
      validateUser(numeroDocumento, tipoDocumento, AbortSignal.timeout(PORTAL_MINSA_TIMEOUT_MS)),
    verifyCodigo: (twofaId, codigo) => verifyCode(twofaId, codigo, AbortSignal.timeout(PORTAL_MINSA_TIMEOUT_MS)),
  });
  const limitStore = createPrismaLimiteVerificacionStore(storeDependencies);
  return createPortalVerificacionHttp({
    config,
    isEnabled,
    now: getVerificacionNow,
    service,
    crypto,
    security: createPortalVerificacionGuard({ origin: config.origen, crypto }),
    reserveLimit: (scope, accessHash) =>
      limitStore.reserveVerificacionAttempt({
        ambito: scope,
        clave: accessHash,
        limite: PORTAL_ACCESS_LIMIT,
        ventanaMs: PORTAL_LIMIT_WINDOW_MS,
      }),
  });
}

const responder = createPortalVerificacionResponder({ findHttp: getPortalVerificacionHttp, now: getVerificacionNow });
export const getPortalSesionResponse = responder.getSesion;
export const postPortalOperacionResponse = responder.postOperacion;
