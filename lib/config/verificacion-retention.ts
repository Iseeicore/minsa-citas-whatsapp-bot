import { getVerificacionEnvironmentPolicy } from "@/lib/config/verificacion-environment";
import { ENTRADA_DURABLE_MIN_RETENTION_SECONDS } from "@/lib/constants/limits/entrada-durable";
import { SECOND_MS } from "@/lib/constants/limits/time-units";
import { VERIFICACION_ENVIRONMENT_VARIABLES as EnvName } from "@/lib/constants/verificacion/environment-variables";
import { VerificacionConfigErrorCode } from "@/lib/enums/verificacion/verificacion-config-error-code";
import { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";
import type { VerificacionRetentionResult } from "@/lib/types/verificacion/verificacion-retention.types";

const INVALID_RETENTION_RESULT = { status: VerificacionRetentionStatus.INVALID, code: VerificacionConfigErrorCode.RETENTION } as const;

export function findVerificacionRetention(env: Record<string, string | undefined> = process.env): VerificacionRetentionResult {
  const configuredRetention = env[EnvName.RETENTION_SECONDS]?.trim();
  if (!configuredRetention) {
    if (getVerificacionEnvironmentPolicy(env).requireRetention) return INVALID_RETENTION_RESULT;
    return { status: VerificacionRetentionStatus.ABSENT };
  }
  const retentionSeconds = Number(configuredRetention);
  if (!Number.isSafeInteger(retentionSeconds) || retentionSeconds < ENTRADA_DURABLE_MIN_RETENTION_SECONDS) return INVALID_RETENTION_RESULT;
  const retentionMs = retentionSeconds * SECOND_MS;
  if (!Number.isFinite(new Date(-retentionMs).getTime())) return INVALID_RETENTION_RESULT;
  return { status: VerificacionRetentionStatus.VALID, milliseconds: retentionMs };
}
