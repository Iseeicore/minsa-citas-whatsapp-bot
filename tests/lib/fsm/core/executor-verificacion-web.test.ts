import { VerificacionWebButtonId } from "@/lib/enums/botones/verificacion-web-button-id";
import { InboundEventType } from "@/lib/enums/inbound-event-type";
import { PostLoginFlow } from "@/lib/enums/post-login-flow";
import { SendOutcomeKind } from "@/lib/enums/send-outcome-kind";
import { SendType } from "@/lib/enums/send-type";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { Session } from "@/lib/fsm/core/types";
import { configureLogger } from "@/lib/observability/logger";
import type { VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dobles = vi.hoisted(() => ({
  sesiones: new Map<string, Session>(),
  issueVerificacionLink: vi.fn<VerificacionWebService["issueVerificacionLink"]>(),
  cancelVerificacionRequest: vi.fn<VerificacionWebService["cancelVerificacionRequest"]>(),
  validarDocumento: vi.fn(),
  validarCodigo: vi.fn(),
}));

vi.mock("@/lib/fsm/session/session-store", () => ({
  getSession: async (from: string) => structuredClone(dobles.sesiones.get(from) ?? { state: "main_menu", slots: {}, counters: {} }),
  saveSession: async (from: string, sesion: Session) => {
    dobles.sesiones.set(from, structuredClone(sesion));
  },
}));
vi.mock("@/lib/composition/verificacion-web", () => ({
  getVerificacionWebService: () => ({
    issueVerificacionLink: dobles.issueVerificacionLink,
    cancelVerificacionRequest: dobles.cancelVerificacionRequest,
  }),
}));
vi.mock("@/lib/integrations/minsa/identity", () => ({ validateUser: dobles.validarDocumento, verifyCode: dobles.validarCodigo }));

import { runTurnUnlocked } from "@/lib/fsm/core/executor";

const REMITENTE = "51999000777";
const SOLICITUD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OPERACION = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN = "A".repeat(43);
const URL_PORTAL = `https://responde.example.test/?v=${TOKEN}`;
const evento = (texto: string) => ({ from: REMITENTE, type: InboundEventType.TEXT, text: texto, channel: SessionChannel.WHATSAPP });
const boton = (id: VerificacionWebButtonId) => ({
  from: REMITENTE,
  type: InboundEventType.BUTTON,
  listId: id,
  channel: SessionChannel.WHATSAPP,
});
const esperando = (): Session => ({
  state: SessionState.CITA_AWAITING_WEB_VERIFICATION,
  slots: {
    [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: SOLICITUD,
    [SlotKey.CITA_VERIFICACION_OPERACION_ID]: OPERACION,
    [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion.CITA,
    [SlotKey.CITA_VERIFICACION_GENERACION]: 1,
  },
  counters: {},
  channel: SessionChannel.WHATSAPP,
});

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("DATABASE_ENABLED", "true");
  vi.stubEnv("REFERENCIAS_ENABLED", "true");
  dobles.sesiones.clear();
  vi.clearAllMocks();
  dobles.issueVerificacionLink.mockResolvedValue({
    tipo: VerificacionEmissionOutcome.ISSUED,
    solicitudId: SOLICITUD,
    operacionId: OPERACION,
    generacion: 1,
    proposito: PropositoVerificacion.CITA,
    venceEn: new Date("2030-01-01T00:00:00Z"),
    url: URL_PORTAL,
  });
  dobles.cancelVerificacionRequest.mockResolvedValue(VerificacionSolicitudOutcome.APPLIED);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("turno WhatsApp con verificación web", () => {
  it("emite el enlace de cita y conserva el puntero antes de entregarlo", async () => {
    const vistos: Session[] = [];
    const resultado = await runTurnUnlocked(REMITENTE, evento("agendar cita"), {
      onSend: async () => {
        vistos.push(structuredClone(dobles.sesiones.get(REMITENTE)!));
        return { kind: SendOutcomeKind.SENT_NO_ID };
      },
      onWaitingForQuery: async () => undefined,
    });

    expect(dobles.issueVerificacionLink).toHaveBeenCalledWith({
      waId: REMITENTE,
      proposito: PropositoVerificacion.CITA,
      estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI,
    });
    expect(resultado.sent.some((efecto) => efecto.kind === SendType.CTA_URL && efecto.url === URL_PORTAL)).toBe(true);
    expect(vistos.every((sesion) => sesion.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID] === SOLICITUD)).toBe(true);
    expect(resultado.session).toEqual(dobles.sesiones.get(REMITENTE));
    expect(JSON.stringify(resultado.session)).not.toContain(TOKEN);
    expect(dobles.validarDocumento).not.toHaveBeenCalled();
    expect(dobles.validarCodigo).not.toHaveBeenCalled();
  });

  it.each(["12345678", "000000001", "8462", "0001"])("orienta la entrada espontánea %s sin verificarla ni repetirla", async (entrada) => {
    dobles.sesiones.set(REMITENTE, esperando());

    const resultado = await runTurnUnlocked(REMITENTE, evento(entrada));

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(JSON.stringify(resultado.sent)).not.toContain(entrada);
    expect(dobles.issueVerificacionLink).not.toHaveBeenCalled();
    expect(dobles.validarDocumento).not.toHaveBeenCalled();
    expect(dobles.validarCodigo).not.toHaveBeenCalled();
  });

  it("conserva la operación al solicitar una generación nueva", async () => {
    dobles.sesiones.set(REMITENTE, esperando());
    dobles.issueVerificacionLink.mockResolvedValueOnce({
      tipo: VerificacionEmissionOutcome.ISSUED,
      solicitudId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      operacionId: OPERACION,
      generacion: 2,
      proposito: PropositoVerificacion.CITA,
      venceEn: new Date("2030-01-01T00:00:00Z"),
      url: URL_PORTAL,
    });

    const resultado = await runTurnUnlocked(REMITENTE, boton(VerificacionWebButtonId.RESEND));

    expect(dobles.issueVerificacionLink).toHaveBeenCalledWith(expect.objectContaining({ waId: REMITENTE, operacionId: OPERACION }));
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_GENERACION]).toBe(2);
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID]).not.toBe(SOLICITUD);
    expect(JSON.stringify(resultado.session)).not.toContain(TOKEN);
  });

  it("revoca y guarda el cierre antes de la despedida", async () => {
    dobles.sesiones.set(REMITENTE, esperando());
    const enviar = vi.fn(async () => {
      expect(dobles.cancelVerificacionRequest).toHaveBeenCalledOnce();
      expect(dobles.sesiones.get(REMITENTE)?.state).toBe(SessionState.CITA_ABANDONED);
      return { kind: SendOutcomeKind.SENT_NO_ID } as const;
    });

    const resultado = await runTurnUnlocked(REMITENTE, boton(VerificacionWebButtonId.CANCEL), {
      onSend: enviar,
      onWaitingForQuery: async () => undefined,
    });

    expect(resultado.session.state).toBe(SessionState.CITA_ABANDONED);
    expect(resultado.session.slots).toEqual({});
    expect(enviar).toHaveBeenCalled();
  });

  it("mantiene la espera si la revocación no pudo confirmarse", async () => {
    dobles.sesiones.set(REMITENTE, esperando());
    dobles.cancelVerificacionRequest.mockResolvedValueOnce(VerificacionSolicitudOutcome.CONFLICT);

    const resultado = await runTurnUnlocked(REMITENTE, boton(VerificacionWebButtonId.CANCEL));

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID]).toBe(SOLICITUD);
    expect(resultado.sent.some((efecto) => efecto.kind === SendType.BUTTONS)).toBe(true);
  });

  it("permite cancelar una solicitud existente después de apagar los flags", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    vi.stubEnv("REFERENCIAS_ENABLED", "false");
    const sesion = esperando();
    sesion.slots[SlotKey.POST_LOGIN_FLOW] = PostLoginFlow.REFERENCIAS;
    sesion.slots[SlotKey.CITA_VERIFICACION_PROPOSITO] = PropositoVerificacion.REFERENCIAS;
    dobles.sesiones.set(REMITENTE, sesion);

    const resultado = await runTurnUnlocked(REMITENTE, boton(VerificacionWebButtonId.CANCEL));

    expect(dobles.cancelVerificacionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ waId: REMITENTE, proposito: PropositoVerificacion.REFERENCIAS }),
    );
    expect(resultado.session.state).toBe(SessionState.CITA_ABANDONED);
    expect(dobles.issueVerificacionLink).not.toHaveBeenCalled();
  });

  it("no cae al pedido de documento si la emisión está deshabilitada", async () => {
    dobles.issueVerificacionLink.mockResolvedValueOnce({ tipo: VerificacionEmissionOutcome.UNAVAILABLE });

    const resultado = await runTurnUnlocked(REMITENTE, evento("agendar cita"));

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(resultado.sent.every((efecto) => efecto.kind !== SendType.CTA_URL)).toBe(true);
    expect(dobles.validarDocumento).not.toHaveBeenCalled();
  });

  it("conserva diagnóstico del turno sin token ni código espontáneo en el logger final", async () => {
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea) });
    try {
      await runTurnUnlocked(REMITENTE, evento("agendar cita"));
      await runTurnUnlocked(REMITENTE, evento("8462"));

      expect(lineas.some((linea) => linea.includes('"service":"database"'))).toBe(true);
      expect(lineas.join("\n")).not.toContain(TOKEN);
      expect(lineas.join("\n")).not.toContain("8462");
    } finally {
      restaurar();
    }
  });
});
