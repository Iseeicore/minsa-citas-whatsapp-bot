export const VERIFICACION_PAGE_NONCE_HEADER = "x-nonce";
export const VERIFICACION_PAGE_CSP_HEADER = "Content-Security-Policy";

export const VERIFICACION_PAGE_PRIVATE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store, max-age=0",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

export const VERIFICACION_PAGE_BASE_DIRECTIVES: Readonly<Record<string, string>> = {
  "default-src": "'self'",
  "img-src": "'self' data: blob:",
  "font-src": "'self'",
  "base-uri": "'none'",
  "object-src": "'none'",
  "frame-ancestors": "'none'",
  "form-action": "'self'",
  "style-src-attr": "'unsafe-inline'",
};

export const VERIFICACION_CSP_DIRECTIVES = {
  SCRIPTS: "script-src",
  STYLES: "style-src",
  CONNECTIONS: "connect-src",
  UPGRADE_REQUESTS: "upgrade-insecure-requests",
} as const;
export const VERIFICACION_CSP_KEYWORDS = {
  SELF: "'self'",
  STRICT_DYNAMIC: "'strict-dynamic'",
  UNSAFE_EVAL: "'unsafe-eval'",
  UNSAFE_INLINE: "'unsafe-inline'",
  DEVELOPMENT_CONNECTIONS: " ws: wss:",
} as const;
export const VERIFICACION_CSP_NONCE_PREFIX = "'nonce-";
export const VERIFICACION_CSP_NONCE_SUFFIX = "'";
export const VERIFICACION_CSP_DIRECTIVE_SEPARATOR = "; ";
