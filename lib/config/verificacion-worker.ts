import { WORKER_JOB_TIMEOUT_MS, WORKER_SECRET_MAX_LENGTH, WORKER_SECRET_MIN_LENGTH } from "@/lib/constants/limits/verificacion-worker";
import { WORKER_SECRET_PATTERN } from "@/lib/constants/regex/verificacion";
import { VERIFICACION_ENVIRONMENT_VARIABLES } from "@/lib/constants/verificacion/environment-variables";
import type { VerificacionWorkerConfig } from "@/lib/types/verificacion/worker-verificacion.types";

export function findVerificacionWorkerConfig(env: Record<string, string | undefined> = process.env): VerificacionWorkerConfig | undefined {
  const secret = env[VERIFICACION_ENVIRONMENT_VARIABLES.WORKER_SECRET];
  if (!secret) return undefined;
  if (secret.length < WORKER_SECRET_MIN_LENGTH || secret.length > WORKER_SECRET_MAX_LENGTH) return undefined;
  if (!WORKER_SECRET_PATTERN.test(secret)) return undefined;
  return { secret: secret, jobTimeoutMs: WORKER_JOB_TIMEOUT_MS };
}
