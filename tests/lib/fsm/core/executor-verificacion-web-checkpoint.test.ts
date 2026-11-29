import { HandlerOutcome } from "@/lib/enums/handler-outcome";
import { InboundEventType } from "@/lib/enums/inbound-event-type";
import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { QueryKind } from "@/lib/enums/query-kind";
import { SendOutcomeKind } from "@/lib/enums/send-outcome-kind";
import { SendType } from "@/lib/enums/send-type";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import type { HandlerResult, Session } from "@/lib/fsm/core/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const almacen = vi.hoisted(() => ({ sesiones: new Map<string, Session>(), guardar: vi.fn() }));

vi.mock("@/lib/fsm/session/session-store", () => ({
  getSession: async (from: string) => structuredClone(almacen.sesiones.get(from) ?? { state: "main_menu", slots: {}, counters: {} }),
  saveSession: async (from: string, sesion: Session) => {
    await almacen.guardar();
    almacen.sesiones.set(from, structuredClone(sesion));
  },
}));

import { runTurnUnlocked } from "@/lib/fsm/core/executor";

const REMITENTE = "51999000666";
const TOKEN = "A".repeat(43);
const ESPERA = SessionState.MAIN_MENU;
const evento = { from: REMITENTE, type: InboundEventType.TEXT, text: "continuar", channel: SessionChannel.WHATSAPP };
const inicio = (): HandlerResult => ({
  session: { state: ESPERA, slots: {}, counters: {}, channel: SessionChannel.WHATSAPP },
  effects: [
    { kind: SendType.CTA_URL, text: "Verifica tu identidad", buttonText: "Abrir portal", url: `https://responde.example.test/?v=${TOKEN}` },
  ],
  outcome: HandlerOutcome.CONTINUE,
  persistBeforeSend: true,
});

beforeEach(() => {
  almacen.sesiones.clear();
  almacen.guardar.mockReset();
});

describe("persistencia de la espera externa antes de entregar el enlace", () => {
  it("guarda la espera antes del primer envío al canal", async () => {
    const enviar = vi.fn(async () => {
      expect(almacen.sesiones.get(REMITENTE)?.state).toBe(ESPERA);
      expect(JSON.stringify(almacen.sesiones.get(REMITENTE))).not.toContain(TOKEN);
      return { kind: SendOutcomeKind.SENT_NO_ID } as const;
    });

    await runTurnUnlocked(REMITENTE, evento, { onSend: enviar, onWaitingForQuery: async () => undefined }, inicio());

    expect(enviar).toHaveBeenCalledOnce();
    expect(almacen.sesiones.get(REMITENTE)?.state).toBe(ESPERA);
  });

  it("no entrega el enlace si falla el guardado previo", async () => {
    const fallo = new PersistenciaOperationError(
      PersistenciaErrorCode.UNAVAILABLE,
      new DiagnosticCauseError({ sourceType: "PrismaClientUnknownRequestError", sourceCode: undefined, sourceTrace: undefined }),
    );
    almacen.guardar.mockRejectedValueOnce(fallo);
    const enviar = vi.fn(async () => ({ kind: SendOutcomeKind.SENT_NO_ID }) as const);

    await expect(runTurnUnlocked(REMITENTE, evento, { onSend: enviar, onWaitingForQuery: async () => undefined }, inicio())).rejects.toBe(
      fallo,
    );

    expect(enviar).not.toHaveBeenCalled();
    expect(almacen.sesiones.has(REMITENTE)).toBe(false);
  });

  it("conserva el orden de envío y guardado del flujo anterior", async () => {
    const orden: string[] = [];
    almacen.guardar.mockImplementation(async () => {
      orden.push("guardar");
    });
    const enviar = vi.fn(async () => {
      orden.push("enviar");
      return { kind: SendOutcomeKind.SENT_NO_ID } as const;
    });
    const previo = { ...inicio(), persistBeforeSend: undefined, session: { state: SessionState.MAIN_MENU, slots: {}, counters: {} } };

    await runTurnUnlocked(REMITENTE, evento, { onSend: enviar, onWaitingForQuery: async () => undefined }, previo);

    expect(orden).toEqual(["enviar", "guardar"]);
  });

  it("no decide el orden por el nombre del estado si el flujo no lo solicita", async () => {
    const orden: string[] = [];
    almacen.guardar.mockImplementation(async () => {
      orden.push("guardar");
    });
    const previo = {
      ...inicio(),
      persistBeforeSend: undefined,
      session: { state: SessionState.CITA_AWAITING_WEB_VERIFICATION, slots: {}, counters: {} },
    };

    await runTurnUnlocked(
      REMITENTE,
      evento,
      {
        onSend: async () => {
          orden.push("enviar");
          return { kind: SendOutcomeKind.SENT_NO_ID };
        },
        onWaitingForQuery: async () => undefined,
      },
      previo,
    );

    expect(orden).toEqual(["enviar", "guardar"]);
  });

  it("no traslada la política a una pasada posterior que no solicita guardado previo", async () => {
    const preparado: HandlerResult = {
      session: {
        state: SessionState.CITA_VALIDATE_PENDING,
        slots: { [SlotKey.CITA_DNI_PENDING]: "12345678" },
        counters: {},
      },
      effects: [{ kind: QueryKind.VALIDATE_USER, payload: { numeroDocumento: "12345678", tipoDocumento: TipoDocumento.DNI } }],
      outcome: HandlerOutcome.AWAITING_QUERY,
      persistBeforeSend: true,
    };
    const enviar = vi.fn(async () => {
      expect(almacen.sesiones.has(REMITENTE)).toBe(false);
      return { kind: SendOutcomeKind.SENT_NO_ID } as const;
    });

    await runTurnUnlocked(REMITENTE, evento, { onSend: enviar, onWaitingForQuery: async () => undefined }, preparado);

    expect(enviar).toHaveBeenCalled();
    expect(almacen.sesiones.get(REMITENTE)?.state).toBe(SessionState.CITA_AWAITING_OTP);
    expect(almacen.guardar).toHaveBeenCalledOnce();
  });
});
