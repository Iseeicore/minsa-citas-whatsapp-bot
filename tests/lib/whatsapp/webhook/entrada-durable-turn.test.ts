import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  active: vi.fn(),
  answer: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  stored: { contenido: "hola", procesadoEn: null as Date | null },
}));

vi.mock("@/lib/db/actor", () => ({ ACTOR_EXTERNO_META: "meta", declararActor: async () => undefined }));
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    $transaction: fixture.transaction,
    mensaje: { findUnique: async () => fixture.stored, updateMany: fixture.update },
  },
}));
vi.mock("@/lib/fsm/session/turn-lock", () => ({ withTurnLock: (_sender: string, run: () => Promise<void>) => run() }));
vi.mock("@/lib/whatsapp/inbound/entrada-durable-context", () => ({
  assertEntradaDurableActive: fixture.active,
  getEntradaDurableReceivedAt: () => new Date("2026-11-27T12:00:00Z"),
}));
vi.mock("@/lib/whatsapp/webhook/answer", () => ({ answerMessage: fixture.answer, sendFixedReply: vi.fn() }));

import { createDurableEntradaResponse } from "@/lib/whatsapp/webhook/entrada-durable-turn";
import type { InboundBuffer } from "@/lib/whatsapp/inbound/inbound-buffer";
import { createLatencyMarks } from "@/lib/observability/inbound-latency";

const nowMs = Date.parse("2026-11-27T12:00:01Z");
const message = { id: "message-original", from_user_id: "AR.original", timestamp: "1795780800", type: "text", text: { body: "hola" } };
const buffer: InboundBuffer = {
  wasRepeated: vi.fn().mockResolvedValue(false),
  discard: vi.fn(),
  claim: vi.fn(),
  summarize: vi.fn(),
  expireStale: vi.fn(),
};
const turn = { message, usuarioId: "usuario-original", windowMs: 0, buffer };

beforeEach(() => {
  vi.clearAllMocks();
  fixture.stored = { contenido: "hola", procesadoEn: null };
  fixture.active.mockResolvedValue(undefined);
  fixture.answer.mockResolvedValue(undefined);
  fixture.transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
});
afterEach(() => vi.restoreAllMocks());

describe("durable turn completion", () => {
  it("marks the original message only after answering, using the injected clock", async () => {
    await createDurableEntradaResponse({ ...turn, marks: createLatencyMarks() }, { now: () => nowMs })();

    expect(fixture.answer).toHaveBeenCalledOnce();
    expect(fixture.update).toHaveBeenCalledExactlyOnceWith({
      where: { waMessageId: message.id, procesadoEn: null },
      data: { procesadoEn: new Date(nowMs) },
    });
    expect(fixture.update.mock.invocationCallOrder[0]).toBeGreaterThan(fixture.answer.mock.invocationCallOrder[0]);
  });
  it("does not mark completion if the lease is revoked after delivery", async () => {
    const lostLease = new TypeError("lease fixture revoked");
    fixture.answer.mockImplementation(async () => fixture.active.mockRejectedValue(lostLease));

    await expect(createDurableEntradaResponse({ ...turn, marks: createLatencyMarks() }, { now: () => nowMs })()).rejects.toBe(lostLease);

    expect(fixture.update).not.toHaveBeenCalled();
    expect(fixture.transaction).not.toHaveBeenCalled();
  });
  it("does not deliver or write again when the original message is already processed", async () => {
    fixture.stored.procesadoEn = new Date(nowMs);

    await createDurableEntradaResponse({ ...turn, marks: createLatencyMarks() }, { now: () => nowMs })();

    expect(fixture.answer).not.toHaveBeenCalled();
    expect(fixture.transaction).not.toHaveBeenCalled();
  });
});
