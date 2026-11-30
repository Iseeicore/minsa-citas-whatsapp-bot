import { SECOND_MS } from "@/lib/constants/limits/time-units";
import { PORTAL_FAILURE_TEXT } from "@/lib/constants/textos/portal-servicio";
import { VERIFICACION_PAGE_CSP_HEADER, VERIFICACION_PAGE_PRIVATE_HEADERS } from "@/lib/constants/verificacion/csp";
import { VERIFICACION_API_CSP } from "@/lib/constants/verificacion/http";
import { PORTAL_BASE_COOKIE_OPTIONS, PORTAL_COOKIE } from "@/lib/constants/verificacion/portal";
import { mapErrorCause } from "@/lib/db/error-cause";
import { ApiErrorCode } from "@/lib/enums/api-error-code";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { InvalidVerificacionContractError } from "@/lib/errors/invalid-verificacion-contract-error";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { apiError } from "@/lib/http/api-error";
import { setVerificacionRetryAfter } from "@/lib/http/verificacion-retry";
import { logger } from "@/lib/observability/logger";
import type { PortalSesionExchange, PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion.types";
import { portalVerificacionViewSchema } from "@/lib/verificacion/portal-verificacion-response-dto";
import { NextResponse } from "next/server";

const PORTAL_API_ERROR_CODES: Readonly<Record<PortalVerificacionErrorCode, ApiErrorCode>> = {
  [PortalVerificacionErrorCode.SESSION_REQUIRED]: ApiErrorCode.UNAUTHORIZED,
  [PortalVerificacionErrorCode.UNAVAILABLE]: ApiErrorCode.SERVICE_UNAVAILABLE,
  [PortalVerificacionErrorCode.INVALID_ACCESS]: ApiErrorCode.NOT_FOUND,
  [PortalVerificacionErrorCode.EXPIRED]: ApiErrorCode.NOT_FOUND,
  [PortalVerificacionErrorCode.CONFLICT]: ApiErrorCode.CONFLICT,
  [PortalVerificacionErrorCode.INVALID_INPUT]: ApiErrorCode.INVALID_BODY,
  [PortalVerificacionErrorCode.LIMIT_REACHED]: ApiErrorCode.TOO_MANY_REQUESTS,
  [PortalVerificacionErrorCode.INVALID_ORIGIN]: ApiErrorCode.FORBIDDEN,
  [PortalVerificacionErrorCode.INVALID_CSRF]: ApiErrorCode.FORBIDDEN,
};
const PORTAL_RESPONSE_HEADERS = { ...VERIFICACION_PAGE_PRIVATE_HEADERS, [VERIFICACION_PAGE_CSP_HEADER]: VERIFICACION_API_CSP };

export function createPortalVerificacionResponse(view: PortalVerificacionView): NextResponse {
  const parsedView = portalVerificacionViewSchema.safeParse(view);
  if (!parsedView.success)
    throw new InvalidVerificacionContractError(VerificacionContractErrorCode.PORTAL_RESPONSE, mapErrorCause(parsedView.error));
  return NextResponse.json(parsedView.data, { headers: PORTAL_RESPONSE_HEADERS });
}

export function createPortalVerificacionErrorResponse(error: unknown, nowMs: number): NextResponse {
  if (error instanceof InvalidVerificacionContractError && error.code === VerificacionContractErrorCode.JSON_BODY)
    return apiError(ApiErrorCode.INVALID_BODY, { message: PORTAL_FAILURE_TEXT, headers: PORTAL_RESPONSE_HEADERS });
  if (error instanceof InvalidVerificacionCryptoError && error.code === VerificacionCryptoErrorCode.TOKEN_FORMAT)
    return apiError(ApiErrorCode.NOT_FOUND, { message: PORTAL_FAILURE_TEXT, headers: PORTAL_RESPONSE_HEADERS });
  const apiCode = error instanceof PortalVerificacionError ? PORTAL_API_ERROR_CODES[error.code] : ApiErrorCode.SERVICE_UNAVAILABLE;
  if (!(error instanceof PortalVerificacionError))
    logger.error("verificacion.portal_failed", { diagnostico: mapErrorCause(error).getDiagnostic() });
  const response = apiError(apiCode, { message: PORTAL_FAILURE_TEXT, headers: PORTAL_RESPONSE_HEADERS });
  if (error instanceof PortalVerificacionError) setVerificacionRetryAfter(response, error.retryAt, nowMs);
  return response;
}

export function setPortalVerificacionCookie(
  response: NextResponse,
  options: { exchange: PortalSesionExchange; secure: boolean; nowMs: number },
): void {
  const { exchange, secure, nowMs } = options;
  response.cookies.set({
    ...PORTAL_BASE_COOKIE_OPTIONS,
    name: PORTAL_COOKIE,
    value: exchange.tokenSesion,
    secure,
    expires: exchange.venceEn,
    maxAge: Math.max(0, Math.floor((exchange.venceEn.getTime() - nowMs) / SECOND_MS)),
  });
}

export function clearPortalVerificacionCookie(response: NextResponse, secure: boolean): void {
  response.cookies.set({ ...PORTAL_BASE_COOKIE_OPTIONS, name: PORTAL_COOKIE, value: "", secure, maxAge: 0 });
}
