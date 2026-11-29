import { HTTP_JSON_CONTENT_TYPE, VERIFICACION_CONTENT_TYPE_HEADER } from "@/lib/constants/verificacion/http";
import { HttpStatus } from "@/lib/enums/http-status";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";

export const PORTAL_VERIFICACION_PATHS: Readonly<Record<PortalVerificacionOperation, string>> = {
  [PortalVerificacionOperation.SESSION]: "/api/verificacion/sesion",
  [PortalVerificacionOperation.DOCUMENTO]: "/api/verificacion/documento",
  [PortalVerificacionOperation.CODIGO]: "/api/verificacion/codigo",
  [PortalVerificacionOperation.RESEND]: "/api/verificacion/reenvios",
  [PortalVerificacionOperation.CANCEL]: "/api/verificacion/cancelaciones",
};
export const PORTAL_CSRF_HEADER = "X-CSRF-Token";
export const PORTAL_PAGE_PATH = "/verificacion";
export const PORTAL_BASE_REQUEST_OPTIONS: RequestInit = { cache: "no-store", credentials: "same-origin", redirect: "error" };
export const PORTAL_READ_METHOD = "GET";
export const PORTAL_JSON_HEADERS = { [VERIFICACION_CONTENT_TYPE_HEADER]: HTTP_JSON_CONTENT_TYPE };
export const PORTAL_INITIAL_STATE = { open: false, loading: false };
export const PORTAL_STEP_BY_OPERATION: Partial<Record<PortalVerificacionOperation, PortalVerificacionStep>> = {
  [PortalVerificacionOperation.DOCUMENTO]: PortalVerificacionStep.DOCUMENTO,
  [PortalVerificacionOperation.CODIGO]: PortalVerificacionStep.CODIGO,
  [PortalVerificacionOperation.RESEND]: PortalVerificacionStep.CODIGO,
};

export const PORTAL_TERMINAL_ERRORS = new Set<HttpStatus>([HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND]);

const PORTAL_STEP_FOCUS_ATTRIBUTE = "data-foco-verificacion";
export const PORTAL_STEP_FOCUS_ATTRIBUTES = { [PORTAL_STEP_FOCUS_ATTRIBUTE]: true } as const;
export const PORTAL_STEP_FOCUS_SELECTOR = `[${PORTAL_STEP_FOCUS_ATTRIBUTE}]`;
