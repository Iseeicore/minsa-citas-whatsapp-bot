import { VERIFICACION_VINCULO_MESSAGE_PATTERN } from "@/lib/constants/regex/verificacion";
import {
  VERIFICACION_WEB_BUTTONS,
  VERIFICACION_WEB_CANCEL_BUTTONS,
  VERIFICACION_WEB_CANCELLATION_FAILED_TEXT,
  VERIFICACION_WEB_DISABLED_TEXT,
  VERIFICACION_WEB_LINK_BUTTON_TEXT,
  VERIFICACION_WEB_LINK_TEXT,
  VERIFICACION_WEB_UNAVAILABLE_TEXT,
  VERIFICACION_WEB_VINCULO_FAILED_TEXT,
  VERIFICACION_WEB_WAIT_TEXT,
} from "@/lib/constants/textos/verificacion-web";
import { VERIFICACION_EFFECTIVE_CANCELLATION_OUTCOMES } from "@/lib/constants/verificacion/solicitud";
import { VerificacionWebButtonId } from "@/lib/enums/botones/verificacion-web-button-id";
import { CounterKey } from "@/lib/enums/counter-key";
import { InternalEventType } from "@/lib/enums/internal-event-type";
import { PostLoginFlow } from "@/lib/enums/post-login-flow";
import { QueryKind } from "@/lib/enums/query-kind";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import {
  buildResult,
  cloneSession,
  query,
  readTappedId,
  readTypedText,
  sendButtons,
  sendCtaUrl,
  sendText,
} from "@/lib/fsm/core/handlers-shared";
import { slotText } from "@/lib/fsm/core/slot-readers";
import type { HandleEvent, HandlerResult, QueryResultEvent, Session } from "@/lib/fsm/core/types";
import { abandonCita } from "@/lib/fsm/flows/cita/steps/exit/exit-core";
import { detectExitIntent } from "@/lib/fsm/parsing/selection/exit-intent";
import { normalizeText } from "@/lib/fsm/parsing/text/text";
import { omitSolicitudVerificacionSlots } from "@/lib/fsm/session/solicitud-verificacion-slots";
import type { VerificacionEmissionResult } from "@/lib/types/verificacion/verificacion-web-service.types";
import type { VerificacionVinculoResult } from "@/lib/types/verificacion/vinculo-verificacion-service.types";

import { VERIFICACION_NONCE_CAPTURE_INDEX } from "@/lib/constants/limits/verificacion";
import { VerificacionQueryField } from "@/lib/enums/verificacion/verificacion-query-field";
import { isVerificacionQueryResultEvent } from "@/lib/fsm/core/verificacion-web-query";
import type { VerificacionWebFlowDependencies } from "@/lib/types/verificacion/verificacion-web-flow.types";
import type { VerificacionQueryResult } from "@/lib/types/verificacion/verificacion-web-query.types";
import { isEnumMember } from "@/lib/utils/type-guards";

type VerifiedFlowContinuation = (session: Session) => HandlerResult;

function withVerificacionCheckpoint(result: HandlerResult): HandlerResult {
  return { ...result, persistBeforeSend: true };
}

function requiresVerificacionWeb(dependencies: VerificacionWebFlowDependencies, session: Session): boolean {
  return dependencies.isEnabled() && session.channel === SessionChannel.WHATSAPP;
}

function showVerificacionControls(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  text: string = VERIFICACION_WEB_WAIT_TEXT,
): HandlerResult {
  const isAvailable = requiresVerificacionWeb(dependencies, session);
  return withVerificacionCheckpoint(
    buildResult(session, [
      sendButtons(
        isAvailable ? text : VERIFICACION_WEB_DISABLED_TEXT,
        isAvailable ? VERIFICACION_WEB_BUTTONS : VERIFICACION_WEB_CANCEL_BUTTONS,
      ),
    ]),
  );
}

function rejectDisabledVerificacionPurpose(dependencies: VerificacionWebFlowDependencies, session: Session): HandlerResult | undefined {
  const storedPurpose = session.slots[SlotKey.CITA_VERIFICACION_PROPOSITO];
  let proposito = PropositoVerificacion.CITA;
  if (session.slots[SlotKey.POST_LOGIN_FLOW] === PostLoginFlow.REFERENCIAS) proposito = PropositoVerificacion.REFERENCIAS;
  if (isEnumMember(PropositoVerificacion, storedPurpose)) proposito = storedPurpose;
  const service = dependencies.services.forVerificationPurpose(proposito);
  if (service.isEnabled()) return undefined;
  return withVerificacionCheckpoint({
    ...abandonCita(session, SessionState.CITA_AWAITING_WEB_VERIFICATION),
    effects: [sendText(service.disabledReply())],
  });
}

