import { VERIFICACION_VINCULO_PREFIX } from "@/lib/constants/regex/verificacion";
import { InternalEventType } from "@/lib/enums/internal-event-type";
import { PostLoginFlow } from "@/lib/enums/post-login-flow";
import { QueryKind } from "@/lib/enums/query-kind";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import type { HandleEvent, QueryResultEvent, Session } from "@/lib/fsm/core/types";
import { continueVerifiedFlow } from "@/lib/fsm/flows/cita/steps/identity/identity";
import { beginReverification } from "@/lib/fsm/flows/cita/steps/identity/reverification";
import { beginCita } from "@/lib/fsm/routing/flow-entry";
import { handleVerificacionEventFixture } from "@/tests/support/controlador-verificacion-web";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NONCE = generateVerificacionTokenFixture(() => Buffer.alloc(32, 7)).token;
const SESION: Session = {
  state: SessionState.CITA_AWAITING_WEB_VERIFICATION,
  channel: "whatsapp",
  slots: {
    [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: "solicitud-vinculo",
    [SlotKey.CITA_VERIFICACION_OPERACION_ID]: "operacion-vinculo",
    [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion.CITA,
    [SlotKey.CITA_VERIFICACION_GENERACION]: 2,
  },
  counters: {},
};
const MENSAJE = { from: "chat-original", channel: "whatsapp", type: "text", text: `${VERIFICACION_VINCULO_PREFIX}${NONCE}` } as const;
const RESPUESTA: QueryResultEvent = {
  from: MENSAJE.from,
  channel: MENSAJE.channel,
  type: InternalEventType.QUERY_RESULT,
  queryKind: QueryKind.CONFIRM_VERIFICACION_VINCULO,
  result: { tipo: VerificacionVinculoOutcome.BOUND, documento: "45678912", bearer: "bearer-ficticio" },
};
const manejar = (sesion: Session, evento: HandleEvent) => handleVerificacionEventFixture(sesion, evento, continueVerifiedFlow);

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("TERMINOS_ENABLED", "false");
});
afterEach(() => vi.unstubAllEnvs());

describe("confirmación de identidad desde el chat original", () => {
  it("solicita el vínculo solo con el nonce, manteniendo la referencia del lado del servidor", () => {
    const resultado = manejar(SESION, MENSAJE);

    expect(resultado.effects).toEqual([{ kind: QueryKind.CONFIRM_VERIFICACION_VINCULO, payload: { nonce: NONCE } }]);
    expect(resultado.session).toEqual(SESION);
    expect(JSON.stringify(resultado.session)).not.toContain(NONCE);
  });

  it("habilita el contexto y retoma el distrito sin imponer un estado de reanudación", () => {
    const resultado = manejar(SESION, RESPUESTA);

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_DISTRITO_AI);
    expect(resultado.session.slots[SlotKey.CITA_BEARER]).toBe("bearer-ficticio");
    expect(resultado.session.slots[SlotKey.CITA_DNI]).toBe("45678912");
    expect(resultado.session.slots[SlotKey.CITA_RESUME_STATE]).toBeUndefined();
    expect(resultado.persistBeforeSend).toBe(true);
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_SOLICITUD_ID]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_OPERACION_ID]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_PROPOSITO]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_VERIFICACION_GENERACION]).toBeUndefined();
  });

  it("una cita nueva después de referencias no reutiliza su propósito ni operación al reautenticar", () => {
    const referencia = manejar({ ...SESION, slots: { ...SESION.slots, [SlotKey.POST_LOGIN_FLOW]: PostLoginFlow.REFERENCIAS } }, RESPUESTA);
    const cita = beginCita(referencia.session.slots, {}, "Continuar", "whatsapp");
    expect(cita.effects.find((efecto) => efecto.kind === QueryKind.ISSUE_VERIFICACION_WEB)).toMatchObject({
      payload: { proposito: PropositoVerificacion.CITA },
    });
    const autenticada = manejar(cita.session, RESPUESTA);
    const reautenticacion = beginReverification(autenticada.session, SessionState.CITA_HORA_PENDING);
    expect(reautenticacion.effects[0]).toMatchObject({ payload: { proposito: PropositoVerificacion.CITA } });
    expect(reautenticacion.effects[0]).not.toHaveProperty("payload.operacionId");
    expect(reautenticacion.session.slots[SlotKey.CITA_VERIFICACION_OPERACION_ID]).toBeUndefined();
  });

  it("reutiliza la continuación de referencias", () => {
    const resultado = manejar({ ...SESION, slots: { ...SESION.slots, [SlotKey.POST_LOGIN_FLOW]: PostLoginFlow.REFERENCIAS } }, RESPUESTA);

    expect(resultado.session.state).toBe(SessionState.REFERENCIA_LOOKUP_PENDING);
    expect(resultado.effects[0].kind).toBe(QueryKind.LIST_REFERENCES);
    expect(resultado.persistBeforeSend).toBe(true);
  });

  it("reutiliza el punto exacto de reanudación sin duplicar el flujo de catálogos", () => {
    const resultado = manejar(
      { ...SESION, slots: { ...SESION.slots, [SlotKey.CITA_RESUME_STATE]: SessionState.CITA_FECHA_PENDING } },
      RESPUESTA,
    );

    expect(resultado.session.state).toBe(SessionState.CITA_FECHA_PENDING);
    expect(resultado.effects.some((efecto) => efecto.kind === QueryKind.LIST_FECHAS)).toBe(true);
    expect(resultado.persistBeforeSend).toBe(true);
  });

  it.each([VerificacionVinculoOutcome.REJECTED, VerificacionVinculoOutcome.UNAVAILABLE])("no autentica un resultado %s", (tipo) => {
    const resultado = manejar(SESION, { ...RESPUESTA, result: { tipo } });

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(resultado.session.slots[SlotKey.CITA_BEARER]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_DNI]).toBeUndefined();
  });

  it.each(["continuar verificación MINSA-", "Continuar verificacion MINSA-", "Continuar verificación MINSA- "])(
    "no interpreta un prefijo distinto: %s",
    (prefijo) => {
      expect(
        manejar(SESION, { ...MENSAJE, text: `${prefijo}${NONCE}` }).effects.some(
          (efecto) => efecto.kind === QueryKind.CONFIRM_VERIFICACION_VINCULO,
        ),
      ).toBe(false);
    },
  );

  it("no confirma con la bandera apagada", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");

    expect(manejar(SESION, MENSAJE).effects.some((efecto) => efecto.kind === QueryKind.CONFIRM_VERIFICACION_VINCULO)).toBe(false);
  });

  it("no confirma desde otro canal ni desde un estado distinto a la espera", () => {
    expect(
      manejar({ ...SESION, channel: "web" }, { ...MENSAJE, channel: "web" }).effects.some(
        (efecto) => efecto.kind === QueryKind.CONFIRM_VERIFICACION_VINCULO,
      ),
    ).toBe(false);
    expect(
      manejar({ ...SESION, state: SessionState.CITA_AWAITING_DNI }, MENSAJE).effects.some(
        (efecto) => efecto.kind === QueryKind.CONFIRM_VERIFICACION_VINCULO,
      ),
    ).toBe(false);
  });
});
