import { PORTAL_BROWSER_TIMEOUT_MS } from "@/lib/constants/limits/portal-browser";
import { PORTAL_CONNECTION_ERROR_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { VERIFICACION_WRITE_METHOD } from "@/lib/constants/verificacion/http";
import {
  PORTAL_BASE_REQUEST_OPTIONS,
  PORTAL_CSRF_HEADER,
  PORTAL_JSON_HEADERS,
  PORTAL_READ_METHOD,
  PORTAL_VERIFICACION_PATHS,
} from "@/lib/constants/verificacion/portal-navigation";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { requestDecodedApi } from "@/lib/http/api-client";
import type { ApiResult } from "@/lib/types/api-client.types";
import type { PortalVerificacionClient } from "@/lib/types/verificacion/portal/portal-verificacion-client.types";
import type { PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { portalVerificacionErrorSchema, portalVerificacionViewSchema } from "@/lib/verificacion/portal-verificacion-response-dto";

async function requestPortalVerificacion(
  transport: typeof fetch,
  portalPath: string,
  requestOptions: RequestInit,
): Promise<ApiResult<PortalVerificacionView>> {
  const requestController = new AbortController();
  const cancelRequest = () => requestController.abort();
  const parentSignal = requestOptions.signal;
  parentSignal?.addEventListener("abort", cancelRequest, { once: true });
  if (parentSignal?.aborted) cancelRequest();
  const requestTimer = setTimeout(cancelRequest, PORTAL_BROWSER_TIMEOUT_MS);
  try {
    return await requestDecodedApi(
      portalPath,
      { failed: PORTAL_CONNECTION_ERROR_TEXT },
      { ...PORTAL_BASE_REQUEST_OPTIONS, ...requestOptions, signal: requestController.signal },
      {
        transport,
        decoder: {
          parse: (responseBody) => portalVerificacionViewSchema.safeParse(responseBody),
          errorMessage: (portalView) => portalView.mensaje,
          parseError: (errorBody) => {
            const validatedError = portalVerificacionErrorSchema.safeParse(errorBody);
            return validatedError.success ? validatedError.data.message : undefined;
          },
        },
      },
    );
  } finally {
    clearTimeout(requestTimer);
    parentSignal?.removeEventListener("abort", cancelRequest);
  }
}

export function createPortalVerificacionClient({ transport }: { transport: typeof fetch }): PortalVerificacionClient {
  return {
    getSesion: (signal) =>
      requestPortalVerificacion(transport, PORTAL_VERIFICACION_PATHS[PortalVerificacionOperation.SESSION], {
        method: PORTAL_READ_METHOD,
        signal,
      }),
    submitOperation: (operation, operationBody, csrf, signal) =>
      requestPortalVerificacion(transport, PORTAL_VERIFICACION_PATHS[operation], {
        method: VERIFICACION_WRITE_METHOD,
        headers: { ...PORTAL_JSON_HEADERS, ...(csrf ? { [PORTAL_CSRF_HEADER]: csrf } : {}) },
        body: JSON.stringify(operationBody),
        signal,
      }),
  };
}
