import { VERIFICACION_VINCULO_PREFIX } from "@/lib/constants/regex/verificacion";
import { VERIFICACION_WEB_NO_PENDING_REQUEST_TEXT } from "@/lib/constants/textos/verificacion-web";
import { SendType } from "@/lib/enums/send-type";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { handle } from "@/lib/fsm/core/handlers";
import type { Session } from "@/lib/fsm/core/types";
import { handleFirstContact } from "@/lib/fsm/routing/first-contact";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NONCE = generateVerificacionTokenFixture(() => Buffer.alloc(32, 7)).token;
const TEXTO = `${VERIFICACION_VINCULO_PREFIX}${NONCE}`;

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("SANDBOX_USE_REAL_AI", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("control de vinculación fuera de una espera autorizada", () => {
  it.each([SessionState.MAIN_MENU, SessionState.CITA_AWAITING_DISTRITO_AI])(
    "preserva %s sin consultar IA, identidad ni citas",
    (estado) => {
      const sesion: Session = { state: estado, channel: "whatsapp", slots: { [SlotKey.CITA_BEARER]: "credencial-previa" }, counters: {} };

      const resultado = handle(sesion, { from: "otro-chat", channel: "whatsapp", type: "text", text: TEXTO });

      expect(resultado.session).toEqual(sesion);
      expect(resultado.effects).toEqual([{ kind: SendType.TEXT, text: VERIFICACION_WEB_NO_PENDING_REQUEST_TEXT }]);
      expect(JSON.stringify(resultado)).not.toContain(NONCE);
    },
  );

  it("no conserva ni interpreta el nonce enviado por otra conversación en su primer contacto", () => {
    const resultado = handleFirstContact(TEXTO, "whatsapp");

    expect(resultado.session.state).toBe(SessionState.MAIN_MENU);
    expect(resultado.session.slots).toEqual({});
    expect(resultado.effects).toEqual([{ kind: SendType.TEXT, text: VERIFICACION_WEB_NO_PENDING_REQUEST_TEXT }]);
    expect(JSON.stringify(resultado)).not.toContain(NONCE);
  });
});
