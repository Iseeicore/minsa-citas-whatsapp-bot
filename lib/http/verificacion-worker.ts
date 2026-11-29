import { VerificacionWorkerErrorCode } from "@/lib/enums/verificacion/worker-error-code";
import { WorkerVerificacionError } from "@/lib/errors/worker-verificacion-error";
import { withHttpSignal } from "@/lib/http/request-context";
import { createVerificacionMaintenanceResponse, createVerificacionWorkerErrorResponse } from "@/lib/http/verificacion-maintenance-response";
import type { VerificacionWorkerHttp, VerificacionWorkerHttpDeps } from "@/lib/types/verificacion/worker-verificacion.types";
import type { NextResponse } from "next/server";

async function postMaintenance(dependencies: VerificacionWorkerHttpDeps, request: Request): Promise<NextResponse> {
  try {
    const config = dependencies.config;
    if (!config) throw new WorkerVerificacionError(VerificacionWorkerErrorCode.UNAVAILABLE);
    await dependencies.security.assertWorkerCredential(request);
    const input = await dependencies.security.parseMaintenanceInput(request);
    const monotonicDeadlineMs = dependencies.getMonotonicTimeMs() + config.jobTimeoutMs;
    const timeoutSignal = AbortSignal.timeout(config.jobTimeoutMs);
    const summary = await withHttpSignal(timeoutSignal, () => dependencies.runMaintenance(input), monotonicDeadlineMs);
    return createVerificacionMaintenanceResponse(summary);
  } catch (error) {
    return createVerificacionWorkerErrorResponse(error, dependencies.now().getTime());
  }
}

export function createVerificacionWorkerHttp(dependencies: VerificacionWorkerHttpDeps): VerificacionWorkerHttp {
  return { postMaintenance: (request) => postMaintenance(dependencies, request) };
}

export function createVerificacionMaintenanceResponder(dependencies: {
  findHttp(): VerificacionWorkerHttp | undefined;
  now(): Date;
}): VerificacionWorkerHttp {
  return {
    postMaintenance: async (request) => {
      try {
        const http = dependencies.findHttp();
        if (!http) throw new WorkerVerificacionError(VerificacionWorkerErrorCode.UNAVAILABLE);
        return await http.postMaintenance(request);
      } catch (error) {
        return createVerificacionWorkerErrorResponse(error, dependencies.now().getTime());
      }
    },
  };
}
