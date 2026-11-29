import { SessionState } from "@/lib/enums/session-state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  messages: new Map<string, { contenido?: string; procesadoEn: Date | null }>(),
  repeated: vi.fn(),
  answer: vi.fn(),
  create: vi.fn(),
  receivedAt: undefined as Date | undefined,
  revoked: undefined as Error | undefined,
  sessionState: "cita_awaiting_web_verification" as SessionState,
}));

vi.mock("@/lib/db/persistence", () => ({ isDatabaseEnabled: () => true }));
vi.mock("@/lib/db/actor", () => ({
  ACTOR_EXTERNO_META: "externo:meta",
  actorCiudadano: (waId: string) => `ciudadano:${waId}`,
  declararActor: async () => 0,
}));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
    usuario: { upsert: async () => ({ id: "usuario-privado" }) },
    mensaje: {
      create: state.create,
      findUnique: async ({ where }: { where: { waMessageId: string } }) => state.messages.get(where.waMessageId),
      updateMany: async ({ where }: { where: { waMessageId: string } }) => {
        const stored = state.messages.get(where.waMessageId);
        if (stored) stored.procesadoEn = new Date("2026-11-27T12:00:00Z");
        return { count: Number(stored !== undefined) };
      },
    },
  },
}));
vi.mock("@/lib/fsm/session/turn-lock", () => ({ withTurnLock: (_waId: string, turn: () => Promise<unknown>) => turn() }));
vi.mock("@/lib/fsm/session/session-store", () => ({
  findSession: async () => ({ state: state.sessionState }),
  getSession: async () => ({ state: state.sessionState, slots: {}, counters: {} }),
}));
vi.mock("@/lib/whatsapp/inbound/entrada-durable-context", () => ({
  hasEntradaDurableContext: () => true,
  assertEntradaDurableActive: async () => {
    if (state.revoked) throw state.revoked;
  },
  getEntradaDurableReceivedAt: () => state.receivedAt,
}));
vi.mock("@/lib/whatsapp/inbound/postgres-inbound-buffer", () => ({
  createPostgresInboundBuffer: () => ({ wasRepeated: state.repeated }),
}));
vi.mock("@/lib/whatsapp/inbound/inbound-coalescer", () => ({ createInboundCoalescer: () => ({}) }));
vi.mock("@/lib/whatsapp/webhook/answer", () => ({
  answerMessage: state.answer,
  sendFixedReply: vi.fn(),
  answerFailure: vi.fn(),
}));
vi.mock("@/lib/whatsapp/whatsapp-send", () => ({ sendTypingIndicator: vi.fn() }));

