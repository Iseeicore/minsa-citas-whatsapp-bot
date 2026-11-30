import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";

export const VERIFICACION_START_PARAMETER = "v";
export const VERIFICACION_START_PATH = "/";

export const VERIFICACION_PORTAL_IDENTITY_STATES: ReadonlySet<SessionState> = new Set([
  SessionState.CITA_AWAITING_DNI,
  SessionState.CITA_AWAITING_OTP,
  SessionState.CITA_REGISTRATION_WAIT,
  SessionState.CITA_AWAITING_REAUTH,
]);

export const SOLICITUD_VERIFICACION_SLOT_KEYS = [
  SlotKey.CITA_VERIFICACION_SOLICITUD_ID,
  SlotKey.CITA_VERIFICACION_OPERACION_ID,
  SlotKey.CITA_VERIFICACION_PROPOSITO,
  SlotKey.CITA_VERIFICACION_GENERACION,
] as const;

export const VERIFICACION_DIGITAL_LOGIN_PATH = "/login";
export const VERIFICACION_WHATSAPP_TEXT_QUERY = "?text=";
