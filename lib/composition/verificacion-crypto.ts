import { findWebVerificacionEncryptionKey } from "@/lib/config/verificacion-web";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { createVerificacionCryptoProvider } from "@/lib/security/verificacion-crypto";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
let resolved = false;
let provider: VerificacionCryptoProvider | undefined;
export function findVerificacionCryptoProvider(): VerificacionCryptoProvider | undefined {
  if (!resolved) {
    resolved = true;
    const masterKey = findWebVerificacionEncryptionKey();
    provider = masterKey ? createVerificacionCryptoProvider({ masterKey }) : undefined;
  }
  return provider;
}
export function requireVerificacionCryptoProvider(): VerificacionCryptoProvider {
  const currentProvider = findVerificacionCryptoProvider();
  if (!currentProvider) throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.MISSING_KEY);
  return currentProvider;
}
