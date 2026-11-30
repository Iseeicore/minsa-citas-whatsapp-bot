import { SlotKey } from "@/lib/enums/slot-key";
import { ALL_WHITESPACE_RUNS } from "@/lib/constants/regex/text";
import {
  BEARER_CREDENTIAL,
  DNI_KEY,
  JWT,
  LONG_DIGIT_RUN,
  NEVER_PREVIEW_STATE,
  PERSON_NAME_KEY,
  SENSITIVE_KEY,
  URL_WITH_QUERY_STRING,
} from "@/lib/constants/regex/observability";
import { isEnumMember, isString } from "@/lib/utils/type-guards";
import { maskDocumento } from "@/lib/utils/mask-documento";
import { DOCUMENTO_DIGITOS_VISIBLES } from "@/lib/constants/limits/identity";
import { isVerificacionWebEnabled } from "@/lib/config/features";
import { IDENTIDAD_PRIVATE_STATES } from "@/lib/constants/verificacion/privacidad";
import { redactWrittenCodigo, redactVerificacionTokens } from "@/lib/utils/privacidad-verificacion";
import { SessionState } from "@/lib/enums/session-state";
import { isDiagnosticCauseDetails } from "@/lib/errors/diagnostic-cause-error";
import type { DiagnosticCauseDetails } from "@/lib/types/diagnostico-error.types";

const LENGTH_ONLY_KEYS = new Set<string>([
  SlotKey.CITA_OFFERED,
  SlotKey.CITA_OFFERED_NAMES,
  SlotKey.CITA_HORAS_DIA,
  SlotKey.CITA_HORA_CHOICE_B,
  SlotKey.INITIAL_MESSAGE_TEXT,
]);

const MAX_STRING = 200;
const MAX_DEPTH = 4;
const MAX_ITEMS = 20;

export const tail = (value: string): string => `...${value.slice(-DOCUMENTO_DIGITOS_VISIBLES)}`;

export function redactString(value: string): string {
  const redactedText = value
    .replace(URL_WITH_QUERY_STRING, "$1?[redacted]")
    .replace(BEARER_CREDENTIAL, "Bearer [redacted]")
    .replace(JWT, "[jwt]")
    .replace(LONG_DIGIT_RUN, maskDocumento);
  return redactVerificacionTokens(redactedText);
}

function sanitizeDiagnostic(diagnostic: DiagnosticCauseDetails, depth: number): Record<string, unknown> {
  return {
    sourceType: sanitizeValue("sourceType", diagnostic.sourceType, depth + 1),
    sourceCode: diagnostic.sourceCode === undefined ? undefined : redactString(diagnostic.sourceCode),
    sourceTrace: sanitizeValue("sourceTrace", diagnostic.sourceTrace, depth + 1),
  };
}

export function sanitizeValue(key: string, value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (SENSITIVE_KEY.test(key) || PERSON_NAME_KEY.test(key)) return "[redacted]";
  if (LENGTH_ONLY_KEYS.has(key)) return { length: String(value).length };
  if (DNI_KEY.test(key) && (isString(value) || typeof value === "number")) return maskDocumento(String(value));

  if (isString(value)) {
    const clean = redactString(value);
    return clean.length > MAX_STRING ? `${clean.slice(0, MAX_STRING)}…` : clean;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Error) return { name: value.name, message: redactString(value.message).slice(0, MAX_STRING) };
  if (depth >= MAX_DEPTH) return "[truncated]";

  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((item) => sanitizeValue(key, item, depth + 1));
  if (isDiagnosticCauseDetails(value)) return sanitizeDiagnostic(value, depth);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, sanitizeValue(k, v, depth + 1)]));
  }
  return String(value);
}

export function sanitizeSlots(slots: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(slots).map(([key, value]) => [key, sanitizeValue(key, value)]));
}

const PREVIEW_CHARS = 40;

function requiresPrivatePreview(state: string): boolean {
  if (!isVerificacionWebEnabled()) return false;
  return (isEnumMember(SessionState, state) && IDENTIDAD_PRIVATE_STATES.has(state)) || state === SessionState.CITA_AWAITING_EXIT_CONFIRM;
}

export function previewInput(state: string, text: string | undefined): Record<string, unknown> {
  if (text === undefined) return {};
  if (NEVER_PREVIEW_STATE.test(state)) return { inputLength: text.length };
  if (requiresPrivatePreview(state)) return { inputLength: text.length };
  const sanitizedText = redactString(text.replace(ALL_WHITESPACE_RUNS, " ").trim());
  const flat = isVerificacionWebEnabled() ? redactWrittenCodigo(sanitizedText, state) : sanitizedText;
  return {
    inputLength: text.length,
    inputPreview: flat.length > PREVIEW_CHARS ? `${flat.slice(0, PREVIEW_CHARS)}…` : flat,
  };
}