function requestVerificacionLink(session: Session, proposito: PropositoVerificacion, operationId?: string): HandlerResult {
  const nextSession = cloneSession(session);
  nextSession.slots = omitSolicitudVerificacionSlots(nextSession.slots);
  for (const slotKey of [SlotKey.CITA_DNI_PENDING, SlotKey.CITA_TWOFA_ID, SlotKey.CITA_BEARER, SlotKey.CITA_DNI])
    delete nextSession.slots[slotKey];
  nextSession.state = SessionState.CITA_AWAITING_WEB_VERIFICATION;
  const resumeStateCandidate = nextSession.slots[SlotKey.CITA_RESUME_STATE];
  let resumeState = SessionState.CITA_AWAITING_DISTRITO_AI;
  if (proposito === PropositoVerificacion.REFERENCIAS) resumeState = SessionState.REFERENCIA_LOOKUP_PENDING;
  if (isEnumMember(SessionState, resumeStateCandidate)) resumeState = resumeStateCandidate;
  return buildResult(nextSession, [
    query(QueryKind.ISSUE_VERIFICACION_WEB, {
      [VerificacionQueryField.PURPOSE]: proposito,
      [VerificacionQueryField.RESUME_STATE]: resumeState,
      ...(operationId ? { [VerificacionQueryField.OPERATION_ID]: operationId } : {}),
    }),
  ]);
}

function beginVerificacionWeb(session: Session): HandlerResult {
  const proposito =
    session.slots[SlotKey.POST_LOGIN_FLOW] === PostLoginFlow.REFERENCIAS ? PropositoVerificacion.REFERENCIAS : PropositoVerificacion.CITA;
  return requestVerificacionLink(session, proposito);
}

function storeIssuedVerificacionLink(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  emission: VerificacionEmissionResult,
): HandlerResult {
  const rejection = rejectDisabledVerificacionPurpose(dependencies, session);
  if (rejection) return rejection;
  if (emission.tipo !== VerificacionEmissionOutcome.ISSUED)
    return showVerificacionControls(dependencies, session, VERIFICACION_WEB_UNAVAILABLE_TEXT);
  const nextSession = cloneSession(session);
  nextSession.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID] = emission.solicitudId;
  nextSession.slots[SlotKey.CITA_VERIFICACION_OPERACION_ID] = emission.operacionId;
  nextSession.slots[SlotKey.CITA_VERIFICACION_PROPOSITO] = emission.proposito;
  nextSession.slots[SlotKey.CITA_VERIFICACION_GENERACION] = emission.generacion;
  return withVerificacionCheckpoint(
    buildResult(nextSession, [
      sendCtaUrl(VERIFICACION_WEB_LINK_TEXT, VERIFICACION_WEB_LINK_BUTTON_TEXT, emission.url),
      sendButtons(VERIFICACION_WEB_WAIT_TEXT, VERIFICACION_WEB_BUTTONS),
    ]),
  );
}

function requestVerificacionCancellation(session: Session): HandlerResult {
  const solicitudId = slotText(session.slots, SlotKey.CITA_VERIFICACION_SOLICITUD_ID);
  if (!solicitudId) return withVerificacionCheckpoint(abandonCita(session, SessionState.CITA_AWAITING_WEB_VERIFICATION));
  return buildResult(session, [
    query(QueryKind.CANCEL_VERIFICACION_WEB, {
      [VerificacionQueryField.REQUEST_ID]: solicitudId,
      [VerificacionQueryField.OPERATION_ID]: slotText(session.slots, SlotKey.CITA_VERIFICACION_OPERACION_ID),
      [VerificacionQueryField.PURPOSE]: session.slots[SlotKey.CITA_VERIFICACION_PROPOSITO],
      [VerificacionQueryField.GENERATION]: session.slots[SlotKey.CITA_VERIFICACION_GENERACION],
    }),
  ]);
}

function canConfirmVerificacionVinculo(dependencies: VerificacionWebFlowDependencies, session: Session): boolean {
  return session.state === SessionState.CITA_AWAITING_WEB_VERIFICATION && requiresVerificacionWeb(dependencies, session);
}

