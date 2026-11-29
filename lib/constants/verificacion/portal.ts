export const PORTAL_COOKIE = "minsa_verificacion_web";
const PORTAL_COOKIE_PATH = "/api/verificacion";
export const PORTAL_CSRF_SCOPE = "verificacion-web:csrf:v1";
export const PORTAL_WHATSAPP_URL = "https://wa.me/";
export const PORTAL_BASE_COOKIE_OPTIONS = { httpOnly: true, sameSite: "strict", path: PORTAL_COOKIE_PATH } as const;
export const PORTAL_COOKIES_SEPARATOR = ";";
export const PORTAL_COOKIE_VALUE_SEPARATOR = "=";
