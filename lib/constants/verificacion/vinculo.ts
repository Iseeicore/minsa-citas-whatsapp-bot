import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";

export const VERIFICACION_VINCULO_REJECTION_CODES: ReadonlySet<VerificacionCryptoErrorCode> = new Set([
  VerificacionCryptoErrorCode.TOKEN_FORMAT,
  VerificacionCryptoErrorCode.ENVELOPE_FORMAT,
  VerificacionCryptoErrorCode.AUTHENTICATION,
  VerificacionCryptoErrorCode.INVALID_CONTEXT,
  VerificacionCryptoErrorCode.INVALID_DATO,
]);
