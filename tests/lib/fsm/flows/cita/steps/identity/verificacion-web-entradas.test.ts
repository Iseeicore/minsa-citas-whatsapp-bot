import { QueryKind } from "@/lib/enums/query-kind";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import type { Session } from "@/lib/fsm/core/types";
import { handleAwaitingDni, handleAwaitingOtp, handleRegistrationWait } from "@/lib/fsm/flows/cita/steps/identity/identity";
import { beginReverification } from "@/lib/fsm/flows/cita/steps/identity/reverification";
import { startCitaIdentity } from "@/lib/fsm/flows/cita/steps/terminos/terminos-gate";
import { handleFirstContact } from "@/lib/fsm/routing/first-contact";
import { beginSessionReauth } from "@/lib/fsm/session/session-reauth";
import { afterEach, describe, expect, it, vi } from "vitest";

const sesion: Session = {
  state: SessionState.CITA_AWAITING_DNI,
  channel: "whatsapp",
  slots: {
    [SlotKey.CITA_DNI]: "12345678",
    [SlotKey.CITA_DNI_PENDING]: "12345678",
    [SlotKey.CITA_TWOFA_ID]: "twofa-reservado",
    [SlotKey.CITA_BEARER]: "bearer-reservado",
  },
  counters: {},
};

afterEach(() => vi.unstubAllEnvs());

describe("entradas de verificación web de WhatsApp", () => {
  it.each([
    ["cita", (actual: Session) => startCitaIdentity(actual)],
    ["reverificación", (actual: Session) => beginReverification(actual, SessionState.CITA_FECHA_PENDING)],
    ["sesión vencida", (actual: Session) => beginSessionReauth({ ...actual, state: SessionState.CITA_AWAITING_FECHA_SELECT })],
  ])("emite una consulta de enlace desde %s y retira custodia anterior", (_nombre, iniciar) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");

    const resultado = iniciar(sesion);

    expect(resultado.session.state).toBe("cita_awaiting_web_verification");
    expect(resultado.effects).toContainEqual(expect.objectContaining({ kind: QueryKind.ISSUE_VERIFICACION_WEB }));
    expect(JSON.stringify(resultado)).not.toMatch(/12345678|twofa-reservado|bearer-reservado/);
  });

  it.each([
    ["documento", handleAwaitingDni],
    ["código", handleAwaitingOtp],
    ["registro", handleRegistrationWait],
  ])("reencauza la espera de %s sin procesar el dato recibido", (_nombre, manejar) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");

    const resultado = manejar(sesion, { from: "chat-prueba", channel: "whatsapp", type: "text", text: "12345678" });

    expect(resultado.session.state).toBe("cita_awaiting_web_verification");
    expect(resultado.effects).toContainEqual(expect.objectContaining({ kind: QueryKind.ISSUE_VERIFICACION_WEB }));
    expect(JSON.stringify(resultado)).not.toContain("12345678");
  });

  it("incluye la consulta de referencias desde el primer contacto", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");

    const resultado = handleFirstContact("referencias", "whatsapp");

    expect(resultado.session.state).toBe("cita_awaiting_web_verification");
    expect(resultado.effects).toContainEqual(expect.objectContaining({ kind: QueryKind.ISSUE_VERIFICACION_WEB }));
  });

  it.each(["false", ""])("conserva la solicitud actual de documento con bandera %s", (bandera) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", bandera);

    expect(startCitaIdentity(sesion).session.state).toBe(SessionState.CITA_AWAITING_DNI);
  });

  it("conserva el canal web aunque se active la bandera", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");

    const resultado = startCitaIdentity({ ...sesion, channel: "web" });

    expect(resultado.session.state).not.toBe("cita_awaiting_web_verification");
    expect(resultado.effects.every((efecto) => efecto.kind !== QueryKind.ISSUE_VERIFICACION_WEB)).toBe(true);
  });
});
