import { PORTAL_MAX_BODY_BYTES } from "@/lib/constants/limits/portal-verificacion";
import { PORTAL_LIMIT_SCOPES, PORTAL_QUERY_LIMIT_PREFIX } from "@/lib/constants/verificacion/portal-limites";
import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { readBoundedJsonBody } from "@/lib/http/bounded-json-body";
import {
  clearPortalVerificacionCookie,
  createPortalVerificacionErrorResponse,
  createPortalVerificacionResponse,
  setPortalVerificacionCookie,
} from "@/lib/http/portal-verificacion-response";
import type { PortalVerificacionHttp, PortalVerificacionHttpDeps } from "@/lib/types/verificacion/portal/portal-http.types";
import type { PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { createPortalEnabledGuard } from "@/lib/security/portal-enabled-guard";
import type { NextResponse } from "next/server";

type ProtectedOperation = Exclude<PortalVerificacionOperation, PortalVerificacionOperation.SESSION>;
type ProtectedOperationHandler = (
  dependencies: PortalVerificacionHttpDeps,
  requestBody: unknown,
  sesionToken: string,
) => Promise<PortalVerificacionView>;
const PROTECTED_PORTAL_OPERATIONS: Record<ProtectedOperation, ProtectedOperationHandler> = {
  [PortalVerificacionOperation.DOCUMENTO]: (dependencies, requestBody, sesionToken) =>
    dependencies.service.submitDocumentoForCodigo(sesionToken, dependencies.security.parseDocumentoInput(requestBody)),
  [PortalVerificacionOperation.CODIGO]: (dependencies, requestBody, sesionToken) =>
    dependencies.service.verifyCodigoIdentidad(sesionToken, dependencies.security.parseCodigoInput(requestBody)),
  [PortalVerificacionOperation.RESEND]: (dependencies, requestBody, sesionToken) => {
    dependencies.security.assertEmptyInput(requestBody);
    return dependencies.service.resendCodigoIdentidad(sesionToken);
  },
  [PortalVerificacionOperation.CANCEL]: (dependencies, requestBody, sesionToken) => {
    dependencies.security.assertEmptyInput(requestBody);
    return dependencies.service.cancelSolicitudBySesion(sesionToken);
  },
};

async function reserveAccessLimit(
  dependencies: PortalVerificacionHttpDeps,
  scope: AmbitoLimiteVerificacion,
  accessHash: string,
): Promise<void> {
  const reservation = await dependencies.reserveLimit(scope, accessHash);
  if (!reservation.permitido) throw new PortalVerificacionError(PortalVerificacionErrorCode.LIMIT_REACHED, reservation.reintentarEn);
}

async function exchangeInicioForSesion(
  dependencies: PortalVerificacionHttpDeps,
  requestBody: unknown,
  previousSesionToken?: string,
): Promise<NextResponse> {
  const inicio = dependencies.security.parseInicioExchange(requestBody);
  await reserveAccessLimit(dependencies, AmbitoLimiteVerificacion.CANJE, inicio.hash);
  const exchange = await dependencies.service.exchangeInicioTokenForSesion(inicio.token, previousSesionToken);
  const response = createPortalVerificacionResponse(exchange.vista);
  setPortalVerificacionCookie(response, { exchange, secure: dependencies.config.cookieSegura, nowMs: dependencies.now().getTime() });
  return response;
}

async function getSesion(dependencies: PortalVerificacionHttpDeps, request: Request): Promise<NextResponse> {
  createPortalEnabledGuard(dependencies.isEnabled).assertPortalEnabled();
  const sesionToken = dependencies.security.findSesionTokenCookie(request);
  if (!sesionToken) throw new PortalVerificacionError(PortalVerificacionErrorCode.SESSION_REQUIRED);
  const accessHash = dependencies.crypto.hashVerificacionToken(sesionToken);
  await reserveAccessLimit(dependencies, AmbitoLimiteVerificacion.CONSULTA_SESION, `${PORTAL_QUERY_LIMIT_PREFIX}${accessHash}`);
  return createPortalVerificacionResponse(await dependencies.service.getSesionVista(sesionToken));
}

async function postOperacion(
  dependencies: PortalVerificacionHttpDeps,
  request: Request,
  operation: PortalVerificacionOperation,
): Promise<NextResponse> {
  createPortalEnabledGuard(dependencies.isEnabled).assertPortalEnabled();
  if (operation !== PortalVerificacionOperation.SESSION && !Object.hasOwn(PROTECTED_PORTAL_OPERATIONS, operation))
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_INPUT);
  dependencies.security.assertPortalOriginJson(request);
  const previousSesionToken = dependencies.security.findSesionTokenCookie(request);
  const requestBody = await readBoundedJsonBody(request, PORTAL_MAX_BODY_BYTES);
  if (operation === PortalVerificacionOperation.SESSION) return exchangeInicioForSesion(dependencies, requestBody, previousSesionToken);
  const sesionToken = dependencies.security.requireSesionCsrf(request);
  if (operation !== PortalVerificacionOperation.CANCEL)
    await reserveAccessLimit(dependencies, PORTAL_LIMIT_SCOPES[operation], dependencies.crypto.hashVerificacionToken(sesionToken));
  const portalView = await PROTECTED_PORTAL_OPERATIONS[operation](dependencies, requestBody, sesionToken);
  const response = createPortalVerificacionResponse(portalView);
  if (operation === PortalVerificacionOperation.CANCEL) clearPortalVerificacionCookie(response, dependencies.config.cookieSegura);
  return response;
}

async function respondPortalOperation(
  dependencies: PortalVerificacionHttpDeps,
  operation: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await operation();
  } catch (error) {
    return createPortalVerificacionErrorResponse(error, dependencies.now().getTime());
  }
}

export function createPortalVerificacionHttp(dependencies: PortalVerificacionHttpDeps): PortalVerificacionHttp {
  return {
    getSesion: (request) => respondPortalOperation(dependencies, () => getSesion(dependencies, request)),
    postOperacion: (request, operation) => respondPortalOperation(dependencies, () => postOperacion(dependencies, request, operation)),
  };
}

export function createPortalVerificacionResponder(dependencies: {
  findHttp(): PortalVerificacionHttp | undefined;
  now(): Date;
}): PortalVerificacionHttp {
  async function respondPortalRequest(operation: (http: PortalVerificacionHttp) => Promise<NextResponse>): Promise<NextResponse> {
    try {
      const http = dependencies.findHttp();
      if (!http) throw new PortalVerificacionError(PortalVerificacionErrorCode.UNAVAILABLE);
      return await operation(http);
    } catch (error) {
      return createPortalVerificacionErrorResponse(error, dependencies.now().getTime());
    }
  }
  return {
    getSesion: (request) => respondPortalRequest((http) => http.getSesion(request)),
    postOperacion: (request, operation) => respondPortalRequest((http) => http.postOperacion(request, operation)),
  };
}
