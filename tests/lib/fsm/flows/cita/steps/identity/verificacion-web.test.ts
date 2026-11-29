import { VerificacionWebButtonId } from "@/lib/enums/botones/verificacion-web-button-id";
import { InternalEventType } from "@/lib/enums/internal-event-type";
import { PostLoginFlow } from "@/lib/enums/post-login-flow";
import { QueryKind } from "@/lib/enums/query-kind";
import { SendType } from "@/lib/enums/send-type";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { HandleEvent, InboundEvent, QueryResultEvent, Session } from "@/lib/fsm/core/types";
import { continueVerifiedFlow } from "@/lib/fsm/flows/cita/steps/identity/identity";
import { getVerificacionWebFlow } from "@/lib/fsm/routing/verificacion-web";
import { findLimitViolations } from "@/lib/whatsapp/message-limits";
import { handleVerificacionEventFixture } from "@/tests/support/controlador-verificacion-web";
import { afterEach, describe, expect, it, vi } from "vitest";

const sesion: Session = { state: SessionState.CITA_AWAITING_WEB_VERIFICATION, channel: "whatsapp", slots: {}, counters: {} };
const manejarVerificacionWeb = (sesion: Session, evento: HandleEvent) =>
  handleVerificacionEventFixture(sesion, evento, continueVerifiedFlow);
const emision = {
  tipo: VerificacionEmissionOutcome.ISSUED,
  solicitudId: "solicitud-prueba",
  operacionId: "operacion-prueba",
  proposito: PropositoVerificacion.CITA,
  generacion: 3,
  venceEn: new Date("2026-11-26T20:00:00Z"),
  url: "https://portal.example/?v=token-de-prueba",
};
const respuesta: QueryResultEvent = {
  from: "chat-prueba",
  channel: "whatsapp",
  type: InternalEventType.QUERY_RESULT,
  queryKind: QueryKind.ISSUE_VERIFICACION_WEB,
  result: emision,
};
const mensaje: InboundEvent = { from: "chat-prueba", channel: "whatsapp", type: "text", text: "" };

afterEach(() => vi.unstubAllEnvs());

