import { prisma } from "@/lib/db/prisma";
import { isDatabaseEnabled } from "@/lib/db/persistence";
import { ACTOR_EXTERNO_META, actorCiudadano, declararActor } from "@/lib/db/actor";
import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import { withTurnLock } from "@/lib/fsm/session/turn-lock";
import { failureNoticeThrottle } from "@/lib/fsm/core/failure-notice";
import { findSession, getSession } from "@/lib/fsm/session/session-store";
import { screenWhatsAppMessage } from "@/lib/whatsapp/inbound/whatsapp-perimeter";
import type { PerimeterDecision } from "@/lib/security/perimeter";
import { PerimeterAction } from "@/lib/enums/perimeter-action";
import {
  type WhatsAppContact,
  type WhatsAppMessage,
  type WhatsAppValue,
  mapMessageType,
  mapStatus,
  extractContentAndMedia,
  tapReplyTo,
} from "@/lib/whatsapp/webhook/payload";
import { answerMessage, sendFixedReply, answerFailure } from "@/lib/whatsapp/webhook/answer";
import { sendTypingIndicator } from "@/lib/whatsapp/whatsapp-send";
import { createLatencyMarks, type LatencyMarks } from "@/lib/observability/inbound-latency";
import { deriveTraceId } from "@/lib/observability/tracer";
import { inboundDedupe } from "@/lib/whatsapp/webhook/inbound-dedupe";
import { processBsuidChanges } from "@/lib/whatsapp/webhook/user-id-update";
import { createInboundCoalescer } from "@/lib/whatsapp/inbound/inbound-coalescer";
import { createPostgresInboundBuffer } from "@/lib/whatsapp/inbound/postgres-inbound-buffer";
import { resolveWindowMs } from "@/lib/whatsapp/inbound/inbound-policy";
import { INTERRUPTION_NOTICE_TEXT } from "@/lib/constants/textos/fallas";
import { isObject } from "@/lib/utils/type-guards";
import { hasSandboxPrefix } from "@/lib/utils/session-ids";
import { logger } from "@/lib/observability/logger";
import { tail, redactString } from "@/lib/observability/mask";
import { isVerificacionWebEnabled } from "@/lib/config/features";
import { assertEntradaDurableActive, hasEntradaDurableContext } from "@/lib/whatsapp/inbound/entrada-durable-context";
import { redactWrittenCodigo, redactVerificacionTokens } from "@/lib/utils/privacidad-verificacion";
import { slotText } from "@/lib/fsm/core/slot-readers";
import { SlotKey } from "@/lib/enums/slot-key";
import { fromUnixSeconds } from "@/lib/time/epoch-seconds";
import { createDurableEntradaResponse } from "@/lib/whatsapp/webhook/entrada-durable-turn";
import { VERIFICACION_REDACTED_VALUE } from "@/lib/constants/verificacion/privacidad";
import type { WhatsappVerificationOptions } from "@/lib/types/verificacion/custodia-verificacion-whatsapp.types";

type StagedTurn = { waId: string; messageId: string; respond: () => Promise<void>; marks: LatencyMarks };

const inboundBuffer = createPostgresInboundBuffer();
function createMessageCoalescer(options: WhatsappVerificationOptions) {
  return createInboundCoalescer({
    buffer: inboundBuffer,
    runTurn: withTurnLock,
    answer: (turn, usuarioId, marks) =>
      answerMessage(turn.message, usuarioId, marks, { mediaIds: turn.mediaIds, custody: options.custody }),
    canGroupStoredText: (text) => !text.includes(VERIFICACION_REDACTED_VALUE),
    notifyStale: async (waId) => {
      if (failureNoticeThrottle.shouldNotify(waId)) await sendFixedReply(waId, INTERRUPTION_NOTICE_TEXT);
    },
    reportFailure: answerFailure,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: options.now,
  });
}

