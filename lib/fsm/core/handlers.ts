import { handleCita } from "@/lib/fsm/flows/cita/handlers-cita";
import { handleConsulta } from "@/lib/fsm/flows/consulta/handlers-consulta";
import { handleReferencia } from "@/lib/fsm/flows/referencia/handlers-referencia";
import { channelOf } from "@/lib/fsm/core/channel";
import { handleIncidencia } from "@/lib/fsm/flows/incidencia/handlers-incidencia";
import { TERMINAL_STATES, withNote } from "@/lib/fsm/core/handlers-shared";
import { detectIncidenciaExpiry, detectSessionExpiry } from "@/lib/fsm/session/session-expiry-guard";
import { beginIncidenciaReauth, handleAwaitingIncidenciaReauth } from "@/lib/fsm/flows/incidencia/reauth";
import { SessionExpiryReason } from "@/lib/enums/session-expiry-reason";
import { InboundEventType } from "@/lib/enums/inbound-event-type";
import { handleFirstContact } from "@/lib/fsm/routing/first-contact";
import { disabledServiceReply } from "@/lib/fsm/routing/flow-entry";
import { serviceCatalog } from "@/lib/services/service-catalog";
import { rejectUnexpectedVerificacionBinding } from "@/lib/fsm/routing/verificacion-web";
import { SessionStatePrefix } from "@/lib/enums/session-state-prefix";
import { emergencyCut, isEmergencyTurn } from "@/lib/fsm/flows/emergency/emergency";
import type { HandleEvent, HandlerResult, InboundEvent, QueryResultEvent, Session } from "@/lib/fsm/core/types";
import { handleAwaitingFlowStart, handleMainMenu, handleMainMenuIntentPending, handleReferenciaChoice } from "@/lib/fsm/routing/main-menu";
import { applyLexicalGuard } from "@/lib/fsm/routing/lexical-guard-routing";
import { beginSessionReauth, handleAwaitingReauth } from "@/lib/fsm/session/session-reauth";
import { offerExitIfRequested } from "@/lib/fsm/flows/cita/steps/exit/exit";
import { SessionState } from "@/lib/enums/session-state";
import { UnknownStateError } from "@/lib/errors/unknown-state-error";
import { MissingHandlerResultError } from "@/lib/errors/missing-handler-result-error";
import { textoDeLaPersona } from "@/lib/fsm/parsing/text/inicio-incidencia";
import { InternalEventType } from "@/lib/enums/internal-event-type";
import { handleOtherReferenceClose } from "@/lib/fsm/flows/referencia/other-reference";
import { handleConsultaReferenciasClose, withConsultaReferenciasActions } from "@/lib/fsm/flows/cita/steps/booking/references";
import {
  handleChangeReference,
  referenceChangeReauthSession,
  withReferenceChangeAction,
} from "@/lib/fsm/flows/referencia/change-reference";

export function handle(session: Session, event: HandleEvent, now: number = Date.now()): HandlerResult {
  if (event.type === InboundEventType.TEXT && event.text && isEmergencyTurn(session.state, textoDeLaPersona(event.text))) {
    return emergencyCut(session.state);
  }
  const current: Session = { ...session, channel: event.channel };
  const rejected = rejectUnexpectedVerificacionBinding(current, event);
  if (rejected) return rejected;
  const closed = handleClosedOrUnavailableService(current, event);
  if (closed) return closed;

  return finalizeHandledTurn(handleTurn(current, event, now), current.state);
}

function finalizeHandledTurn(result: HandlerResult | undefined, state: string): HandlerResult {
  if (!result?.session) throw new MissingHandlerResultError(state);
  return withConsultaReferenciasActions(withReferenceChangeAction(result));
}

function handleClosedOrUnavailableService(session: Session, event: HandleEvent): HandlerResult | undefined {
  const owner = serviceCatalog.disabledOwnerOf(session);
  if (owner && !TERMINAL_STATES.has(session.state)) return disabledServiceReply(owner, channelOf(session, event));
  return handleOtherReferenceClose(session, event) ?? handleConsultaReferenciasClose(session, event);
}

function handleTurn(session: Session, event: HandleEvent, now: number): HandlerResult {
  if (session.state === SessionState.CITA_AWAITING_REAUTH && event.type !== InternalEventType.QUERY_RESULT) {
    return handleAwaitingReauth(session, event as InboundEvent);
  }

  if (session.state === SessionState.INCIDENCIA_AWAITING_REAUTH && event.type !== InternalEventType.QUERY_RESULT) {
    return handleAwaitingIncidenciaReauth(session, event as InboundEvent);
  }

  const expiry = detectSessionExpiry(session, event, now);
  if (expiry) {
    return withNote(beginSessionReauth(referenceChangeReauthSession(session, event)), {
      kind: "session_expired",
      level: "warn",
      detail: {
        reason: expiry === SessionExpiryReason.IDLE ? "IDLE_TIMEOUT" : "JWT_EXPIRED",
        state: session.state,
        ...(session.updatedAt ? { idleMs: now - session.updatedAt.getTime() } : {}),
      },
    });
  }

  const incidenciaExpiry = detectIncidenciaExpiry(session, event, now);
  if (incidenciaExpiry) {
    return withNote(beginIncidenciaReauth(session), {
      kind: "session_expired",
      level: "warn",
      detail: {
        reason: "IDLE_TIMEOUT",
        state: session.state,
        ...(session.updatedAt ? { idleMs: now - session.updatedAt.getTime() } : {}),
      },
    });
  }

  const leaving = offerExitIfRequested(session, event);
  if (leaving) return leaving;

  const changingReference = handleChangeReference(session, event);
  if (changingReference) return changingReference;

  const guarded = applyLexicalGuard(session, event);
  if (guarded) return guarded;

  if (TERMINAL_STATES.has(session.state) && event.type !== InternalEventType.QUERY_RESULT) {
    return handleFirstContact(event.type === InboundEventType.TEXT ? event.text : undefined, channelOf(session, event));
  }

  if (session.state === SessionState.MAIN_MENU) {
    return handleMainMenu(session, event as InboundEvent);
  }

  if (session.state === SessionState.MAIN_MENU_INTENT_PENDING) {
    return handleMainMenuIntentPending(session, event as QueryResultEvent);
  }

  if (session.state === SessionState.MAIN_MENU_REFERENCIA_CHOICE) {
    return handleReferenciaChoice(session, event as InboundEvent);
  }

  if (session.state === SessionState.AWAITING_FLOW_START) {
    return handleAwaitingFlowStart(session, channelOf(session, event));
  }

  if (session.state.startsWith(SessionStatePrefix.INCIDENCIA)) {
    return handleIncidencia(session, event);
  }

  if (session.state.startsWith(SessionStatePrefix.CONSULTA)) {
    return handleConsulta(session, event);
  }

  if (session.state.startsWith(SessionStatePrefix.REFERENCIA)) {
    return handleReferencia(session, event);
  }

  if (session.state.startsWith(SessionStatePrefix.CITA)) {
    return handleCita(session, event);
  }

  throw new UnknownStateError("handle", session.state);
}
