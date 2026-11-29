import { isVerificacionWebEnabled } from "@/lib/config/features";
import { VERIFICACION_VINCULO_MESSAGE_PATTERN } from "@/lib/constants/regex/verificacion";
import { VERIFICACION_WEB_NO_PENDING_REQUEST_TEXT } from "@/lib/constants/textos/verificacion-web";
import { InboundEventType } from "@/lib/enums/inbound-event-type";
import { SessionState } from "@/lib/enums/session-state";
import { buildResult, sendText } from "@/lib/fsm/core/handlers-shared";
import type { HandleEvent, HandlerResult, Session } from "@/lib/fsm/core/types";
import { createVerificacionWebFlow } from "@/lib/fsm/flows/cita/steps/identity/verificacion-web";
import { serviceCatalog } from "@/lib/services/service-catalog";

let verificationFlow: ReturnType<typeof createVerificacionWebFlow> | undefined;

export function getVerificacionWebFlow(): ReturnType<typeof createVerificacionWebFlow> {
  verificationFlow ??= createVerificacionWebFlow({ isEnabled: isVerificacionWebEnabled, services: serviceCatalog });
  return verificationFlow;
}

export function beginVerificacionWebIfRequired(session: Session, channel: Session["channel"]): HandlerResult | undefined {
  const currentSession = { ...session, channel };
  const flow = getVerificacionWebFlow();
  if (!flow.requiresVerificacionWeb(currentSession)) return undefined;
  return flow.beginVerificacionWeb(currentSession);
}

export function rejectUnexpectedVerificacionBinding(
  session: Session,
  event: { type: HandleEvent["type"]; text?: string },
): HandlerResult | undefined {
  if (
    session.state === SessionState.CITA_AWAITING_WEB_VERIFICATION ||
    event.type !== InboundEventType.TEXT ||
    !VERIFICACION_VINCULO_MESSAGE_PATTERN.test(event.text ?? "")
  )
    return undefined;
  return buildResult(session, [sendText(VERIFICACION_WEB_NO_PENDING_REQUEST_TEXT)]);
}
