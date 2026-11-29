import {
  HTTP_JSON_CONTENT_TYPE,
  PORTAL_ORIGIN_HEADER,
  VERIFICACION_AUTHORIZATION_HEADER,
  VERIFICACION_AUTHORIZATION_PREFIX,
  VERIFICACION_CONTENT_TYPE_HEADER,
  VERIFICACION_CONTENT_TYPE_PARAMETER_SEPARATOR,
} from "@/lib/constants/verificacion/http";
import { WORKER_MAX_BODY_BYTES, WORKER_SECRET_MAX_LENGTH } from "@/lib/constants/limits/verificacion-worker";
import { VERIFICACION_PURGE_BATCH_SIZE } from "@/lib/constants/limits/verificacion";
import { HttpStatus } from "@/lib/enums/http-status";
import { VerificacionWorkerErrorCode } from "@/lib/enums/verificacion/worker-error-code";
import { WorkerVerificacionError } from "@/lib/errors/worker-verificacion-error";
import { readBoundedJsonBody } from "@/lib/http/bounded-json-body";
import { logger } from "@/lib/observability/logger";
import type { WorkerVerificacionGuard, WorkerVerificacionGuardDeps } from "@/lib/types/verificacion/worker-verificacion.types";
import { maintenanceInputSchema } from "@/lib/verificacion/verificacion-maintenance-input-dto";

async function assertWorkerCredential(dependencies: WorkerVerificacionGuardDeps, request: Request): Promise<void> {
  const authorizationHeader = request.headers.get(VERIFICACION_AUTHORIZATION_HEADER) ?? "";
  const hasValidEnvelope = !request.headers.has(PORTAL_ORIGIN_HEADER) && authorizationHeader.startsWith(VERIFICACION_AUTHORIZATION_PREFIX);
  const presentedSecret = authorizationHeader.slice(VERIFICACION_AUTHORIZATION_PREFIX.length);
  if (
    hasValidEnvelope &&
    presentedSecret.length <= WORKER_SECRET_MAX_LENGTH &&
    dependencies.crypto.areSecretsEqual(dependencies.secret, presentedSecret)
  )
    return;
  const reservation = await dependencies.reserveAuthAttempt();
  logger.warn("verificacion.worker_access_denied", {
    limited: !reservation.permitido,
    status: reservation.permitido ? HttpStatus.UNAUTHORIZED : HttpStatus.TOO_MANY_REQUESTS,
  });
  const errorCode = reservation.permitido ? VerificacionWorkerErrorCode.ACCESS_DENIED : VerificacionWorkerErrorCode.LIMIT_REACHED;
  throw new WorkerVerificacionError(errorCode, reservation.reintentarEn);
}

export function createWorkerVerificacionGuard(dependencies: WorkerVerificacionGuardDeps): WorkerVerificacionGuard {
  return {
    assertWorkerCredential: (request) => assertWorkerCredential(dependencies, request),
    parseMaintenanceInput: async (request) => {
      const contentType = request.headers
        .get(VERIFICACION_CONTENT_TYPE_HEADER)
        ?.split(VERIFICACION_CONTENT_TYPE_PARAMETER_SEPARATOR)[0]
        .trim()
        .toLowerCase();
      if (contentType !== HTTP_JSON_CONTENT_TYPE) throw new WorkerVerificacionError(VerificacionWorkerErrorCode.INVALID_INPUT);
      const body = await readBoundedJsonBody(request, WORKER_MAX_BODY_BYTES);
      const input = maintenanceInputSchema.safeParse(body);
      if (!input.success) throw new WorkerVerificacionError(VerificacionWorkerErrorCode.INVALID_INPUT);
      return { ...input.data, limite: input.data.limite ?? VERIFICACION_PURGE_BATCH_SIZE };
    },
  };
}
