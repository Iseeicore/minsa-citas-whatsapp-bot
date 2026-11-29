import { createVerificacionCryptoProvider } from "@/lib/security/verificacion-crypto";
import type { VerificacionCryptoProvider, VerificacionEntropySource } from "@/lib/types/verificacion/verificacion-crypto-provider.types";

export function createVerificacionCryptoFixture(
  masterKey: Uint8Array = Buffer.alloc(32, 9),
  generateBytes?: VerificacionEntropySource,
): VerificacionCryptoProvider {
  return createVerificacionCryptoProvider({ masterKey, generateBytes });
}

export function generateVerificacionTokenFixture(generateBytes?: VerificacionEntropySource) {
  return createVerificacionCryptoFixture(Buffer.alloc(32, 9), generateBytes).generateSecureToken();
}