async function claimInboundMessage(
  message: WhatsAppMessage,
  usuarioId: string,
  stored: { content: string | undefined; mediaId: string | undefined; timestamp: Date },
): Promise<boolean> {
  try {
    await assertEntradaDurableActive();
    await prisma.$transaction([
      declararActor(actorCiudadano(message.from_user_id)),
      prisma.mensaje.create({
        data: {
          usuarioId,
          direccionMensajeId: DireccionMensajeId.ENTRANTE,
          tipoMensajeId: mapMessageType(message.type),
          contenido: stored.content,
          mediaId: stored.mediaId,
          waMessageId: message.id,
          fechaHora: stored.timestamp,
          entradaDurable: hasEntradaDurableContext(),
        },
      }),
    ]);
    return true;
  } catch (error) {
    if (isObject(error) && "code" in error && error.code === "P2002") return false;
    throw error;
  }
}

function readInboundContactData(message: WhatsAppMessage, contact: WhatsAppContact | undefined) {
  return { profileName: contact?.profile?.name, phoneNumber: message.from ?? contact?.wa_id };
}

async function prepareInboundMessageData(message: WhatsAppMessage, contact: WhatsAppContact | undefined) {
  const { profileName, phoneNumber } = readInboundContactData(message, contact);
  const timestamp = fromUnixSeconds(message.timestamp);
  const { content, mediaId } = extractContentAndMedia(message);

  await assertEntradaDurableActive();
  const [[, usuario], session] = await Promise.all([
    prisma.$transaction([
      declararActor(actorCiudadano(message.from_user_id)),
      prisma.usuario.upsert({
        where: { waId: message.from_user_id },
        create: {
          waId: message.from_user_id,
          phoneNumber: phoneNumber ?? null,
          profileName: profileName ?? null,
          ultimoMensajeEn: timestamp,
        },
        update: {
          ...(phoneNumber ? { phoneNumber } : {}),
          ...(profileName ? { profileName } : {}),
          ultimoMensajeEn: timestamp,
        },
      }),
    ]),
    findSession(message.from_user_id),
  ]);
  return { usuario, session, timestamp, content, mediaId };
}

async function claimPrivateInboundMessage(
  message: WhatsAppMessage,
  usuarioId: string,
  stored: Parameters<typeof claimInboundMessage>[2],
): Promise<{ claimed: boolean; requiresOriginalMessage: boolean }> {
  if (!isVerificacionWebEnabled()) {
    const content = stored.content === undefined ? undefined : redactVerificacionTokens(stored.content);
    return {
      claimed: await claimInboundMessage(message, usuarioId, {
        ...stored,
        content,
      }),
      requiresOriginalMessage: requiresOriginalInboundText(content, stored.content),
    };
  }
  return withTurnLock(message.from_user_id, async () => {
    await assertEntradaDurableActive();
    const session = await getSession(message.from_user_id);
    const content =
      stored.content === undefined
        ? undefined
        : redactWrittenCodigo(redactString(stored.content), session.state, slotText(session.slots, SlotKey.CITA_EXIT_RESUME_STATE));
    return {
      claimed: await claimInboundMessage(message, usuarioId, { ...stored, content }),
      requiresOriginalMessage: requiresOriginalInboundText(content, stored.content),
    };
  });
}

function requiresOriginalInboundText(storedContent: string | undefined, originalText: string | undefined): boolean {
  return storedContent !== originalText || storedContent?.includes(VERIFICACION_REDACTED_VALUE) === true;
}

async function stageInboundMessage(
  message: WhatsAppMessage,
  contact: WhatsAppContact | undefined,
  marks: LatencyMarks,
  options: WhatsappVerificationOptions,
): Promise<(() => Promise<void>) | undefined> {
  if (!isDatabaseEnabled()) {
    if (!inboundDedupe.claim(message.id)) return undefined;
    marks.mark("staged");
    return () =>
      withTurnLock(message.from_user_id, () => {
        marks.mark("lock");
        return answerMessage(message, undefined, marks, { custody: options.custody });
      });
  }

  const { usuario, session, timestamp, content, mediaId } = await prepareInboundMessageData(message, contact);

  const { claimed, requiresOriginalMessage } = await claimPrivateInboundMessage(message, usuario.id, { content, mediaId, timestamp });
  if (!claimed && !hasEntradaDurableContext()) return undefined;

  marks.mark("staged");
  const windowMs = resolveWindowMs({ state: session?.state, type: message.type });
  if (hasEntradaDurableContext())
    return createDurableEntradaResponse({ message, usuarioId: usuario.id, marks, windowMs, buffer: inboundBuffer }, options);
  return () => createMessageCoalescer(options).handle({ message, usuarioId: usuario.id, windowMs, marks, requiresOriginalMessage });
}

