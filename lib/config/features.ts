import { isFlagEnabled } from "@/lib/utils/env-flags";
import { BOOLEAN_FALSE_VALUE, FLAG_ENABLED_VALUE } from "@/lib/constants/env-flags";

const normalizeFeatureFlag = (value: string | undefined): string | undefined => value?.trim().toLowerCase();
export const isFlagOn = (value: string | undefined): boolean => isFlagEnabled(normalizeFeatureFlag(value));

export function isInvalidBooleanFlag(value: string | undefined): boolean {
  const normalizedFlag = normalizeFeatureFlag(value);
  if (!normalizedFlag) return false;
  return normalizedFlag !== FLAG_ENABLED_VALUE && normalizedFlag !== BOOLEAN_FALSE_VALUE;
}

export function isIncidenciasEnabled(): boolean {
  return isFlagOn(process.env.INCIDENCIAS_ENABLED);
}

export function isReferenciasEnabled(): boolean {
  return isFlagOn(process.env.REFERENCIAS_ENABLED);
}

export function isTerminosEnabled(): boolean {
  return isFlagOn(process.env.TERMINOS_ENABLED);
}

export function isVerificacionWebEnabled(): boolean {
  return isFlagOn(process.env.WEB_VERIFICATION_ENABLED);
}