describe("espera de la verificación web", () => {
  it("ofrece el enlace y guarda exclusivamente la referencia interna de la solicitud", () => {
    const resultado = manejarVerificacionWeb(sesion, respuesta);

    expect(resultado.effects.map((efecto) => efecto.kind)).toEqual([SendType.CTA_URL, SendType.BUTTONS]);
    expect(resultado.session.slots).toEqual({
      [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: emision.solicitudId,
      [SlotKey.CITA_VERIFICACION_OPERACION_ID]: emision.operacionId,
      [SlotKey.CITA_VERIFICACION_PROPOSITO]: emision.proposito,
      [SlotKey.CITA_VERIFICACION_GENERACION]: emision.generacion,
    });
    expect(JSON.stringify(resultado.session)).not.toMatch(/token-de-prueba|https|venceEn/);
    const enlace = resultado.effects.find((efecto) => efecto.kind === SendType.CTA_URL);
    expect(enlace?.buttonText).toBe("Verificar identidad");
    expect(enlace && findLimitViolations(enlace)).toEqual([]);
  });

  it("reenvía manteniendo la operación, el propósito y el punto de reanudación", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    const actual = manejarVerificacionWeb(sesion, respuesta).session;
    actual.slots[SlotKey.CITA_RESUME_STATE] = SessionState.CITA_FECHA_PENDING;

    const resultado = manejarVerificacionWeb(actual, { ...mensaje, type: "button", listId: VerificacionWebButtonId.RESEND });

    expect(resultado.effects).toEqual([
      {
        kind: QueryKind.ISSUE_VERIFICACION_WEB,
        payload: {
          proposito: PropositoVerificacion.CITA,
          estadoReanudacion: SessionState.CITA_FECHA_PENDING,
          operacionId: emision.operacionId,
        },
      },
    ]);
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_OPERACION_ID]).toBeUndefined();
  });

  it("iniciar una verificación descarta referencias antiguas y toma el propósito del flujo actual", () => {
    const actual = manejarVerificacionWeb(sesion, respuesta).session;
    actual.slots[SlotKey.POST_LOGIN_FLOW] = PostLoginFlow.REFERENCIAS;
    const resultado = getVerificacionWebFlow().beginVerificacionWeb(actual);
    expect(resultado.effects[0]).toMatchObject({ payload: { proposito: PropositoVerificacion.REFERENCIAS } });
    expect(resultado.effects[0]).not.toHaveProperty("payload.operacionId");
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_PROPOSITO]).toBeUndefined();
  });

  it("reconoce únicamente la etiqueta exacta normalizada para reenviar por texto", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");

    const resultado = manejarVerificacionWeb(sesion, { ...mensaje, text: "  ENVIAR otro enlace  " });

    expect(resultado.effects[0].kind).toBe(QueryKind.ISSUE_VERIFICACION_WEB);
  });

  it("mantiene el propósito de la solicitud al reenviar aunque cambie otro indicador del menú", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    const actual = manejarVerificacionWeb(sesion, respuesta).session;
    actual.slots[SlotKey.POST_LOGIN_FLOW] = PostLoginFlow.REFERENCIAS;

    const resultado = manejarVerificacionWeb(actual, { ...mensaje, type: "button", listId: VerificacionWebButtonId.RESEND });

    expect(resultado.effects[0]).toMatchObject({ payload: { proposito: PropositoVerificacion.CITA, operacionId: emision.operacionId } });
  });

  it.each(["0001", "1", "12345678", "1234", "ya terminé", "texto libre"])("orienta al portal sin repetir la entrada %s", (texto) => {
    const resultado = manejarVerificacionWeb(sesion, { ...mensaje, text: texto });

    expect(resultado.effects.map((efecto) => efecto.kind)).toEqual([SendType.BUTTONS]);
    expect(JSON.stringify(resultado.effects)).not.toContain(texto);
  });

  it("orienta al portal al recibir archivos", () => {
    expect(manejarVerificacionWeb(sesion, { ...mensaje, type: "image", mediaId: "archivo-prueba" }).effects[0].kind).toBe(SendType.BUTTONS);
  });

  it("conserva la espera y ofrece controles si la emisión no está disponible", () => {
    const resultado = manejarVerificacionWeb(sesion, { ...respuesta, result: { tipo: VerificacionEmissionOutcome.UNAVAILABLE } });

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(resultado.effects.map((efecto) => efecto.kind)).toEqual([SendType.BUTTONS]);
  });

  it("consulta la cancelación con los identificadores vigentes sin copiar el token", () => {
    const actual = manejarVerificacionWeb(sesion, respuesta).session;

    const resultado = manejarVerificacionWeb(actual, { ...mensaje, type: "button", listId: VerificacionWebButtonId.CANCEL });

    expect(resultado.effects).toEqual([
      {
        kind: QueryKind.CANCEL_VERIFICACION_WEB,
        payload: {
          solicitudId: emision.solicitudId,
          operacionId: emision.operacionId,
          proposito: emision.proposito,
          generacion: emision.generacion,
        },
      },
    ]);
  });

  it("permite cancelar una espera sin solicitud emitida", () => {
    expect(manejarVerificacionWeb(sesion, { ...mensaje, text: "Cancelar" }).session.state).toBe(SessionState.CITA_ABANDONED);
  });

  it("cierra con la despedida actual después de confirmar la cancelación", () => {
    const resultado = manejarVerificacionWeb(sesion, {
      ...respuesta,
      queryKind: QueryKind.CANCEL_VERIFICACION_WEB,
      result: VerificacionSolicitudOutcome.APPLIED,
    });

    expect(resultado.session.state).toBe(SessionState.CITA_ABANDONED);
    expect(resultado.session.slots).toEqual({});
    expect(resultado.effects[0].kind).toBe(SendType.TEXT);
  });

  it.each([VerificacionSolicitudOutcome.CONFLICT, VerificacionSolicitudOutcome.NOT_ALLOWED])(
    "no afirma un cierre no confirmado: %s",
    (resultado) => {
      const actual = manejarVerificacionWeb(sesion, { ...respuesta, queryKind: QueryKind.CANCEL_VERIFICACION_WEB, result: resultado });

      expect(actual.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
      expect(actual.effects[0].kind).toBe(SendType.BUTTONS);
    },
  );

  it.each([VerificacionSolicitudOutcome.NOT_FOUND, VerificacionSolicitudOutcome.EXPIRED])(
    "cierra una espera que ya no puede usarse: %s",
    (resultado) => {
      const actual = manejarVerificacionWeb(sesion, { ...respuesta, queryKind: QueryKind.CANCEL_VERIFICACION_WEB, result: resultado });
      expect(actual.session.state).toBe(SessionState.CITA_ABANDONED);
      expect(actual.session.slots).toEqual({});
    },
  );

  it("mantiene referencias, indicios y ausencia de reanudación explícita al iniciar", () => {
    const actual = {
      ...sesion,
      slots: { [SlotKey.POST_LOGIN_FLOW]: PostLoginFlow.REFERENCIAS, [SlotKey.CITA_DISTRITO_HINT_TEXT]: "Lima" },
    };

    const resultado = getVerificacionWebFlow().beginVerificacionWeb(actual);

    expect(resultado.effects).toEqual([
      {
        kind: QueryKind.ISSUE_VERIFICACION_WEB,
        payload: { proposito: PropositoVerificacion.REFERENCIAS, estadoReanudacion: SessionState.REFERENCIA_LOOKUP_PENDING },
      },
    ]);
    expect(resultado.session.slots).toEqual(actual.slots);
    expect(resultado.session.slots[SlotKey.CITA_RESUME_STATE]).toBeUndefined();
  });

  it("no genera enlaces con la bandera apagada y permite cancelar una espera existente", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    const actual = manejarVerificacionWeb(sesion, respuesta).session;

    expect(manejarVerificacionWeb(actual, { ...mensaje, type: "button", listId: VerificacionWebButtonId.RESEND }).effects[0].kind).toBe(
      SendType.BUTTONS,
    );
    expect(manejarVerificacionWeb(actual, { ...mensaje, type: "button", listId: VerificacionWebButtonId.CANCEL }).effects[0].kind).toBe(
      QueryKind.CANCEL_VERIFICACION_WEB,
    );
    const aviso = manejarVerificacionWeb(actual, { ...mensaje, type: "button", listId: VerificacionWebButtonId.RESEND });
    expect(JSON.stringify(aviso.effects)).toContain("no está disponible");
    expect(JSON.stringify(aviso.effects)).not.toContain("solicitar otro enlace");
    const botones = aviso.effects.find((efecto) => efecto.kind === SendType.BUTTONS);
    expect(botones?.buttons.map(({ id }) => id)).toEqual([VerificacionWebButtonId.CANCEL]);
  });
});
