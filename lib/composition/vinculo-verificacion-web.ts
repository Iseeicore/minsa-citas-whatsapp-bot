import { findVerificacionCryptoProvider, requireVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { createVerificacionStoreDependencies } from "@/lib/composition/verificacion-dependencies";
import { getDniVerificadoStore } from "@/lib/composition/stores";
import type { VinculoVerificacionService } from "@/lib/types/verificacion/vinculo-verificacion-service.types";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";
import { createVinculoVerificacionService } from "@/lib/verificacion/vinculo-verificacion-service";
import { createPrismaVinculoVerificacionStore } from "@/lib/verificacion/vinculo-verificacion-store";

let vinculoService: VinculoVerificacionService | undefined;

export function getVinculoVerificacionService(): VinculoVerificacionService {
  const storeDependencies = createVerificacionStoreDependencies();
  vinculoService ??= createVinculoVerificacionService({
    vinculoStore: createPrismaVinculoVerificacionStore(storeDependencies),
    dniStore: getDniVerificadoStore(),
    limitStore: createPrismaLimiteVerificacionStore(storeDependencies),
    getCustody: findVerificacionCryptoProvider,
    hashToken: (token: string) => requireVerificacionCryptoProvider().hashVerificacionToken(token),
  });
  return vinculoService;
}
