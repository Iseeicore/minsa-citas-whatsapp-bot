import { getVerificacionPageConfig } from "@/lib/config/verificacion-page";
import { VERIFICACION_PAGE_CSP_HEADER, VERIFICACION_PAGE_NONCE_HEADER } from "@/lib/constants/verificacion/csp";
import { VERIFICACION_START_PARAMETER, VERIFICACION_START_PATH } from "@/lib/constants/verificacion/enlace";
import { PORTAL_PAGE_PATH } from "@/lib/constants/verificacion/portal-navigation";
import { createPaginaVerificacionHeaders } from "@/lib/security/verificacion-page-headers";
import { generateCspNonce } from "@/lib/security/verificacion-crypto";
import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest): NextResponse {
  const isProtectedPage =
    request.nextUrl.pathname === PORTAL_PAGE_PATH ||
    (request.nextUrl.pathname === VERIFICACION_START_PATH && request.nextUrl.searchParams.has(VERIFICACION_START_PARAMETER));
  if (!isProtectedPage) return NextResponse.next();
  const nonce = generateCspNonce();
  const pageConfig = getVerificacionPageConfig(request.nextUrl.origin);
  const { headers, policy } = createPaginaVerificacionHeaders(nonce, pageConfig);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(VERIFICACION_PAGE_NONCE_HEADER, nonce);
  requestHeaders.set(VERIFICACION_PAGE_CSP_HEADER, policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  headers.forEach((headerValue, headerName) => response.headers.set(headerName, headerValue));
  return response;
}

export const config = { matcher: ["/", "/verificacion"] };
