import { VERIFICACION_VINCULO_PREFIX } from "@/lib/constants/regex/verificacion";
import { CatalogStatus } from "@/lib/enums/catalog-status";
import { InboundEventType } from "@/lib/enums/inbound-event-type";
import { PostLoginFlow } from "@/lib/enums/post-login-flow";
import { QueryKind } from "@/lib/enums/query-kind";
import { ReferenceStatus } from "@/lib/enums/reference-status";
import { SendOutcomeKind } from "@/lib/enums/send-outcome-kind";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import type { Session } from "@/lib/fsm/core/types";
import type { VinculoVerificacionService } from "@/lib/types/verificacion/vinculo-verificacion-service.types";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dobles = vi.hoisted(() => ({
  sesiones: new Map<string, Session>(),
  confirmVinculoVerificacion: vi.fn<VinculoVerificacionService["confirmVinculoVerificacion"]>(),
  listarReferencias: vi.fn(),
  listarHoras: vi.fn(),
  guardadas: [] as Session[],
  fallarGuardado: false,
}));

vi.mock("@/lib/fsm/session/session-store", () => ({
  getSession: async (from: string) => structuredClone(dobles.sesiones.get(from)),
  saveSession: async (from: string, sesion: Session) => {
    if (dobles.fallarGuardado && sesion.state !== SessionState.CITA_AWAITING_WEB_VERIFICATION) {
      dobles.fallarGuardado = false;
      throw new Error("fallo de guardado simulado");
    }
    dobles.guardadas.push(structuredClone(sesion));
    dobles.sesiones.set(from, structuredClone(sesion));
  },
}));
vi.mock("@/lib/composition/verificacion-web", () => ({
  getVerificacionWebService: () => ({ issueVerificacionLink: vi.fn(), cancelVerificacionRequest: vi.fn() }),
}));
vi.mock("@/lib/composition/vinculo-verificacion-web", () => ({
  getVinculoVerificacionService: () => ({ confirmVinculoVerificacion: dobles.confirmVinculoVerificacion }),
}));
vi.mock("@/lib/integrations/minsa/references", () => ({ listReferences: dobles.listarReferencias }));
vi.mock("@/lib/integrations/minsa/catalog", () => ({ listHoras: dobles.listarHoras }));

import { runTurnUnlocked } from "@/lib/fsm/core/executor";
import { handle } from "@/lib/fsm/core/handlers";

const REMITENTE = "chat-original-vinculo";
const NONCE = generateVerificacionTokenFixture(() => Buffer.alloc(32, 7)).token;
const EVENTO = {
  from: REMITENTE,
  channel: SessionChannel.WHATSAPP,
  type: InboundEventType.TEXT,
  text: `${VERIFICACION_VINCULO_PREFIX}${NONCE}`,
};
const esperando = (): Session => ({
  state: SessionState.CITA_AWAITING_WEB_VERIFICATION,
  channel: SessionChannel.WHATSAPP,
  slots: {
    [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    [SlotKey.CITA_VERIFICACION_OPERACION_ID]: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion.CITA,
    [SlotKey.CITA_VERIFICACION_GENERACION]: 2,
  },
  counters: {},
});

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("DATABASE_ENABLED", "true");
  vi.stubEnv("TERMINOS_ENABLED", "false");
  vi.stubEnv("REFERENCIAS_ENABLED", "true");
  vi.clearAllMocks();
  dobles.fallarGuardado = false;
  dobles.sesiones.clear();
  dobles.guardadas.length = 0;
  dobles.sesiones.set(REMITENTE, esperando());
  dobles.confirmVinculoVerificacion.mockResolvedValue({
    tipo: VerificacionVinculoOutcome.BOUND,
    documento: "45678912",
    bearer: "credencial-ficticia",
  });
  dobles.listarReferencias.mockResolvedValue({ statusReference: ReferenceStatus.EMPTY, data: [] });
});
afterEach(() => vi.unstubAllEnvs());

