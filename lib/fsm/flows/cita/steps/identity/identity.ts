import { isValidDocumentoFormat, isValidOtpFormat } from "@/lib/fsm/parsing/text/identity-format";
import { validateUserQuery } from "@/lib/fsm/flows/cita/steps/identity/validate-user-query";
import { continueCitaAfterVerification } from "@/lib/fsm/flows/cita/steps/identity/continuation";
import { isDemoReferenciaDni } from "@/lib/fsm/flows/cita/steps/demo/demo-referencia";
import { offerDemoReferencias } from "@/lib/fsm/flows/cita/steps/demo/demo-booking";
import { askToLeave } from "@/lib/fsm/flows/cita/steps/exit/exit-core";
import { buildResult, cloneSession, query, readTappedId, sendText, sendButtons, readTrimmedText } from "@/lib/fsm/core/handlers-shared";
import { startReferenciasLookup } from "@/lib/fsm/flows/referencia/lookup";
import { sendMinsaDigitalCta } from "@/lib/fsm/core/minsa-digital-cta";
import type { HandlerResult, InboundEvent, QueryResultEvent, Session } from "@/lib/fsm/core/types";
import { resumeAfterReverification } from "@/lib/fsm/flows/cita/steps/identity/reverification";
import { MINSA_DIGITAL_LOGIN_PATH } from "@/lib/integrations/minsa/wire";
import { RegistrationButtonId } from "@/lib/enums/botones/registration-button-id";
import { QueryKind } from "@/lib/enums/query-kind";
import { SlotKey } from "@/lib/enums/slot-key";
import { PostLoginFlow } from "@/lib/enums/post-login-flow";
import { CounterKey } from "@/lib/enums/counter-key";
import { SessionState } from "@/lib/enums/session-state";
import {
  MINSADIGITAL_BUTTON_TEXT,
  REGISTRATION_REJECTED_TEXT,
  REGISTRATION_FIRST_MISS_TEXT,
  REGISTRATION_SECOND_MISS_TEXT,
  REGISTRATION_WAIT_TEXT,
  REGISTRATION_RETRY_PROMPT_TEXT,
  OTP_LOCKED_TEXT,
  REGISTRATION_BUTTONS,
  NO_INSURANCE_TEXT,
} from "@/lib/constants/textos/cita-identidad";
import { ASK_OTP_TEXT, codigoIncorrectoText } from "@/lib/constants/textos/identidad";
import { INVALID_DOCUMENT_TEXT, TURN_FAILURE_TEXT } from "@/lib/constants/textos/fallas";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import { slotText } from "@/lib/fsm/core/slot-readers";
import { isString } from "@/lib/utils/type-guards";
import { stringOrUndefined } from "@/lib/utils/text-values";
import { MAX_REGISTRATION_CHECKS, MAX_OTP_ATTEMPTS } from "@/lib/constants/limits/cita";
import { beginVerificacionWebIfRequired } from "@/lib/fsm/routing/verificacion-web";

function registrationRetryButtons(text: string) {
  return sendButtons(text, REGISTRATION_BUTTONS);
}

export function handleAwaitingDni(session: Session, event: InboundEvent): HandlerResult {
  const webVerification = beginVerificacionWebIfRequired(session, event.channel);
  if (webVerification) return webVerification;
  const documento = readTrimmedText(event);

  if (!isValidDocumentoFormat(documento)) {
    return buildResult(session, [sendText(INVALID_DOCUMENT_TEXT)]);
  }

  const next = cloneSession(session);
  next.slots[SlotKey.CITA_DNI_PENDING] = documento;
  next.state = SessionState.CITA_VALIDATE_PENDING;
  return buildResult(next, [validateUserQuery(documento)]);
}

export function handleValidatePending(session: Session, event: QueryResultEvent): HandlerResult {
  const result = event.result as { status: string; twofaId?: string };
  const next = cloneSession(session);

  if (result.status === ValidateUserStatus.VALID && isString(result.twofaId)) {
    next.slots[SlotKey.CITA_TWOFA_ID] = result.twofaId;
    next.state = SessionState.CITA_AWAITING_OTP;
    return buildResult(next, [sendText(ASK_OTP_TEXT)]);
  }

  if (result.status === ValidateUserStatus.NO_INSURANCE) {
    return buildResult({ state: SessionState.CITA_NO_INSURANCE_CLOSED, slots: {}, counters: {} }, [sendText(NO_INSURANCE_TEXT)]);
  }

  if (result.status === ValidateUserStatus.ERROR) {
    delete next.slots[SlotKey.CITA_DNI_PENDING];
    next.state = SessionState.CITA_AWAITING_DNI;
    return buildResult(next, [sendText(TURN_FAILURE_TEXT)]);
  }

  const checks = (next.counters[CounterKey.CITA_REGISTRATION_CHECKS] ?? 0) + 1;
  next.counters[CounterKey.CITA_REGISTRATION_CHECKS] = checks;

  if (checks >= MAX_REGISTRATION_CHECKS) {
    next.state = SessionState.CITA_REGISTRATION_REJECTED;
    return buildResult(next, [sendText(REGISTRATION_REJECTED_TEXT)]);
  }

  next.state = SessionState.CITA_REGISTRATION_WAIT;
  const introText = checks === 1 ? REGISTRATION_FIRST_MISS_TEXT : REGISTRATION_SECOND_MISS_TEXT;
  return buildResult(next, [
    sendMinsaDigitalCta(introText, MINSADIGITAL_BUTTON_TEXT, MINSA_DIGITAL_LOGIN_PATH),
    registrationRetryButtons(REGISTRATION_WAIT_TEXT),
  ]);
}

