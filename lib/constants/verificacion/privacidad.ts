import { SessionState } from "@/lib/enums/session-state";

export const VERIFICACION_REDACTED_VALUE = "[redacted]";
export const IDENTIDAD_PRIVATE_STATES: ReadonlySet<SessionState> = new Set([
  SessionState.CITA_AWAITING_WEB_VERIFICATION,
  SessionState.CITA_AWAITING_DNI,
  SessionState.CITA_AWAITING_OTP,
  SessionState.CITA_REGISTRATION_WAIT,
  SessionState.CITA_AWAITING_REAUTH,
]);
export const VERIFICACION_HISTORICAL_MASK_PROCESS_ID = "verificacion-identidad";
