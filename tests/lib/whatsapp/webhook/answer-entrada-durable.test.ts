import { InboundMediaKind } from "@/lib/enums/inbound-media-kind";
import { MediaFailure } from "@/lib/enums/media-failure";
import { SendType } from "@/lib/enums/send-type";
import { SessionState } from "@/lib/enums/session-state";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import type { TurnHooks } from "@/lib/fsm/core/executor";
import { withHttpSignal } from "@/lib/http/request-context";
import { withEntradaDurableContext } from "@/lib/whatsapp/inbound/entrada-durable-context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dobles = vi.hoisted(() => ({ buscar: vi.fn(), guardar: vi.fn(), enviar: vi.fn(), ejecutar: vi.fn(), descargar: vi.fn() }));
vi.mock("@/lib/whatsapp/whatsapp-media", () => ({ downloadWhatsAppMediaAsDataUri: dobles.descargar }));
vi.mock("@/lib/fsm/session/session-store", () => ({ findSession: dobles.buscar, saveSession: dobles.guardar }));
vi.mock("@/lib/fsm/core/executor", () => ({ runTurnUnlocked: dobles.ejecutar }));
vi.mock("@/lib/whatsapp/whatsapp-send", () => ({
  sendTypingIndicator: vi.fn(async () => undefined),
  sendAndRecordEffect: dobles.enviar,
  sendWhatsAppEffect: vi.fn(),
  logSendFailure: vi.fn(),
}));

import { answerMessage } from "@/lib/whatsapp/webhook/answer";

const mensaje = (texto: string): Parameters<typeof answerMessage>[0] => ({
  from_user_id: "chat-durable",
  id: "mensaje-durable",
  timestamp: "1700000000",
  type: "text",
  text: { body: texto },
});

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("REFERENCIAS_ENABLED", "true");
  vi.clearAllMocks();
  dobles.buscar.mockResolvedValue(undefined);
  dobles.ejecutar.mockImplementation(async (_from: string, _evento: unknown, hooks?: TurnHooks) => {
    await hooks?.onBeforeEffect?.();
    await hooks?.onSend({ kind: SendType.TEXT, text: "Respuesta de prueba" });
    return { sent: [], session: { state: "main_menu", slots: {}, counters: {} } };
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("conexión de la entrada durable con la respuesta WhatsApp", () => {
  it("rechaza una descarga tardía después de cancelar el procesamiento sin entrar al motor", async () => {
    const cancelacion = new AbortController();
    const error = new InvalidEntradaDurableError(EntradaDurableErrorCode.LEASE_EXPIRED);
    const descarga = { kind: InboundMediaKind.FAILURE, failure: MediaFailure.UNREADABLE } as const;
    let terminarDescarga: () => void = () => undefined;
    let avisarInicio: () => void = () => undefined;
    const iniciada = new Promise<void>((resolve) => {
      avisarInicio = resolve;
    });
    dobles.descargar.mockImplementation(
      () =>
        new Promise<typeof descarga>((resolve) => {
          terminarDescarga = () => resolve(descarga);
          avisarInicio();
        }),
    );
    dobles.buscar.mockResolvedValue({ state: SessionState.INCIDENCIA_AWAITING_FOTO });
    const asegurar = vi.fn(async () => undefined);
    const procesamiento = withHttpSignal(cancelacion.signal, () =>
      withEntradaDurableContext(asegurar, () => answerMessage({ ...mensaje(""), type: "image", image: { id: "imagen-lenta" } }, undefined)),
    );
    await iniciada;
    cancelacion.abort(error);
    terminarDescarga();

    await expect(procesamiento).rejects.toBe(error);
    expect(dobles.ejecutar).not.toHaveBeenCalled();
    expect(dobles.enviar).not.toHaveBeenCalled();
    expect(dobles.guardar).not.toHaveBeenCalled();
  });

  it.each(["primer contacto", "sesión existente"])("detiene el motor con permiso vencido en %s", async (caso) => {
    if (caso === "sesión existente") dobles.buscar.mockResolvedValue({ state: "main_menu" });
    const error = new InvalidEntradaDurableError(EntradaDurableErrorCode.LEASE_EXPIRED);
    const asegurar = vi.fn(async () => {
      throw error;
    });

    await expect(withEntradaDurableContext(asegurar, () => answerMessage(mensaje("agendar cita"), undefined))).rejects.toBe(error);

    expect(asegurar).toHaveBeenCalledOnce();
    expect(dobles.enviar).not.toHaveBeenCalled();
    expect(dobles.guardar).not.toHaveBeenCalled();
  });

  it("protege también el primer contacto que responde sin una consulta del motor", async () => {
    const error = new InvalidEntradaDurableError(EntradaDurableErrorCode.LEASE_EXPIRED);
    const asegurar = vi.fn(async () => {
      throw error;
    });

    await expect(withEntradaDurableContext(asegurar, () => answerMessage(mensaje("hola"), undefined))).rejects.toBe(error);

    expect(dobles.ejecutar).not.toHaveBeenCalled();
    expect(dobles.enviar).not.toHaveBeenCalled();
    expect(dobles.guardar).not.toHaveBeenCalled();
  });
});
