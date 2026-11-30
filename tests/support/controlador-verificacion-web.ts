import { InternalEventType } from "@/lib/enums/internal-event-type";
import type { HandleEvent, HandlerResult, Session } from "@/lib/fsm/core/types";
import { getVerificacionWebFlow } from "@/lib/fsm/routing/verificacion-web";

export function handleVerificacionEventFixture(
  session: Session,
  event: HandleEvent,
  continueVerifiedFlow: (session: Session) => HandlerResult,
) {
  const queryEvent =
    event.type === InternalEventType.QUERY_RESULT ? { ...event, result: { consulta: event.queryKind, resultado: event.result } } : event;
  return getVerificacionWebFlow().handleAwaitingVerificacionWeb(session, queryEvent, continueVerifiedFlow);
}
