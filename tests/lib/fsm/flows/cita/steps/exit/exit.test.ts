import { ExitButtonId } from "@/lib/enums/botones/exit-button-id";
import { QueryKind } from "@/lib/enums/query-kind";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { handle } from "@/lib/fsm/core/handlers";
import type { InboundEvent, Session } from "@/lib/fsm/core/types";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("retorno desde la confirmación de salida", () => {
  it.each([SessionState.CITA_AWAITING_DNI, SessionState.CITA_AWAITING_OTP])(
    "retoma mediante el portal una espera antigua %s sin pedir datos por WhatsApp",
    (estado) => {
      vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
      const sesion: Session = {
        state: estado,
        channel: "whatsapp",
        slots: { [SlotKey.CITA_DNI_PENDING]: "12345678", [SlotKey.CITA_TWOFA_ID]: "twofa-reservado" },
        counters: {},
      };
      const mensaje: InboundEvent = { from: "chat-salida-prueba", channel: "whatsapp", type: "text", text: "salir" };
      const salida = handle(sesion, mensaje).session;

      const resultado = handle(salida, { ...mensaje, type: "button", listId: ExitButtonId.NO, text: undefined });

      expect(salida.state).toBe(SessionState.CITA_AWAITING_EXIT_CONFIRM);
      expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
      expect(resultado.effects).toEqual([
        {
          kind: QueryKind.ISSUE_VERIFICACION_WEB,
          payload: expect.objectContaining({ estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI }),
        },
      ]);
      expect(JSON.stringify(resultado)).not.toMatch(/12345678|twofa-reservado/);
    },
  );
});
