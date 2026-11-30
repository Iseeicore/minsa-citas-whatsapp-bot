import type { VerificacionCustody } from "@/lib/types/verificacion/verificacion-crypto.types";

export type VerificacionEntropySource = (cantidadBytes: number) => Uint8Array;
export type SecureVerificacionToken = { token: string; hash: string };

export interface VerificacionCryptoProvider extends VerificacionCustody {
  generateSecureToken(): SecureVerificacionToken;
  hashVerificacionToken(tokenSeguro: string): string;
  hashEmisor(identificadorEmisor: string): string;
  createSesionCsrf(tokenSesion: string): string;
  isSesionCsrfValid(tokenSesion: string, tokenCsrf: string): boolean;
  areSecretsEqual(secretoEsperado: string, secretoPresentado: string): boolean;
}
