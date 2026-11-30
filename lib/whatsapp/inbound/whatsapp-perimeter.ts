import { findSession, sessionRowExists } from "@/lib/fsm/session/session-store";
import { screenInbound } from "@/lib/security/perimeter";
import { evidenceImageRateLimiter, inboundRateLimiter } from "@/lib/security/rate-limiter";
import type { WhatsAppMessage } from "@/lib/whatsapp/webhook/payload";

export function screenWhatsAppMessage(message: WhatsAppMessage) {
  return screenInbound(
    { waId: message.from_user_id, type: message.type, text: message.text?.body, messageId: message.id },
    {
      limiter: inboundRateLimiter,
      evidenceLimiter: evidenceImageRateLimiter,
      hasSession: sessionRowExists,
      sessionState: async (waId) => (await findSession(waId))?.state,
    },
  );
}