describe("reanudación del turno después de la vinculación", () => {
  it("abandona la espera de Referencias apagado antes de vincular y guardar el DNI", async () => {
    vi.stubEnv("REFERENCIAS_ENABLED", "false");
    const sesion = esperando();
    sesion.slots[SlotKey.CITA_VERIFICACION_PROPOSITO] = PropositoVerificacion.REFERENCIAS;
    dobles.sesiones.set(REMITENTE, sesion);

    const turno = await runTurnUnlocked(REMITENTE, EVENTO);

    expect(dobles.confirmVinculoVerificacion).not.toHaveBeenCalled();
    expect(dobles.listarReferencias).not.toHaveBeenCalled();
    expect(turno.session.state).toBe(SessionState.CITA_ABANDONED);
    expect(turno.session.slots[SlotKey.CITA_DNI]).toBeUndefined();
    expect(turno.session.slots[SlotKey.CITA_BEARER]).toBeUndefined();
    expect(turno.sent).toContainEqual(expect.objectContaining({ text: expect.stringContaining("Por ahora solo puedo ayudarte") }));
  });

  it("recupera la espera al repetir el nonce si falló guardar la sesión, sin enviar antes del guardado", async () => {
    dobles.fallarGuardado = true;
    const enviar = vi.fn(async () => ({ kind: SendOutcomeKind.SENT_NO_ID }) as const);
    const hooks = { onSend: enviar, onWaitingForQuery: async () => undefined };

    await expect(runTurnUnlocked(REMITENTE, EVENTO, hooks)).rejects.toThrow("fallo de guardado simulado");

    expect(dobles.sesiones.get(REMITENTE)?.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(enviar).not.toHaveBeenCalled();

    const recuperada = await runTurnUnlocked(REMITENTE, EVENTO, hooks);

    expect(dobles.confirmVinculoVerificacion).toHaveBeenCalledTimes(2);
    expect(recuperada.session.state).toBe(SessionState.CITA_AWAITING_DISTRITO_AI);
    expect(recuperada.session.slots[SlotKey.CITA_DNI]).toBe("45678912");
    expect(recuperada.session.slots[SlotKey.CITA_BEARER]).toBe("credencial-ficticia");
    expect(recuperada.session).toEqual(dobles.sesiones.get(REMITENTE));
    expect(JSON.stringify(recuperada.session)).not.toContain(NONCE);
    expect(handle(recuperada.session, EVENTO).effects.some((efecto) => efecto.kind === QueryKind.CONFIRM_VERIFICACION_VINCULO)).toBe(false);
  });

  it("guarda únicamente el resultado final al encadenar la consulta de referencias", async () => {
    const sesion = esperando();
    sesion.slots[SlotKey.POST_LOGIN_FLOW] = PostLoginFlow.REFERENCIAS;
    sesion.slots[SlotKey.CITA_VERIFICACION_PROPOSITO] = PropositoVerificacion.REFERENCIAS;
    dobles.sesiones.set(REMITENTE, sesion);
    const enviar = vi.fn(async () => {
      expect(dobles.sesiones.get(REMITENTE)?.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
      return { kind: SendOutcomeKind.SENT_NO_ID } as const;
    });

    const resultado = await runTurnUnlocked(REMITENTE, EVENTO, { onSend: enviar, onWaitingForQuery: async () => undefined });

    expect(dobles.listarReferencias).toHaveBeenCalledOnce();
    expect(enviar).toHaveBeenCalled();
    expect(resultado.session.state).toBe(SessionState.REFERENCIA_AWAITING_CITA_OFFER);
    expect(resultado.session.slots[SlotKey.CITA_RESUME_STATE]).toBeUndefined();
    expect(dobles.guardadas).toHaveLength(1);
    expect(dobles.sesiones.get(REMITENTE)).toEqual(resultado.session);
  });

  it("conserva la espera y permite repetir el vínculo si falla la consulta tras una reverificación", async () => {
    const sesion = esperando();
    sesion.slots[SlotKey.CITA_RESUME_STATE] = SessionState.CITA_HORA_PENDING;
    sesion.slots[SlotKey.CITA_COD_EESS] = "0005987";
    sesion.slots[SlotKey.CITA_ESPECIALIDAD_ID] = "221303";
    sesion.slots[SlotKey.CITA_FECHA] = "2030-01-02";
    dobles.sesiones.set(REMITENTE, sesion);
    const fallo = new TypeError("fallo de horarios simulado");
    dobles.listarHoras.mockRejectedValueOnce(fallo).mockResolvedValue({ status: CatalogStatus.EMPTY });
    const hooks = {
      onSend: vi.fn(async () => ({ kind: SendOutcomeKind.SENT_NO_ID }) as const),
      onWaitingForQuery: async () => undefined,
    };

    await expect(runTurnUnlocked(REMITENTE, EVENTO, hooks)).rejects.toBe(fallo);

    expect(dobles.guardadas).toEqual([]);
    expect(dobles.sesiones.get(REMITENTE)).toEqual(sesion);
    expect(dobles.sesiones.get(REMITENTE)?.slots[SlotKey.CITA_BEARER]).toBeUndefined();
    const recuperada = await runTurnUnlocked(REMITENTE, EVENTO, hooks);
    expect(dobles.confirmVinculoVerificacion).toHaveBeenCalledTimes(2);
    expect(dobles.listarHoras).toHaveBeenCalledTimes(2);
    expect(recuperada.session.state).not.toBe(SessionState.CITA_HORA_PENDING);
    expect(recuperada.session).toEqual(dobles.sesiones.get(REMITENTE));
    expect(dobles.guardadas.every((guardada) => guardada.state !== SessionState.CITA_HORA_PENDING)).toBe(true);
  });

  it("mantiene la espera y no expone contexto cuando el vínculo es rechazado", async () => {
    dobles.confirmVinculoVerificacion.mockResolvedValue({ tipo: VerificacionVinculoOutcome.REJECTED });

    const resultado = await runTurnUnlocked(REMITENTE, EVENTO);

    expect(resultado.session.state).toBe(SessionState.CITA_AWAITING_WEB_VERIFICATION);
    expect(resultado.session.slots[SlotKey.CITA_BEARER]).toBeUndefined();
    expect(resultado.session.slots[SlotKey.CITA_DNI]).toBeUndefined();
    expect(JSON.stringify(resultado.sent)).not.toContain(NONCE);
  });
});
