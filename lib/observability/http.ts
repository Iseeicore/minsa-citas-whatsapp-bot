import { logger } from "@/lib/observability/logger";
import type { ExternalService } from "@/lib/observability/types";
import { NETWORK_FAILURE_STATUS } from "@/lib/constants/limits/minsa";
import { getHttpSignal } from "@/lib/http/request-context";

function withInheritedHttpSignal(init: RequestInit | undefined): RequestInit | undefined {
  const inheritedSignal = getHttpSignal();
  if (!inheritedSignal) return init;
  const signal = init?.signal ? AbortSignal.any([inheritedSignal, init.signal]) : inheritedSignal;
  return { ...init, signal };
}

export async function timedFetch(service: ExternalService, operation: string, url: string, init?: RequestInit): Promise<Response> {
  const startedAt = Date.now();
  const method = init?.method ?? "GET";
  const requestInit = withInheritedHttpSignal(init);
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    path = "(invalid url)";
  }

  try {
    const response = await fetch(url, requestInit);
    logger[response.ok ? "info" : "warn"]("external.http", {
      service,
      operation,
      method,
      path,
      status: response.status,
      durationMs: Date.now() - startedAt,
    });
    return response;
  } catch (error) {
    logger.error("external.http", {
      service,
      operation,
      method,
      path,
      status: NETWORK_FAILURE_STATUS,
      durationMs: Date.now() - startedAt,
      error,
    });
    throw error;
  }
}