import { processValue } from "@/lib/whatsapp/webhook/process";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
  vi.clearAllMocks();
  state.messages.clear();
  state.receivedAt = undefined;
  state.revoked = undefined;
  state.sessionState = SessionState.CITA_AWAITING_WEB_VERIFICATION;
  state.create.mockImplementation(async ({ data }: { data: { waMessageId: string; contenido?: string } }) => {
    state.messages.set(data.waMessageId, { contenido: data.contenido, procesadoEn: null });
  });
  state.repeated.mockImplementation(async (_userId: string, messageId: string, content: string) =>
    [...state.messages.entries()].some(([id, stored]) => id !== messageId && stored.contenido === content && stored.procesadoEn !== null),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("durable duplicate detection with private message storage", () => {
  it("passes the injected custody and clock to the WhatsApp answer path", async () => {
    const custody = { captureSolicitudBeforeVinculo: vi.fn(), purgeCustodiaAfterCheckpoint: vi.fn() };
    const now = vi.fn(() => Date.parse("2026-11-27T12:00:00Z"));
    const message = {
      id: "vinculo-runtime",
      from_user_id: "chat-privado",
      timestamp: "1795780800",
      type: "text",
      text: { body: "continuar" },
    };

    await processValue({ messages: [message] }, { now, custody });

    expect(state.answer).toHaveBeenCalledExactlyOnceWith(message, "usuario-privado", expect.anything(), { custody });
    expect(now).toHaveBeenCalled();
  });
  it("answers distinct verification codes even when their stored text is equally redacted", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    for (const [id, text] of [
      ["primer-codigo", "1234"],
      ["otro-codigo", "5678"],
    ])
      await processValue(
        { messages: [{ id, from_user_id: "chat-privado", timestamp: "1795780800", type: "text", text: { body: text } }] },
        { now: Date.now },
      );

    expect(state.messages.get("primer-codigo")?.contenido).toBe(state.messages.get("otro-codigo")?.contenido);
    expect(state.answer).toHaveBeenCalledTimes(2);
    expect(state.repeated).not.toHaveBeenCalled();
  });

  it("does not discard a repeated free text while its coalescing window is active", async () => {
    state.sessionState = SessionState.MAIN_MENU;
    for (const id of ["primer-texto", "otro-texto"])
      await processValue(
        {
          messages: [{ id, from_user_id: "chat-privado", timestamp: "1795780800", type: "text", text: { body: "hola" } }],
        },
        { now: Date.now },
      );

    expect(state.answer).toHaveBeenCalledTimes(2);
    expect(state.repeated).not.toHaveBeenCalled();
  });
  it("does not persist a message after the durable entry permission was revoked", async () => {
    const error = new TypeError("revoked entry fixture");
    state.revoked = error;

    await expect(
      processValue(
        {
          messages: [
            { id: "mensaje-revocado", from_user_id: "chat-privado", timestamp: "1795780800", type: "text", text: { body: "hola" } },
          ],
        },
        { now: Date.now },
      ),
    ).rejects.toBe(error);

    expect(state.create).not.toHaveBeenCalled();
    expect(state.answer).not.toHaveBeenCalled();
  });

  it.each([
    { receivedAt: "2026-11-27T12:00:00Z", drainedAt: "2026-11-27T12:10:00Z", answers: 1 },
    { receivedAt: "2026-11-27T12:10:00Z", drainedAt: "2026-11-27T12:10:00Z", answers: 0 },
  ])("judges obsolescence when the entry arrived, not after its queue wait: %j", async ({ receivedAt, drainedAt, answers }) => {
    state.receivedAt = new Date(receivedAt);
    vi.setSystemTime(new Date(drainedAt));

    await processValue(
      {
        messages: [{ id: "mensaje-demora", from_user_id: "chat-privado", timestamp: "1795780800", type: "text", text: { body: "hola" } }],
      },
      { now: Date.now },
    );

    expect(state.answer).toHaveBeenCalledTimes(answers);
    expect(state.messages.get("mensaje-demora")?.procesadoEn).not.toBeNull();
  });

  it.each([
    { enabled: "true", text: "Continuar verificación MINSA-" + "A".repeat(43), answers: 2 },
    { enabled: "false", text: "Continuar verificación MINSA-" + "A".repeat(43), answers: 2 },
    { enabled: "true", text: "1234", answers: 2 },
    { enabled: "true", text: "12345678", answers: 2 },
    { enabled: "false", text: "1234", answers: 1 },
    { enabled: "true", text: "26/11/2026", answers: 2 },
  ])("deduplicates only an unchanged stored text: $enabled / $text", async ({ enabled, text, answers }) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", enabled);
    const send = (id: string) =>
      processValue(
        {
          messages: [{ id, from_user_id: "chat-privado", timestamp: "1795780800", type: "text", text: { body: text } }],
        },
        { now: Date.now },
      );

    await send("mensaje-inicial");
    await send("mensaje-repetido");

    expect(state.answer).toHaveBeenCalledTimes(answers);
    if (answers === 1) expect(state.repeated.mock.calls[0]?.[2]).toBe(text);
    else expect(state.repeated).not.toHaveBeenCalled();
    expect(state.messages.get("mensaje-repetido")?.procesadoEn).not.toBeNull();
  });
});
