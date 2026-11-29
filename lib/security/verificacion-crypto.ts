import {
  VERIFICACION_IV_BYTES,
  VERIFICACION_KEY_BYTES,
  VERIFICACION_MAX_PROTECTED_BYTES,
  VERIFICACION_MAX_WHATSAPP_ENTRADA_BYTES,
  VERIFICACION_TOKEN_BYTES,
} from "@/lib/constants/limits/verificacion";
import { VERIFICACION_TOKEN_PATTERN } from "@/lib/constants/regex/verificacion";
import {
  VERIFICACION_ADDITIONAL_DATA_SCOPE,
  VERIFICACION_CSRF_SEPARATOR,
  VERIFICACION_DERIVATION_SALT,
  VERIFICACION_ENCRYPTION_ALGORITHM,
  VERIFICACION_ENVELOPE_SEPARATOR,
  VERIFICACION_ENVELOPE_VERSION,
  VERIFICACION_HASH_ALGORITHM,
  VERIFICACION_HASH_ENCODING,
  VERIFICACION_TEXT_ENCODING,
  VERIFICACION_TOKEN_ENCODING,
} from "@/lib/constants/verificacion/crypto";
import { PORTAL_CSRF_SCOPE } from "@/lib/constants/verificacion/portal";
import { mapErrorCause } from "@/lib/db/error-cause";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionKeyPurpose } from "@/lib/enums/verificacion/verificacion-key-purpose";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import type { DatoProtegidoContext } from "@/lib/types/verificacion/verificacion-crypto.types";
import type {
  SecureVerificacionToken,
  VerificacionCryptoProvider,
  VerificacionEntropySource,
} from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import { isEnumMember, isString } from "@/lib/utils/type-guards";
import { verificacionEncryptedEnvelopeSchema, whatsappEncryptedEntradaSchema } from "@/lib/verificacion/verificacion-envelope-dto";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

type VerificacionCryptoState = {
  custodyKey: Buffer;
  csrfKey: Buffer;
  emisorKey: Buffer;
  generateBytes: VerificacionEntropySource;
};

type VerificacionCryptoOptions = {
  masterKey: Uint8Array | undefined;
  generateBytes?: VerificacionEntropySource;
};

export function generateCspNonce(): string {
  return randomBytes(VERIFICACION_TOKEN_BYTES).toString(VERIFICACION_TOKEN_ENCODING);
}

export function hashVerificacionToken(secureToken: string): string {
  if (!VERIFICACION_TOKEN_PATTERN.test(secureToken)) throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.TOKEN_FORMAT);
  const tokenBytes = Buffer.from(secureToken, VERIFICACION_TOKEN_ENCODING);
  if (tokenBytes.length !== VERIFICACION_TOKEN_BYTES || tokenBytes.toString(VERIFICACION_TOKEN_ENCODING) !== secureToken)
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.TOKEN_FORMAT);
  return createHash(VERIFICACION_HASH_ALGORITHM).update(secureToken).digest(VERIFICACION_HASH_ENCODING);
}

export function areSecretsEqual(expectedSecret: string, presentedSecret: string): boolean {
  const expectedHash = createHash(VERIFICACION_HASH_ALGORITHM).update(expectedSecret).digest();
  const presentedHash = createHash(VERIFICACION_HASH_ALGORITHM).update(presentedSecret).digest();
  return timingSafeEqual(expectedHash, presentedHash);
}

function deriveVerificacionSubkey(masterKey: Uint8Array, purpose: VerificacionKeyPurpose): Buffer {
  return Buffer.from(hkdfSync(VERIFICACION_HASH_ALGORITHM, masterKey, VERIFICACION_DERIVATION_SALT, purpose, VERIFICACION_KEY_BYTES));
}

function getSecureRandomBytes(state: VerificacionCryptoState, byteCount: number): Buffer {
  try {
    const generatedBytes = state.generateBytes(byteCount);
    if (!(generatedBytes instanceof Uint8Array) || generatedBytes.byteLength !== byteCount)
      throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.ENTROPY);
    return Buffer.from(generatedBytes);
  } catch (error) {
    if (error instanceof InvalidVerificacionCryptoError && error.code === VerificacionCryptoErrorCode.ENTROPY) throw error;
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.ENTROPY, mapErrorCause(error));
  }
}

function generateSecureToken(state: VerificacionCryptoState): SecureVerificacionToken {
  const token = getSecureRandomBytes(state, VERIFICACION_TOKEN_BYTES).toString(VERIFICACION_TOKEN_ENCODING);
  return { token, hash: hashVerificacionToken(token) };
}

function hashEmisor(state: VerificacionCryptoState, emisorId: string): string {
  return createHmac(VERIFICACION_HASH_ALGORITHM, state.emisorKey).update(emisorId).digest(VERIFICACION_HASH_ENCODING);
}

function createSesionCsrf(state: VerificacionCryptoState, tokenSesion: string): string {
  hashVerificacionToken(tokenSesion);
  return createHmac(VERIFICACION_HASH_ALGORITHM, state.csrfKey)
    .update(`${PORTAL_CSRF_SCOPE}${VERIFICACION_CSRF_SEPARATOR}${tokenSesion}`)
    .digest(VERIFICACION_TOKEN_ENCODING);
}

