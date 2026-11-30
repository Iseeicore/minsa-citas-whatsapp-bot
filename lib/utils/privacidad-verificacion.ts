import { OTP_DIGITS } from "@/lib/constants/regex/identity";
import {
  VERIFICACION_IDENTIDAD_DIGITS_PATTERN,
  VERIFICACION_RETURN_TEXT_PATTERN,
  VERIFICACION_TOKEN_TEXT_PATTERN,
} from "@/lib/constants/regex/verificacion";
import { IDENTIDAD_PRIVATE_STATES, VERIFICACION_REDACTED_VALUE } from "@/lib/constants/verificacion/privacidad";
import { SessionState } from "@/lib/enums/session-state";
import { isEnumMember } from "@/lib/utils/type-guards";

export function redactVerificacionTokens(text: string): string {
  return text
    .replace(VERIFICACION_RETURN_TEXT_PATTERN, VERIFICACION_REDACTED_VALUE)
    .replace(VERIFICACION_TOKEN_TEXT_PATTERN, `$1${VERIFICACION_REDACTED_VALUE}`);
}

export function redactWrittenCodigo(text: string, stateCandidate: string | undefined, resumeStateCandidate?: string): string {
  if (OTP_DIGITS.test(text.trim())) return VERIFICACION_REDACTED_VALUE;
  const isPrivateIdentidadState = isEnumMember(SessionState, stateCandidate) && IDENTIDAD_PRIVATE_STATES.has(stateCandidate);
  const isResumingPrivateIdentidad =
    stateCandidate === SessionState.CITA_AWAITING_EXIT_CONFIRM &&
    isEnumMember(SessionState, resumeStateCandidate) &&
    IDENTIDAD_PRIVATE_STATES.has(resumeStateCandidate);
  if (!isPrivateIdentidadState && !isResumingPrivateIdentidad) return text;
  return text.replace(VERIFICACION_IDENTIDAD_DIGITS_PATTERN, VERIFICACION_REDACTED_VALUE);
}