export function handleRegistrationWait(session: Session, event: InboundEvent): HandlerResult {
  const replyId = readTappedId(event);

  if (replyId === RegistrationButtonId.CANCEL) return askToLeave(session, "local");

  const webVerification = beginVerificacionWebIfRequired(session, event.channel);
  if (webVerification) return webVerification;

  const isRetry = replyId === RegistrationButtonId.RETRY;

  if (!isRetry) {
    return buildResult(session, [registrationRetryButtons(REGISTRATION_RETRY_PROMPT_TEXT)]);
  }

  const next = cloneSession(session);
  next.state = SessionState.CITA_VALIDATE_PENDING;
  return buildResult(next, [validateUserQuery(slotText(next.slots, SlotKey.CITA_DNI_PENDING))]);
}

function failOtpAttempt(session: Session): HandlerResult {
  const next = cloneSession(session);
  const attempts = (next.counters[CounterKey.CITA_OTP_ATTEMPTS] ?? 0) + 1;
  next.counters[CounterKey.CITA_OTP_ATTEMPTS] = attempts;

  if (attempts >= MAX_OTP_ATTEMPTS) {
    next.state = SessionState.CITA_OTP_LOCKED;
    return buildResult(next, [sendText(OTP_LOCKED_TEXT)]);
  }

  next.state = SessionState.CITA_AWAITING_OTP;
  return buildResult(next, [sendText(codigoIncorrectoText(MAX_OTP_ATTEMPTS - attempts))]);
}

export function handleAwaitingOtp(session: Session, event: InboundEvent): HandlerResult {
  const webVerification = beginVerificacionWebIfRequired(session, event.channel);
  if (webVerification) return webVerification;
  const code = readTrimmedText(event);

  if (!isValidOtpFormat(code)) {
    return failOtpAttempt(session);
  }

  const next = cloneSession(session);
  next.state = SessionState.CITA_VERIFY_PENDING;
  return buildResult(next, [
    query(QueryKind.VERIFY_CODE, {
      twofaId: slotText(next.slots, SlotKey.CITA_TWOFA_ID),
      code,
      numeroDocumento: slotText(next.slots, SlotKey.CITA_DNI_PENDING),
    }),
  ]);
}

export { continueCitaAfterVerification };

export function handleVerifyPending(session: Session, event: QueryResultEvent): HandlerResult {
  const result = event.result as { status: string; token?: string };
  const next = cloneSession(session);

  if (result.status === VerifyCodeStatus.VERIFIED && isString(result.token)) {
    const dni = next.slots[SlotKey.CITA_DNI_PENDING];
    delete next.slots[SlotKey.CITA_DNI_PENDING];
    delete next.slots[SlotKey.CITA_TWOFA_ID];
    delete next.counters[CounterKey.CITA_REGISTRATION_CHECKS];
    delete next.counters[CounterKey.CITA_OTP_ATTEMPTS];

    next.slots[SlotKey.CITA_BEARER] = result.token;
    next.slots[SlotKey.CITA_DNI] = dni ?? null;

    return continueVerifiedFlow(next);
  }

  if (result.status === VerifyCodeStatus.ERROR) {
    next.state = SessionState.CITA_AWAITING_OTP;
    return buildResult(next, [sendText(TURN_FAILURE_TEXT)]);
  }

  return failOtpAttempt(session);
}

export function continueVerifiedFlow(session: Session): HandlerResult {
  const next = cloneSession(session);
  if (next.slots[SlotKey.POST_LOGIN_FLOW] === PostLoginFlow.REFERENCIAS) {
    delete next.slots[SlotKey.CITA_RESUME_STATE];
    if (!isDemoReferenciaDni(stringOrUndefined(next.slots[SlotKey.CITA_DNI]))) return startReferenciasLookup(next);
    delete next.slots[SlotKey.POST_LOGIN_FLOW];
    delete next.slots[SlotKey.CITA_DISTRITO_HINT_TEXT];
    return offerDemoReferencias(next);
  }

  const resumeState = next.slots[SlotKey.CITA_RESUME_STATE];
  if (resumeState) {
    delete next.slots[SlotKey.CITA_RESUME_STATE];
    return resumeAfterReverification(next, resumeState);
  }

  return continueCitaAfterVerification(next);
}
