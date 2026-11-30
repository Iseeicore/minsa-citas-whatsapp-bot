import {
  HTTP_JSON_CONTENT_TYPE,
  PORTAL_COOKIE_HEADER,
  PORTAL_ORIGIN_HEADER,
  VERIFICACION_CONTENT_TYPE_HEADER,
  VERIFICACION_CONTENT_TYPE_PARAMETER_SEPARATOR,
} from "@/lib/constants/verificacion/http";
import { PORTAL_COOKIE, PORTAL_COOKIE_VALUE_SEPARATOR, PORTAL_COOKIES_SEPARATOR } from "@/lib/constants/verificacion/portal";
import { PORTAL_CSRF_HEADER } from "@/lib/constants/verificacion/portal-navigation";
import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import type { PortalVerificacionGuard } from "@/lib/types/verificacion/portal/portal-http.types";
import type { PortalDocumentoInput } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import { isRecord, isString } from "@/lib/utils/type-guards";
import { portalCodigoInputSchema } from "@/lib/verificacion/portal-codigo-dto";
import { portalDocumentoInputSchema } from "@/lib/verificacion/portal-documento-dto";
import { portalSesionInputSchema } from "@/lib/verificacion/portal-sesion-dto";
import { portalEmptyInputSchema } from "@/lib/verificacion/portal-empty-input-dto";
import { verificacionTokenSchema } from "@/lib/verificacion/token-verificacion-dto";
import type { z } from "zod";

type PortalSecurityDeps = { origin: string; crypto: Pick<VerificacionCryptoProvider, "hashVerificacionToken" | "isSesionCsrfValid"> };

function findSesionTokenCookie(dependencies: PortalSecurityDeps, request: Request): string | undefined {
  const sesionCookies = (request.headers.get(PORTAL_COOKIE_HEADER) ?? "")
    .split(PORTAL_COOKIES_SEPARATOR)
    .map((cookiePart) => cookiePart.trim())
    .filter((cookiePart) => cookiePart.startsWith(`${PORTAL_COOKIE}${PORTAL_COOKIE_VALUE_SEPARATOR}`));
  if (sesionCookies.length > 1) throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ACCESS);
  const sesionToken = sesionCookies[0]?.slice(PORTAL_COOKIE.length + PORTAL_COOKIE_VALUE_SEPARATOR.length);
  if (sesionToken !== undefined) dependencies.crypto.hashVerificacionToken(sesionToken);
  return sesionToken;
}

function assertPortalOriginJson(dependencies: PortalSecurityDeps, request: Request): void {
  if (request.headers.get(PORTAL_ORIGIN_HEADER) !== dependencies.origin)
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_ORIGIN);
  const contentType = request.headers
    .get(VERIFICACION_CONTENT_TYPE_HEADER)
    ?.split(VERIFICACION_CONTENT_TYPE_PARAMETER_SEPARATOR)[0]
    .trim()
    .toLowerCase();
  if (contentType !== HTTP_JSON_CONTENT_TYPE) throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_INPUT);
}

function requireSesionCsrf(dependencies: PortalSecurityDeps, request: Request): string {
  const sesionToken = findSesionTokenCookie(dependencies, request);
  if (!sesionToken) throw new PortalVerificacionError(PortalVerificacionErrorCode.SESSION_REQUIRED);
  const csrfToken = request.headers.get(PORTAL_CSRF_HEADER) ?? "";
  if (!verificacionTokenSchema.safeParse(csrfToken).success || !dependencies.crypto.isSesionCsrfValid(sesionToken, csrfToken))
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_CSRF);
  return sesionToken;
}

function parseInicioExchange(dependencies: PortalSecurityDeps, requestBody: unknown): { token: string; hash: string } {
  const parsedInput = portalSesionInputSchema.safeParse(requestBody);
  if (!parsedInput.success) {
    if (isRecord(requestBody) && isString(requestBody.token)) dependencies.crypto.hashVerificacionToken(requestBody.token);
    throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_INPUT);
  }
  return { token: parsedInput.data.token, hash: dependencies.crypto.hashVerificacionToken(parsedInput.data.token) };
}

function parsePortalInput<TInput>(requestBody: unknown, inputSchema: z.ZodType<TInput>): TInput {
  const parsedInput = inputSchema.safeParse(requestBody);
  if (!parsedInput.success) throw new PortalVerificacionError(PortalVerificacionErrorCode.INVALID_INPUT);
  return parsedInput.data;
}

export function createPortalVerificacionGuard(dependencies: PortalSecurityDeps): PortalVerificacionGuard {
  return {
    findSesionTokenCookie: (request) => findSesionTokenCookie(dependencies, request),
    assertPortalOriginJson: (request) => assertPortalOriginJson(dependencies, request),
    requireSesionCsrf: (request) => requireSesionCsrf(dependencies, request),
    parseInicioExchange: (requestBody) => parseInicioExchange(dependencies, requestBody),
    parseDocumentoInput: (requestBody): PortalDocumentoInput => parsePortalInput(requestBody, portalDocumentoInputSchema),
    parseCodigoInput: (requestBody) => parsePortalInput(requestBody, portalCodigoInputSchema).codigo,
    assertEmptyInput: (requestBody) => {
      parsePortalInput(requestBody, portalEmptyInputSchema);
    },
  };
}
