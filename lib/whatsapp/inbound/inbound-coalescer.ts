import { TipoMensajeId } from "@/lib/enums/tipo-mensaje-id";
import { WhatsAppMessageType } from "@/lib/enums/whatsapp-message-type";
import type { WhatsAppMessage } from "@/lib/whatsapp/webhook/payload";
import type { InboundBuffer, PendingInbound } from "@/lib/whatsapp/inbound/inbound-buffer";
import type { LatencyMarks } from "@/lib/observability/inbound-latency";
import { fromUnixSeconds, toUnixSeconds } from "@/lib/time/epoch-seconds";
import {
  INBOUND_MAX_AGE_MS,
  INBOUND_MAX_BATCH,
  INBOUND_MAX_WAIT_MS,
  INBOUND_REPEAT_WINDOW_MS,
} from "@/lib/whatsapp/inbound/inbound-policy";

export type InboundTurn = { message: WhatsAppMessage; mediaIds?: string[] };

export type InboundCoalescerDeps = {
  buffer: InboundBuffer;
  runTurn: (waId: string, task: () => Promise<void>) => Promise<void>;
  answer: (turn: InboundTurn, usuarioId: string, marks?: LatencyMarks) => Promise<void>;
  notifyStale: (waId: string) => Promise<void>;
  reportFailure: (waId: string, error: unknown) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  canGroupStoredText?: (text: string) => boolean;
};

export type InboundInput = {
  message: WhatsAppMessage;
  usuarioId: string;
  windowMs: number;
  marks?: LatencyMarks;
  requiresOriginalMessage?: boolean;
};

type Run = { tipo: TipoMensajeId | undefined; rows: PendingInbound[] };

function findGroupedTipo(row: PendingInbound): TipoMensajeId | undefined {
  if (row.tipoMensajeId === TipoMensajeId.IMAGEN) return TipoMensajeId.IMAGEN;
  if (row.tipoMensajeId !== TipoMensajeId.TEXTO || !row.contenido) return undefined;
  return TipoMensajeId.TEXTO;
}

function buildBaseMessage(row: PendingInbound, own: WhatsAppMessage, type: WhatsAppMessageType): WhatsAppMessage {
  return {
    id: row.waMessageId,
    from_user_id: own.from_user_id,
    ...(own.from ? { from: own.from } : {}),
    timestamp: String(toUnixSeconds(row.fechaHora)),
    type,
  };
}

function buildTextTurn(rows: PendingInbound[], own: WhatsAppMessage): InboundTurn {
  const last = rows[rows.length - 1];
  if (rows.length === 1 && last.waMessageId === own.id) return { message: own };
  return {
    message: { ...buildBaseMessage(last, own, WhatsAppMessageType.TEXT), text: { body: rows.map((row) => row.contenido).join("\n") } },
  };
}

function buildImageTurn(rows: PendingInbound[], own: WhatsAppMessage): InboundTurn {
  const mediaIds = rows.map((row) => row.mediaId).filter((mediaId): mediaId is string => !!mediaId);
  const last = rows[rows.length - 1];
  if (rows.length === 1 && last.waMessageId === own.id) return { message: own, mediaIds };
  return { message: { ...buildBaseMessage(last, own, WhatsAppMessageType.IMAGE), image: { id: mediaIds[mediaIds.length - 1] } }, mediaIds };
}

export function groupBatch(rows: PendingInbound[], own: WhatsAppMessage): InboundTurn[] {
  const runs: Run[] = [];
  for (const row of rows) {
    const tipo = findGroupedTipo(row);
    const current = runs[runs.length - 1];
    if (current && tipo !== undefined && current.tipo === tipo) current.rows.push(row);
    else runs.push({ tipo, rows: [row] });
  }

  return runs.flatMap((run): InboundTurn[] => {
    if (run.tipo === TipoMensajeId.TEXTO) return [buildTextTurn(run.rows, own)];
    if (run.tipo === TipoMensajeId.IMAGEN) return [buildImageTurn(run.rows, own)];
    return run.rows.some((row) => row.waMessageId === own.id) ? [{ message: own }] : [];
  });
}

async function answerGroup(deps: InboundCoalescerDeps, turn: InboundTurn, input: InboundInput): Promise<void> {
  try {
    await deps.answer(turn, input.usuarioId, input.marks);
  } catch (error) {
    await deps.reportFailure(input.message.from_user_id, error);
  }
}

async function flush(deps: InboundCoalescerDeps, input: InboundInput): Promise<void> {
  const { message, usuarioId, marks } = input;
  let claimed = 0;
  do {
    claimed = 0;
    await deps.runTurn(message.from_user_id, async () => {
      marks?.mark("lock");
      const rows = await deps.buffer.claim(usuarioId, INBOUND_MAX_BATCH, message.id);
      claimed = rows.length;
      const groupableRows = rows.filter((row) => deps.canGroupStoredText?.(row.contenido ?? "") !== false);
      for (const turn of groupBatch(groupableRows, message)) await answerGroup(deps, turn, input);
    });
  } while (claimed === INBOUND_MAX_BATCH);
}

async function handleUngroupedInput(deps: InboundCoalescerDeps, input: InboundInput, nowMs: number): Promise<boolean> {
  const { message } = input;
  if (nowMs - fromUnixSeconds(message.timestamp).getTime() > INBOUND_MAX_AGE_MS) {
    await deps.buffer.discard(message.id);
    await deps.notifyStale(message.from_user_id);
    return true;
  }
  if (input.requiresOriginalMessage) {
    await deps.runTurn(message.from_user_id, async () => {
      input.marks?.mark("lock");
      await deps.buffer.discard(message.id);
      await answerGroup(deps, { message }, input);
    });
    return true;
  }
  return false;
}

async function discardRepeatedInput(deps: InboundCoalescerDeps, input: InboundInput, nowMs: number): Promise<boolean> {
  const { message, usuarioId, windowMs } = input;
  const text = message.type === "text" ? message.text?.body : undefined;
  if (windowMs !== 0 || !text) return false;
  const since = new Date(nowMs - INBOUND_REPEAT_WINDOW_MS);
  if (!(await deps.buffer.wasRepeated(usuarioId, message.id, text, since))) return false;
  await deps.buffer.discard(message.id);
  return true;
}

async function waitForGrouping(deps: InboundCoalescerDeps, input: InboundInput): Promise<boolean> {
  if (input.windowMs <= 0) return true;
  await deps.sleep(input.windowMs);
  const summary = await deps.buffer.summarize(input.usuarioId);
  if (summary.count === 0 || !summary.oldestArrivedAt) return false;
  const waitedMs = deps.now() - summary.oldestArrivedAt.getTime();
  return summary.newestWaMessageId === input.message.id || waitedMs >= INBOUND_MAX_WAIT_MS;
}

async function handleInboundInput(deps: InboundCoalescerDeps, input: InboundInput): Promise<void> {
  const nowMs = deps.now();
  if (await handleUngroupedInput(deps, input, nowMs)) return;
  if (await discardRepeatedInput(deps, input, nowMs)) return;
  if (!(await waitForGrouping(deps, input))) return;
  input.marks?.mark("window");
  await flush(deps, input);
}

export function createInboundCoalescer(deps: InboundCoalescerDeps) {
  return { handle: (input: InboundInput) => handleInboundInput(deps, input) };
}
