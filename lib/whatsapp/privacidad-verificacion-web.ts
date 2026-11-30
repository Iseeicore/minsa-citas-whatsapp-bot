import { VERIFICACION_TOKEN_PATTERN } from "@/lib/constants/regex/verificacion";
import { VERIFICACION_TOKEN_ENCODING } from "@/lib/constants/verificacion/crypto";
import { VERIFICACION_START_PARAMETER } from "@/lib/constants/verificacion/enlace";
import { VERIFICACION_REDACTED_VALUE } from "@/lib/constants/verificacion/privacidad";
import { isBoolean, isFiniteNumber, isString } from "@/lib/utils/type-guards";

export function findWebVerificacionLinkToken(candidateUrl: string): string | undefined {
  try {
    return new URL(candidateUrl).searchParams
      .getAll(VERIFICACION_START_PARAMETER)
      .find(
        (token) =>
          VERIFICACION_TOKEN_PATTERN.test(token) &&
          Buffer.from(token, VERIFICACION_TOKEN_ENCODING).toString(VERIFICACION_TOKEN_ENCODING) === token,
      );
  } catch (error) {
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}

function redactDiagnosticValue(diagnosticValue: unknown, token: string): unknown {
  if (isString(diagnosticValue)) return diagnosticValue.replaceAll(token, VERIFICACION_REDACTED_VALUE);
  if (diagnosticValue instanceof Error)
    return {
      name: diagnosticValue.name.replaceAll(token, VERIFICACION_REDACTED_VALUE),
      message: diagnosticValue.message.replaceAll(token, VERIFICACION_REDACTED_VALUE),
    };
  if (diagnosticValue === null || diagnosticValue === undefined || isFiniteNumber(diagnosticValue) || isBoolean(diagnosticValue))
    return diagnosticValue;
  return VERIFICACION_REDACTED_VALUE;
}

export function redactVerificacionSendDiagnostic(
  diagnosticFields: Record<string, unknown>,
  token: string | undefined,
): Record<string, unknown> {
  if (!token) return diagnosticFields;
  return Object.fromEntries(
    Object.entries(diagnosticFields).map(([fieldName, fieldValue]) => [fieldName, redactDiagnosticValue(fieldValue, token)]),
  );
}
