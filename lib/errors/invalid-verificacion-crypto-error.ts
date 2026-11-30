import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import type { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";

const CRYPTO_ERROR_TEXTS: Readonly<Record<VerificacionCryptoErrorCode, string>> = {
  [VerificacionCryptoErrorCode.MISSING_KEY]: "No está configurada la clave de cifrado de la verificación.",
  [VerificacionCryptoErrorCode.INVALID_KEY]: "La clave de cifrado de la verificación no tiene el formato requerido.",
  [VerificacionCryptoErrorCode.ENTROPY]: "No se pudo generar la entropía requerida para la verificación.",
  [VerificacionCryptoErrorCode.TOKEN_FORMAT]: "El token de verificación no tiene un formato válido.",
  [VerificacionCryptoErrorCode.ENVELOPE_FORMAT]: "El sobre cifrado de la verificación no tiene un formato válido.",
  [VerificacionCryptoErrorCode.INVALID_CONTEXT]: "El contexto de cifrado de la verificación no es válido.",
  [VerificacionCryptoErrorCode.INVALID_DATO]: "El dato de verificación no cumple los límites de protección.",
  [VerificacionCryptoErrorCode.AUTHENTICATION]: "No se pudo autenticar el dato protegido de la verificación.",
  [VerificacionCryptoErrorCode.ENCRYPTION]: "No se pudo cifrar el dato de la verificación.",
};

export class InvalidVerificacionCryptoError extends Error {
  constructor(
    readonly code: VerificacionCryptoErrorCode,
    cause?: DiagnosticCauseError,
  ) {
    super(CRYPTO_ERROR_TEXTS[code], { cause });
    this.name = "InvalidVerificacionCryptoError";
  }
}