function resumeWithVerifiedIdentidad(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  vinculo: VerificacionVinculoResult,
  continueVerifiedFlow: VerifiedFlowContinuation,
): HandlerResult {
  const rejection = rejectDisabledVerificacionPurpose(dependencies, session);
  if (rejection) return rejection;
  if (!canConfirmVerificacionVinculo(dependencies, session) || vinculo.tipo !== VerificacionVinculoOutcome.BOUND)
    return showVerificacionControls(dependencies, session, VERIFICACION_WEB_VINCULO_FAILED_TEXT);
  const nextSession = cloneSession(session);
  nextSession.slots = omitSolicitudVerificacionSlots(nextSession.slots);
  nextSession.slots[SlotKey.CITA_BEARER] = vinculo.bearer;
  nextSession.slots[SlotKey.CITA_DNI] = vinculo.documento;
  delete nextSession.slots[SlotKey.CITA_DNI_PENDING];
  delete nextSession.slots[SlotKey.CITA_TWOFA_ID];
  delete nextSession.counters[CounterKey.CITA_REGISTRATION_CHECKS];
  delete nextSession.counters[CounterKey.CITA_OTP_ATTEMPTS];
  return withVerificacionCheckpoint(continueVerifiedFlow(nextSession));
}

function handleVerificacionQueryResult(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  queryResult: VerificacionQueryResult,
  continueVerifiedFlow: VerifiedFlowContinuation,
): HandlerResult {
  switch (queryResult.consulta) {
    case QueryKind.ISSUE_VERIFICACION_WEB:
      return storeIssuedVerificacionLink(dependencies, session, queryResult.resultado);
    case QueryKind.CONFIRM_VERIFICACION_VINCULO:
      return resumeWithVerifiedIdentidad(dependencies, session, queryResult.resultado, continueVerifiedFlow);
    case QueryKind.CANCEL_VERIFICACION_WEB:
      if (VERIFICACION_EFFECTIVE_CANCELLATION_OUTCOMES.has(queryResult.resultado))
        return withVerificacionCheckpoint(abandonCita(session, SessionState.CITA_AWAITING_WEB_VERIFICATION));
      return showVerificacionControls(dependencies, session, VERIFICACION_WEB_CANCELLATION_FAILED_TEXT);
  }
}

function readVerificacionMessage(event: Exclude<HandleEvent, QueryResultEvent>) {
  const text = readTypedText(event);
  const normalizedText = normalizeText(text);
  return {
    text,
    buttonId: readTappedId(event) ?? VERIFICACION_WEB_BUTTONS.find(({ title }) => normalizeText(title) === normalizedText)?.id,
    nonce: VERIFICACION_VINCULO_MESSAGE_PATTERN.exec(text)?.[VERIFICACION_NONCE_CAPTURE_INDEX],
  };
}

function handleVerificacionMessage(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  event: Exclude<HandleEvent, QueryResultEvent>,
): HandlerResult {
  const { text, buttonId, nonce } = readVerificacionMessage(event);
  if (buttonId === VerificacionWebButtonId.CANCEL || detectExitIntent(text)) return requestVerificacionCancellation(session);
  const rejection = rejectDisabledVerificacionPurpose(dependencies, session);
  if (rejection) return rejection;
  if (nonce && canConfirmVerificacionVinculo(dependencies, session))
    return buildResult(session, [query(QueryKind.CONFIRM_VERIFICACION_VINCULO, { [VerificacionQueryField.NONCE]: nonce })]);
  return handleVerificacionResend(dependencies, session, buttonId);
}

function handleVerificacionResend(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  buttonId: string | undefined,
): HandlerResult {
  if (buttonId !== VerificacionWebButtonId.RESEND || !requiresVerificacionWeb(dependencies, session))
    return showVerificacionControls(dependencies, session);
  const proposito = session.slots[SlotKey.CITA_VERIFICACION_PROPOSITO];
  if (!isEnumMember(PropositoVerificacion, proposito)) return beginVerificacionWeb(session);
  return requestVerificacionLink(session, proposito, slotText(session.slots, SlotKey.CITA_VERIFICACION_OPERACION_ID));
}

function handleAwaitingVerificacionWeb(
  dependencies: VerificacionWebFlowDependencies,
  session: Session,
  event: HandleEvent,
  continueVerifiedFlow: VerifiedFlowContinuation,
): HandlerResult {
  if (event.type !== InternalEventType.QUERY_RESULT) return handleVerificacionMessage(dependencies, session, event);
  if (isVerificacionQueryResultEvent(event))
    return handleVerificacionQueryResult(dependencies, session, event.result, continueVerifiedFlow);
  return showVerificacionControls(dependencies, session, VERIFICACION_WEB_CANCELLATION_FAILED_TEXT);
}

export function createVerificacionWebFlow(dependencies: VerificacionWebFlowDependencies) {
  return {
    requiresVerificacionWeb: (session: Session) => requiresVerificacionWeb(dependencies, session),
    beginVerificacionWeb,
    handleAwaitingVerificacionWeb: (session: Session, event: HandleEvent, continueVerifiedFlow: VerifiedFlowContinuation) =>
      handleAwaitingVerificacionWeb(dependencies, session, event, continueVerifiedFlow),
  };
}
