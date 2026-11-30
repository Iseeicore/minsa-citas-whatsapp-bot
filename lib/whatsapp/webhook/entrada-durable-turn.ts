import { ACTOR_EXTERNO_META, declararActor } from "@/lib/db/actor";
import { prisma } from "@/lib/db/prisma";
import { failureNoticeThrottle } from "@/lib/fsm/core/failure-notice";
import { withTurnLock } from "@/lib/fsm/session/turn-lock";
import { INTERRUPTION_NOTICE_TEXT } from "@/lib/constants/textos/fallas";
import type { LatencyMarks } from "@/lib/observability/inbound-latency";
import { fromUnixSeconds } from "@/lib/time/epoch-seconds";
import type { WhatsappVerificationOptions } from "@/lib/types/verificacion/custodia-verificacion-whatsapp.types";
import { assertEntradaDurableActive, getEntradaDurableReceivedAt } from "@/lib/whatsapp/inbound/entrada-durable-context";
import type { InboundBuffer } from "@/lib/whatsapp/inbound/inbound-buffer";
import { INBOUND_MAX_AGE_MS, INBOUND_REPEAT_WINDOW_MS } from "@/lib/whatsapp/inbound/inbound-policy";
import { answerMessage, sendFixedReply } from "@/lib/whatsapp/webhook/answer";
import type { WhatsAppMessage } from "@/lib/whatsapp/webhook/payload";

type DurableTurn = {
  message: WhatsAppMessage;
  usuarioId: string;
  marks: LatencyMarks;
  windowMs: number;
  buffer: InboundBuffer;
};

async function markEntradaMessageProcessed(messageId: string, nowMs: number): Promise<void> {
  await assertEntradaDurableActive();
  await prisma.$transaction([
    declararActor(ACTOR_EXTERNO_META),
    prisma.mensaje.updateMany({ where: { waMessageId: messageId, procesadoEn: null }, data: { procesadoEn: new Date(nowMs) } }),
  ]);
}

async function isRepeatedDurableInput(turn: DurableTurn, storedContent: string | null | undefined, nowMs: number): Promise<boolean> {
  if (turn.windowMs !== 0 || !storedContent || storedContent !== turn.message.text?.body) return false;
  return turn.buffer.wasRepeated(turn.usuarioId, turn.message.id, storedContent, new Date(nowMs - INBOUND_REPEAT_WINDOW_MS));
}

async function discardObsoleteDurable(turn: DurableTurn, storedContent: string | null | undefined, nowMs: number): Promise<boolean> {
  const { message } = turn;
  const receivedAt = getEntradaDurableReceivedAt()?.getTime() ?? nowMs;
  const stale = receivedAt - fromUnixSeconds(message.timestamp).getTime() > INBOUND_MAX_AGE_MS;
  if (!stale && !(await isRepeatedDurableInput(turn, storedContent, nowMs))) return false;
  await markEntradaMessageProcessed(message.id, nowMs);
  if (stale && failureNoticeThrottle.shouldNotify(message.from_user_id))
    await sendFixedReply(message.from_user_id, INTERRUPTION_NOTICE_TEXT);
  return true;
}

export function createDurableEntradaResponse(turn: DurableTurn, options: WhatsappVerificationOptions): () => Promise<void> {
  return () =>
    withTurnLock(turn.message.from_user_id, async () => {
      await assertEntradaDurableActive();
      const storedMessage = await prisma.mensaje.findUnique({
        where: { waMessageId: turn.message.id },
        select: { procesadoEn: true, contenido: true },
      });
      if (storedMessage?.procesadoEn) return;
      if (await discardObsoleteDurable(turn, storedMessage?.contenido, options.now())) return;
      await answerMessage(turn.message, turn.usuarioId, turn.marks, { custody: options.custody });
      await markEntradaMessageProcessed(turn.message.id, options.now());
    });
}
