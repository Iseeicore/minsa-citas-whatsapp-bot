import type { TurnResult } from "@/lib/fsm/core/executor";
import type { Session } from "@/lib/fsm/core/types";
import type { VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dobles = vi.hoisted(() => ({
  sesiones: new Map<string, Session>(),
  ejecutar: vi.fn<() => Promise<TurnResult>>(),
  purgar: vi.fn<VerificacionWebService["purgeCompletedVerificacionCustody"]>(),
}));
vi.mock("@/lib/fsm/session/session-store", () => ({
  findSession: async (waId: string) => ({ state: dobles.sesiones.get(waId)?.state }),
  getSession: async (waId: string) => structuredClone(dobles.sesiones.get(waId)),
  saveSession: vi.fn(),
}));
vi.mock("@/lib/fsm/core/executor", () => ({ runTurnUnlocked: dobles.ejecutar }));
vi.mock("@/lib/whatsapp/whatsapp-send", () => ({
  sendTypingIndicator: vi.fn(),
  sendAndRecordEffect: vi.fn(),
  sendWhatsAppEffect: vi.fn(),
  logSendFailure: vi.fn(),
}));

import { VERIFICACION_VINCULO_PREFIX } from "@/lib/constants/regex/verificacion";
import { SendType } from "@/lib/enums/send-type";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { TurnHooks } from "@/lib/fsm/core/executor";
import { configureLogger } from "@/lib/observability/logger";
import { answerMessage } from "@/lib/whatsapp/webhook/answer";
import { createCustodiaVerificacionWhatsapp } from "@/lib/whatsapp/webhook/custodia-verificacion-whatsapp";
import { sendAndRecordEffect } from "@/lib/whatsapp/whatsapp-send";

const REMITENTE = "AR.chat-original";
const custody = createCustodiaVerificacionWhatsapp({
  getSession: async (sender) => structuredClone(dobles.sesiones.get(sender) ?? { state: SessionState.MAIN_MENU, slots: {}, counters: {} }),
  assertDurableEntry: async () => undefined,
  purgeCompletedVerificacionCustody: dobles.purgar,
});
const ESPERA: Session = {
  state: SessionState.CITA_AWAITING_WEB_VERIFICATION,
  slots: {
    [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: "00000000-0000-4000-8000-000000000001",
    [SlotKey.CITA_VERIFICACION_OPERACION_ID]: "00000000-0000-4000-8000-000000000002",
    [SlotKey.CITA_VERIFICACION_GENERACION]: 1,
    [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion.CITA,
  },
  counters: {},
};
const AUTENTICADA: Session = {
  state: SessionState.CITA_AWAITING_DISTRITO_AI,
  slots: { [SlotKey.CITA_DNI]: "12345678", [SlotKey.CITA_BEARER]: "credencial-ficticia" },
  counters: {},
};
const MENSAJE = {
  from_user_id: REMITENTE,
  id: "mensaje-original",
  timestamp: "1",
  type: "text",
  text: { body: `${VERIFICACION_VINCULO_PREFIX}${"A".repeat(43)}` },
};

beforeEach(() => {
  vi.clearAllMocks();
  dobles.sesiones.set(REMITENTE, structuredClone(ESPERA));
  dobles.ejecutar.mockImplementation(async () => {
    dobles.sesiones.set(REMITENTE, structuredClone(AUTENTICADA));
    return { sent: [], session: AUTENTICADA };
  });
  dobles.purgar.mockResolvedValue(VerificacionSolicitudOutcome.APPLIED);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("purga después de confirmar la sesión WhatsApp", () => {
  it("usa la referencia anterior aunque el checkpoint final ya la haya limpiado", async () => {
    dobles.purgar.mockImplementation(async (referencia) => {
      expect(dobles.sesiones.get(REMITENTE)).toEqual(AUTENTICADA);
      expect(referencia).toEqual({
        solicitudId: "00000000-0000-4000-8000-000000000001",
        operacionId: "00000000-0000-4000-8000-000000000002",
        generacion: 1,
        proposito: PropositoVerificacion.CITA,
        waId: REMITENTE,
      });
      return VerificacionSolicitudOutcome.APPLIED;
    });
    await answerMessage(MENSAJE, undefined, undefined, { custody });
    expect(dobles.purgar).toHaveBeenCalledOnce();
  });

  it("conserva la custodia si falla el guardado o la consulta, y la purga al repetir correctamente", async () => {
    const error = new TypeError("fallo de guardado simulado");
    dobles.ejecutar.mockRejectedValueOnce(error);
    await expect(answerMessage(MENSAJE, undefined, undefined, { custody })).rejects.toBe(error);
    expect(dobles.sesiones.get(REMITENTE)).toEqual(ESPERA);
    expect(dobles.purgar).not.toHaveBeenCalled();
    await answerMessage(MENSAJE, undefined, undefined, { custody });
    expect(dobles.purgar).toHaveBeenCalledOnce();
  });

  it.each(["durante el turno", "después del turno"])("purga la custodia ya confirmada aunque falle Graph %s", async (fase) => {
    vi.useFakeTimers();
    const error = new TypeError("fallo de Graph simulado");
    const efecto = { kind: SendType.TEXT, text: "Identidad verificada" } as const;
    vi.mocked(sendAndRecordEffect).mockRejectedValueOnce(error);
    dobles.ejecutar.mockImplementationOnce(async (...argumentos: unknown[]) => {
      dobles.sesiones.set(REMITENTE, structuredClone(AUTENTICADA));
      const hooks = argumentos[2] as TurnHooks;
      if (fase === "durante el turno") await hooks.onSend(efecto);
      return { sent: [efecto], session: AUTENTICADA };
    });

    const rechazo = expect(answerMessage(MENSAJE, undefined, undefined, { custody })).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await rechazo;

    expect(sendAndRecordEffect).toHaveBeenCalledOnce();
    expect(dobles.purgar).toHaveBeenCalledOnce();
    expect(dobles.sesiones.get(REMITENTE)).toEqual(AUTENTICADA);
  });

  it.each([SessionState.CITA_AWAITING_WEB_VERIFICATION, SessionState.CITA_ABANDONED])(
    "no purga sin contexto autenticado final en %s",
    async (state) => {
      dobles.ejecutar.mockResolvedValue({ sent: [], session: { state, slots: {}, counters: {} } });
      await answerMessage(MENSAJE, undefined, undefined, { custody });
      expect(dobles.purgar).not.toHaveBeenCalled();
    },
  );

  it("un fallo posterior de purga no revierte la sesión ni filtra datos en el diagnóstico", async () => {
    const error = new TypeError("SQL reservado 12345678 credencial-MARCADOR");
    dobles.purgar.mockRejectedValue(error);
    const lineas: string[] = [];
    const restaurar = configureLogger({ level: "warn", sink: (_nivel, linea) => lineas.push(linea) });
    try {
      await answerMessage(MENSAJE, undefined, undefined, { custody });
      expect(dobles.sesiones.get(REMITENTE)).toEqual(AUTENTICADA);
      expect(dobles.purgar).toHaveBeenCalledOnce();
      expect(JSON.parse(lineas[0])).toMatchObject({ event: "verificacion.purge_failed", diagnostico: { sourceType: "TypeError" } });
      expect(lineas.join("\n")).not.toMatch(/SQL reservado|12345678|credencial-MARCADOR/);
    } finally {
      restaurar();
    }
  });
});
