import { requireVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { getPersistenciaExecutor } from "@/lib/composition/persistencia";
import { prisma } from "@/lib/db/prisma";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";

export const getVerificacionNow = () => new Date();

export function createVerificacionStoreDependencies(cryptoProvider?: Pick<VerificacionCryptoProvider, "hashEmisor">) {
  return {
    client: prisma,
    executor: getPersistenciaExecutor(),
    hashEmisor: (sender: string) => (cryptoProvider ?? requireVerificacionCryptoProvider()).hashEmisor(sender),
  };
}
