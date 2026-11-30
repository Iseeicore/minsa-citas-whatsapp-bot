import { TipoMensajeId } from "@/lib/enums/tipo-mensaje-id";
import type { PendingInbound } from "@/lib/whatsapp/inbound/inbound-buffer";
import { createInboundCoalescer } from "@/lib/whatsapp/inbound/inbound-coalescer";
import { describe, expect, it, vi } from "vitest";

const NOW_MS = Date.parse("2026-11-27T12:00:00Z");
const nonceMessage = "Continuar verificación MINSA-" + "A".repeat(43);

function createCoalescerFixture() {
  const rows: PendingInbound[] = [
    {
      usuarioId: "usuario",
      waMessageId: "hola",
      contenido: "hola",
      tipoMensajeId: TipoMensajeId.TEXTO,
      mediaId: null,
      fechaHora: new Date(NOW_MS),
      arrivedAt: new Date(NOW_MS),
    },
    {
      usuarioId: "usuario",
      waMessageId: "nonce",
      contenido: "[redacted]",
      tipoMensajeId: TipoMensajeId.TEXTO,
      mediaId: null,
      fechaHora: new Date(NOW_MS),
      arrivedAt: new Date(NOW_MS),
    },
  ];
  const buffer = {
    claim: vi.fn().mockResolvedValue(rows),
    discard: vi.fn(),
    wasRepeated: vi.fn().mockResolvedValue(true),
    summarize: vi.fn().mockResolvedValue({ count: 2, oldestArrivedAt: new Date(NOW_MS), newestWaMessageId: "hola" }),
    expireStale: vi.fn(),
  };
  const answer = vi.fn();
  const coalescer = createInboundCoalescer({
    buffer,
    answer,
    now: () => NOW_MS,
    sleep: vi.fn(),
    runTurn: async (_sender, turn) => turn(),
    notifyStale: vi.fn(),
    reportFailure: vi.fn(),
    canGroupStoredText: (text) => !text.includes("[redacted]"),
  });
  return { buffer, answer, coalescer };
}

describe("private originals in the inbound coalescer", () => {
  it("delivers the original nonce separately from any stored masked or adjacent message", async () => {
    const { coalescer, answer, buffer } = createCoalescerFixture();
    const message = { id: "nonce", from_user_id: "chat", timestamp: "1795780800", type: "text", text: { body: nonceMessage } };

    await coalescer.handle({ message, usuarioId: "usuario", windowMs: 0, requiresOriginalMessage: true });

    expect(answer).toHaveBeenCalledExactlyOnceWith({ message }, "usuario", undefined);
    expect(buffer.wasRepeated).not.toHaveBeenCalled();
    expect(buffer.claim).not.toHaveBeenCalled();
    expect(buffer.discard).toHaveBeenCalledExactlyOnceWith("nonce");
  });

  it("excludes another private row from a normal grouped turn and preserves its original for its own handler", async () => {
    const { coalescer, answer } = createCoalescerFixture();
    await coalescer.handle({
      message: { id: "hola", from_user_id: "chat", timestamp: "1795780800", type: "text", text: { body: "hola" } },
      usuarioId: "usuario",
      windowMs: 1500,
    });
    await coalescer.handle({
      message: { id: "nonce", from_user_id: "chat", timestamp: "1795780800", type: "text", text: { body: nonceMessage } },
      usuarioId: "usuario",
      windowMs: 0,
      requiresOriginalMessage: true,
    });

    expect(answer.mock.calls.map(([turn]) => turn.message.text?.body)).toEqual(["hola", nonceMessage]);
  });
});
