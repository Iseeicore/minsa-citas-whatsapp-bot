import {
  VERIFICACION_CSP_DIRECTIVE_SEPARATOR,
  VERIFICACION_CSP_DIRECTIVES,
  VERIFICACION_CSP_KEYWORDS,
  VERIFICACION_CSP_NONCE_PREFIX,
  VERIFICACION_CSP_NONCE_SUFFIX,
  VERIFICACION_PAGE_BASE_DIRECTIVES,
  VERIFICACION_PAGE_CSP_HEADER,
  VERIFICACION_PAGE_PRIVATE_HEADERS,
} from "@/lib/constants/verificacion/csp";
import type { VerificacionPageConfig } from "@/lib/types/verificacion/verificacion-page-config.types";

export function createPaginaVerificacionHeaders(nonce: string, config: VerificacionPageConfig): { headers: Headers; policy: string } {
  const nonceSource = `${VERIFICACION_CSP_NONCE_PREFIX}${nonce}${VERIFICACION_CSP_NONCE_SUFFIX}`;
  const developmentScripts = config.desarrollo ? ` ${VERIFICACION_CSP_KEYWORDS.UNSAFE_EVAL}` : "";
  const styleSource = config.desarrollo ? VERIFICACION_CSP_KEYWORDS.UNSAFE_INLINE : nonceSource;
  const developmentConnections = config.desarrollo ? VERIFICACION_CSP_KEYWORDS.DEVELOPMENT_CONNECTIONS : "";
  const directives: Record<string, string> = {
    ...VERIFICACION_PAGE_BASE_DIRECTIVES,
    [VERIFICACION_CSP_DIRECTIVES.SCRIPTS]: `${VERIFICACION_CSP_KEYWORDS.SELF} ${nonceSource} ${VERIFICACION_CSP_KEYWORDS.STRICT_DYNAMIC}${developmentScripts}`,
    [VERIFICACION_CSP_DIRECTIVES.STYLES]: `${VERIFICACION_CSP_KEYWORDS.SELF} ${styleSource}`,
    [VERIFICACION_CSP_DIRECTIVES.CONNECTIONS]: `${VERIFICACION_CSP_KEYWORDS.SELF}${developmentConnections}`,
  };
  if (config.forzarHttps) directives[VERIFICACION_CSP_DIRECTIVES.UPGRADE_REQUESTS] = "";
  const policy = Object.entries(directives)
    .map(([directive, value]) => (value ? `${directive} ${value}` : directive))
    .join(VERIFICACION_CSP_DIRECTIVE_SEPARATOR);
  const headers = new Headers(VERIFICACION_PAGE_PRIVATE_HEADERS);
  headers.set(VERIFICACION_PAGE_CSP_HEADER, policy);
  return { headers, policy };
}