function isSesionCsrfValid(state: VerificacionCryptoState, tokenSesion: string, tokenCsrf: string): boolean {
  try {
    hashVerificacionToken(tokenCsrf);
    const expectedCsrf = createSesionCsrf(state, tokenSesion);
    return timingSafeEqual(Buffer.from(expectedCsrf), Buffer.from(tokenCsrf));
  } catch (error) {
    if (error instanceof InvalidVerificacionCryptoError && error.code === VerificacionCryptoErrorCode.TOKEN_FORMAT) return false;
    throw error;
  }
}

function createDatoAssociatedData(datoContext: DatoProtegidoContext): Buffer {
  if (
    !datoContext ||
    !isString(datoContext.solicitudId) ||
    !datoContext.solicitudId.trim() ||
    !isEnumMember(VerificacionProtectedDatoKind, datoContext.tipo)
  )
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.INVALID_CONTEXT);
  return Buffer.from(JSON.stringify([VERIFICACION_ADDITIONAL_DATA_SCOPE, datoContext.solicitudId, datoContext.tipo]));
}

function encryptDatoProtegido(state: VerificacionCryptoState, protectedDato: string, datoContext: DatoProtegidoContext): string {
  const associatedData = createDatoAssociatedData(datoContext);
  const byteLimit =
    datoContext.tipo === VerificacionProtectedDatoKind.WHATSAPP_ENTRADA
      ? VERIFICACION_MAX_WHATSAPP_ENTRADA_BYTES
      : VERIFICACION_MAX_PROTECTED_BYTES;
  if (!isString(protectedDato) || !protectedDato || Buffer.byteLength(protectedDato) > byteLimit)
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.INVALID_DATO);
  const initializationVector = getSecureRandomBytes(state, VERIFICACION_IV_BYTES);
  try {
    const cipher = createCipheriv(VERIFICACION_ENCRYPTION_ALGORITHM, state.custodyKey, initializationVector);
    cipher.setAAD(associatedData);
    const ciphertext = Buffer.concat([cipher.update(protectedDato, VERIFICACION_TEXT_ENCODING), cipher.final()]);
    return [
      VERIFICACION_ENVELOPE_VERSION,
      initializationVector.toString(VERIFICACION_TOKEN_ENCODING),
      ciphertext.toString(VERIFICACION_TOKEN_ENCODING),
      cipher.getAuthTag().toString(VERIFICACION_TOKEN_ENCODING),
    ].join(VERIFICACION_ENVELOPE_SEPARATOR);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) throw error;
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.ENCRYPTION, mapErrorCause(error));
  }
}

function decryptDatoProtegido(state: VerificacionCryptoState, encryptedEnvelope: string, datoContext: DatoProtegidoContext): string {
  const associatedData = createDatoAssociatedData(datoContext);
  const envelopeSchema =
    datoContext.tipo === VerificacionProtectedDatoKind.WHATSAPP_ENTRADA
      ? whatsappEncryptedEntradaSchema
      : verificacionEncryptedEnvelopeSchema;
  const validatedEnvelope = envelopeSchema.safeParse(encryptedEnvelope);
  if (!validatedEnvelope.success)
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.ENVELOPE_FORMAT, mapErrorCause(validatedEnvelope.error));
  const { vector, contenido, etiqueta } = validatedEnvelope.data;
  try {
    const decipher = createDecipheriv(VERIFICACION_ENCRYPTION_ALGORITHM, state.custodyKey, vector);
    decipher.setAAD(associatedData);
    decipher.setAuthTag(etiqueta);
    return Buffer.concat([decipher.update(contenido), decipher.final()]).toString(VERIFICACION_TEXT_ENCODING);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) throw error;
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.AUTHENTICATION, mapErrorCause(error));
  }
}

export function createVerificacionCryptoProvider({
  masterKey,
  generateBytes = randomBytes,
}: VerificacionCryptoOptions): VerificacionCryptoProvider {
  if (!masterKey) throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.MISSING_KEY);
  if (!(masterKey instanceof Uint8Array) || masterKey.byteLength !== VERIFICACION_KEY_BYTES)
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.INVALID_KEY);
  const state: VerificacionCryptoState = {
    custodyKey: deriveVerificacionSubkey(masterKey, VerificacionKeyPurpose.CUSTODY),
    csrfKey: deriveVerificacionSubkey(masterKey, VerificacionKeyPurpose.CSRF),
    emisorKey: deriveVerificacionSubkey(masterKey, VerificacionKeyPurpose.EMISOR_HASHES),
    generateBytes,
  };
  return {
    generateSecureToken: () => generateSecureToken(state),
    hashVerificacionToken,
    hashEmisor: (emisorId) => hashEmisor(state, emisorId),
    createSesionCsrf: (tokenSesion) => createSesionCsrf(state, tokenSesion),
    isSesionCsrfValid: (tokenSesion, tokenCsrf) => isSesionCsrfValid(state, tokenSesion, tokenCsrf),
    areSecretsEqual,
    encryptDatoProtegido: (protectedDato, datoContext) => encryptDatoProtegido(state, protectedDato, datoContext),
    decryptDatoProtegido: (encryptedEnvelope, datoContext) => decryptDatoProtegido(state, encryptedEnvelope, datoContext),
  };
}
