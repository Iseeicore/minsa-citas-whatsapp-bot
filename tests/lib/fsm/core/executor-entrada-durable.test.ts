import { QueryKind } from "@/lib/enums/query-kind";
import { SendOutcomeKind } from "@/lib/enums/send-outcome-kind";
import { SendType } from "@/lib/enums/send-type";
import { SessionState } from "@/lib/enums/session-state";
import { buildResult } from "@/lib/fsm/core/handlers-shared";
import type { HandlerResult, QueryEffect, SendEffect, Session } from "@/lib/fsm/core/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dobles = vi.hoisted(() => ({ guardar: vi.fn(), manejar: vi.fn(), validar: vi.fn() }));
vi.mock("@/lib/fsm/session/session-store", () => ({
  getSession: async () => ({ state: "main_menu", slots: {}, counters: {} }),
  saveSession: dobles.guardar,
}));
vi.mock("@/lib/fsm/core/handlers", () => ({ handle: dobles.manejar }));
vi.mock("@/lib/integrations/minsa/identity", () => ({ validateUser: dobles.validar, verifyCode: vi.fn() }));

import { runTurnUnlocked } from "@/lib/fsm/core/executor";

const SESION: Session = { state: SessionState.MAIN_MENU, slots: {}, counters: {} };
const EVENTO = { from: "chat-guardia", channel: "web" as const, type: "text" as const, text: "continuar" };
const TEXTO: SendEffect = { kind: SendType.TEXT, text: "Mensaje de prueba" };
const CONSULTA: QueryEffect = { kind: QueryKind.VALIDATE_USER, payload: { numeroDocumento: "12345678", tipoDocumento: "01" } };
const inicio = (efectos: (SendEffect | QueryEffect)[], previo = false): HandlerResult => ({
  ...buildResult(SESION, efectos),
  ...(previo ? { persistBeforeSend: true } : {}),
});

beforeEach(() => {
  vi.clearAllMocks();
  dobles.guardar.mockResolvedValue(undefined);
  dobles.validar.mockResolvedValue({ status: "valid", twofaId: "desafio-prueba" });
  dobles.manejar.mockReturnValue(inicio([]));
});

describe("guardia genérica antes de ejecutar efectos", () => {
  it.each([
    ["consulta", [CONSULTA], false],
    ["envío", [TEXTO], false],
    ["guardado previo", [TEXTO], true],
    ["guardado final", [], false],
  ] as const)("detiene %s antes de producir efectos si se pierde la autorización", async (_nombre, efectos, previo) => {
    const error = new Error("guardia rechazada de prueba");
    const enviar = vi.fn(async () => ({ kind: SendOutcomeKind.SENT_NO_ID }) as const);
    const guardia = vi.fn(async () => {
      throw error;
    });

    await expect(
      runTurnUnlocked(
        EVENTO.from,
        EVENTO,
        { onBeforeEffect: guardia, onSend: enviar, onWaitingForQuery: async () => undefined },
        inicio([...efectos], previo),
      ),
    ).rejects.toBe(error);

    expect(dobles.validar).not.toHaveBeenCalled();
    expect(enviar).not.toHaveBeenCalled();
    expect(dobles.guardar).not.toHaveBeenCalled();
  });

  it("comprueba cada envío y cada guardado sin decidir por estados o clases de consulta", async () => {
    const orden: string[] = [];
    dobles.guardar.mockImplementation(async () => {
      orden.push("guardar");
    });
    const enviar = vi.fn(async () => {
      orden.push("enviar");
      return { kind: SendOutcomeKind.SENT_NO_ID } as const;
    });
    const guardia = vi.fn(async () => {
      orden.push("guardia");
    });

    await runTurnUnlocked(
      EVENTO.from,
      EVENTO,
      { onBeforeEffect: guardia, onSend: enviar, onWaitingForQuery: async () => undefined },
      inicio([TEXTO, TEXTO], true),
    );

    expect(orden).toEqual(["guardia", "guardar", "guardia", "enviar", "guardia", "enviar", "guardia", "guardar"]);
  });

  it("vuelve a comprobar la autorización entre dos envíos y detiene el segundo", async () => {
    const error = new Error("guardia perdida de prueba");
    const guardia = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(error);
    const enviar = vi.fn(async () => ({ kind: SendOutcomeKind.SENT_NO_ID }) as const);

    await expect(
      runTurnUnlocked(
        EVENTO.from,
        EVENTO,
        { onBeforeEffect: guardia, onSend: enviar, onWaitingForQuery: async () => undefined },
        inicio([TEXTO, TEXTO]),
      ),
    ).rejects.toBe(error);

    expect(enviar).toHaveBeenCalledOnce();
    expect(dobles.guardar).not.toHaveBeenCalled();
  });

  it("conserva el orden del flujo anterior si no se proporciona la guardia", async () => {
    const orden: string[] = [];
    dobles.guardar.mockImplementation(async () => {
      orden.push("guardar");
    });

    await runTurnUnlocked(
      EVENTO.from,
      EVENTO,
      {
        onSend: async () => {
          orden.push("enviar");
          return { kind: SendOutcomeKind.SENT_NO_ID };
        },
        onWaitingForQuery: async () => undefined,
      },
      inicio([TEXTO]),
    );

    expect(orden).toEqual(["enviar", "guardar"]);
  });
});
