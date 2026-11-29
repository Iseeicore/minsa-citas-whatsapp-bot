import { requireVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { createVerificacionStoreDependencies, getVerificacionNow } from "@/lib/composition/verificacion-dependencies";
import { getWebVerificacionEmissionConfig } from "@/lib/config/verificacion-web";
import { randomUuid } from "@/lib/utils/random-uuid";
import type { VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createVerificacionWebService } from "@/lib/verificacion/verificacion-web-service";

let verificacionService: VerificacionWebService | undefined;

export function getVerificacionWebService(): VerificacionWebService {
  const storeDependencies = createVerificacionStoreDependencies();
  verificacionService ??= createVerificacionWebService({
    solicitudStore: createPrismaSolicitudVerificacionStore(storeDependencies),
    limitStore: createPrismaLimiteVerificacionStore(storeDependencies),
    getConfig: getWebVerificacionEmissionConfig,
    now: getVerificacionNow,
    createId: randomUuid,
    createToken: () => requireVerificacionCryptoProvider().generateSecureToken(),
  });
  return verificacionService;
}