async function screenAndStage(
  message: WhatsAppMessage,
  contact: WhatsAppContact | undefined,
  options: WhatsappVerificationOptions,
): Promise<StagedTurn | undefined> {
  const marks = createLatencyMarks();
  const decision: PerimeterDecision = hasEntradaDurableContext()
    ? { action: PerimeterAction.CONTINUE }
    : await screenWhatsAppMessage(message);
  if (decision.action === PerimeterAction.DROP) return undefined;
  if (decision.action === PerimeterAction.REJECT) {
    await sendFixedReply(message.from_user_id, decision.reply);
    return undefined;
  }
  marks.mark("perimeter");

  if (!tapReplyTo(message)) void sendTypingIndicator(message.id);

  const respond = await stageInboundMessage(message, contact, marks, options);
  return respond ? { waId: message.from_user_id, messageId: message.id, respond, marks } : undefined;
}

async function screenAndStageOrAnswerFailure(
  message: WhatsAppMessage,
  contact: WhatsAppContact | undefined,
  options: WhatsappVerificationOptions,
): Promise<StagedTurn | undefined> {
  if (hasEntradaDurableContext()) return screenAndStage(message, contact, options);
  try {
    return await screenAndStage(message, contact, options);
  } catch (error) {
    await answerFailure(message.from_user_id, error);
    return undefined;
  }
}

async function stageWhatsappTurn(
  message: WhatsAppMessage,
  contactsByWaId: ReadonlyMap<string, WhatsAppContact>,
  options: WhatsappVerificationOptions,
): Promise<StagedTurn | undefined> {
  if (message.type === "system") return undefined;
  if (hasSandboxPrefix(message.from_user_id)) {
    logger.warn("webhook.sandbox_id_dropped", { waId: tail(message.from_user_id), messageType: message.type });
    return undefined;
  }
  return screenAndStageOrAnswerFailure(message, contactsByWaId.get(message.from_user_id), options);
}

async function respondToStagedTurn({ waId, messageId, respond, marks }: StagedTurn): Promise<void> {
  try {
    await respond();
  } catch (error) {
    if (hasEntradaDurableContext()) throw error;
    await answerFailure(waId, error);
  } finally {
    marks.finish("inbound.latency", { waId, channel: "whatsapp", traceId: deriveTraceId(waId, messageId) });
  }
}

async function updateWhatsappStatuses(statuses: NonNullable<WhatsAppValue["statuses"]>): Promise<void> {
  for (const status of statuses) {
    const messageStatusId = mapStatus(status.status);
    if (!messageStatusId) continue;
    await assertEntradaDurableActive();
    await prisma.$transaction([
      declararActor(ACTOR_EXTERNO_META),
      prisma.mensaje.updateMany({ where: { waMessageId: status.id }, data: { estadoMensajeId: messageStatusId } }),
    ]);
  }
}

export async function processValue(value: WhatsAppValue, options: WhatsappVerificationOptions): Promise<void> {
  await assertEntradaDurableActive();
  const contactsByWaId = new Map((value.contacts ?? []).map((contact) => [contact.user_id, contact]));
  const staged: StagedTurn[] = [];
  if (isDatabaseEnabled()) await processBsuidChanges(value);
  for (const message of value.messages ?? []) {
    const turn = await stageWhatsappTurn(message, contactsByWaId, options);
    if (turn) staged.push(turn);
  }
  await Promise.all(staged.map(respondToStagedTurn));
  if (isDatabaseEnabled()) await updateWhatsappStatuses(value.statuses ?? []);
}
