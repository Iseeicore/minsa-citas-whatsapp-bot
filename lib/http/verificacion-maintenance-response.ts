import { WORKER_FAILURE_TEXT } from "@/lib/constants/textos/worker-verificacion";
import { VERIFICACION_PAGE_CSP_HEADER, VERIFICACION_PAGE_PRIVATE_HEADERS } from "@/lib/constants/verificacion/csp";
import { VERIFICACION_API_CSP } from "@/lib/constants/verificacion/http";
import { mapErrorCause } from "@/lib/db/error-cause";
import { ApiErrorCode } from "@/lib/enums/api-error-code";
import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { VerificacionWorkerErrorCode } from "@/lib/enums/verificacion/worker-error-code";
import { InvalidVerificacionContractError } from "@/lib/errors/invalid-verificacion-contract-error";
import { WorkerVerificacionError } from "@/lib/errors/worker-verificacion-error";
import { apiError } from "@/lib/http/api-error";
import { setVerificacionRetryAfter } from "@/lib/http/verificacion-retry";
import { logger } from "@/lib/observability/logger";
import type { VerificacionMaintenanceSummary } from "@/lib/types/verificacion/verificacion-maintenance.types";
import { maintenanceSummarySchema } from "@/lib/verificacion/verificacion-maintenance-counts";
import { NextResponse } from "next/server";

const WORKER_API_ERRORS: Readonly<Record<VerificacionWorkerErrorCode, ApiErrorCode>> = {
  [VerificacionWorkerErrorCode.UNAVAILABLE]: ApiErrorCode.SERVICE_UNAVAILABLE,
  [VerificacionWorkerErrorCode.ACCESS_DENIED]: ApiErrorCode.UNAUTHORIZED,
  [VerificacionWorkerErrorCode.INVALID_INPUT]: ApiErrorCode.INVALID_BODY,
  [VerificacionWorkerErrorCode.LIMIT_REACHED]: ApiErrorCode.TOO_MANY_REQUESTS,
};
const PRIVATE_HEADERS = { ...VERIFICACION_PAGE_PRIVATE_HEADERS, [VERIFICACION_PAGE_CSP_HEADER]: VERIFICACION_API_CSP };

export function createVerificacionMaintenanceResponse(summary: VerificacionMaintenanceSummary): NextResponse {
  const validated = maintenanceSummarySchema.safeParse(summary);
  if (!validated.success)
    throw new InvalidVerificacionContractError(VerificacionContractErrorCode.WORKER_RESPONSE, mapErrorCause(validated.error));
  return NextResponse.json(validated.data, { headers: PRIVATE_HEADERS });
}

export function createVerificacionWorkerErrorResponse(error: unknown, nowMs: number): NextResponse {
  if (error instanceof InvalidVerificacionContractError && error.code === VerificacionContractErrorCode.JSON_BODY)
    return apiError(ApiErrorCode.INVALID_BODY, { message: WORKER_FAILURE_TEXT, headers: PRIVATE_HEADERS });
  const apiCode = error instanceof WorkerVerificacionError ? WORKER_API_ERRORS[error.code] : ApiErrorCode.SERVICE_UNAVAILABLE;
  if (!(error instanceof WorkerVerificacionError))
    logger.error("verificacion.worker_failed", { diagnostico: mapErrorCause(error).getDiagnostic() });
  const response = apiError(apiCode, { message: WORKER_FAILURE_TEXT, headers: PRIVATE_HEADERS });
  if (error instanceof WorkerVerificacionError) setVerificacionRetryAfter(response, error.retryAt, nowMs);
  return response;
}
