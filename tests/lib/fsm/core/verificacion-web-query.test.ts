import { QueryKind } from "@/lib/enums/query-kind";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { DisabledServiceQueryError } from "@/lib/errors/disabled-service-query-error";
import { MissingSlotError } from "@/lib/errors/missing-slot-error";
import { UnhandledQueryKindError } from "@/lib/errors/unhandled-query-kind-error";
import type { QueryEffect, Session } from "@/lib/fsm/core/types";
import type { VerificacionEmissionResult, VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";
import { createVerificacionQueryFixture } from "@/tests/support/consulta-verificacion-web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const remitente = "chat-original-verificacion";
const operacionId = "00000000-0000-4000-8000-000000000001";
const solicitudId = "00000000-0000-4000-8000-000000000002";
const sesion: Session = { state: SessionState.CITA_AWAITING_WEB_VERIFICATION, channel: SessionChannel.WHATSAPP, slots: {}, counters: {} };
const datosEmision = { proposito: PropositoVerificacion.CITA, estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI };
const datosCancelacion = { proposito: PropositoVerificacion.CITA, operacionId, solicitudId, generacion: 3 };
const respuestaEmision: VerificacionEmissionResult = {
  tipo: VerificacionEmissionOutcome.ISSUED,
  proposito: PropositoVerificacion.CITA,
  operacionId,
  solicitudId,
  generacion: 3,
  venceEn: new Date("2026-11-26T20:00:00Z"),
  url: "https://responde.example.test/",
};

function createServiceFixture() {
  const emitir = vi.fn<VerificacionWebService["issueVerificacionLink"]>().mockResolvedValue(respuestaEmision);
  const cancelar = vi.fn<VerificacionWebService["cancelVerificacionRequest"]>().mockResolvedValue(VerificacionSolicitudOutcome.APPLIED);
  return {
    emitir,
    cancelar,
    servicio: {
      issueVerificacionLink: emitir,
      cancelVerificacionRequest: cancelar,
      purgeCompletedVerificacionCustody: vi.fn(),
    },
  };
}

function consulta(kind: QueryEffect["kind"], payload: Record<string, unknown>): QueryEffect {
  return { kind, payload };
}

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("DATABASE_ENABLED", "true");
  vi.stubEnv("REFERENCIAS_ENABLED", "true");
});

afterEach(() => vi.unstubAllEnvs());

describe("adaptador de consultas de verificación web", () => {
  it("emite únicamente para el remitente del turno y omite una operación no aportada", async () => {
    const { servicio, emitir, cancelar } = createServiceFixture();
    const efecto = consulta(QueryKind.ISSUE_VERIFICACION_WEB, { ...datosEmision, waId: "chat-ajeno", from: "otro-remitente" });

    const resultado = await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(efecto, sesion, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(resultado).toEqual(respuestaEmision);
    expect(emitir).toHaveBeenCalledExactlyOnceWith({ waId: remitente, ...datosEmision });
    expect(emitir.mock.calls[0][0]).not.toHaveProperty("operacionId");
    expect(cancelar).not.toHaveBeenCalled();
  });

  it("conserva la operación aportada sin sustituirla al emitir otro enlace", async () => {
    const { servicio, emitir } = createServiceFixture();

    await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(consulta(QueryKind.ISSUE_VERIFICACION_WEB, { ...datosEmision, operacionId }), sesion, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(emitir).toHaveBeenCalledExactlyOnceWith({ waId: remitente, ...datosEmision, operacionId });
  });

  it("cancela únicamente para el remitente del turno y conserva la generación y operación", async () => {
    const { servicio, emitir, cancelar } = createServiceFixture();
    const efecto = consulta(QueryKind.CANCEL_VERIFICACION_WEB, { ...datosCancelacion, waId: "chat-ajeno", from: "otro-remitente" });

    const resultado = await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(efecto, sesion, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(resultado).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(cancelar).toHaveBeenCalledExactlyOnceWith({ waId: remitente, ...datosCancelacion });
    expect(emitir).not.toHaveBeenCalled();
  });

  it.each([
    [QueryKind.ISSUE_VERIFICACION_WEB, datosEmision, { tipo: VerificacionEmissionOutcome.UNAVAILABLE }],
    [QueryKind.CANCEL_VERIFICACION_WEB, datosCancelacion, VerificacionSolicitudOutcome.NOT_ALLOWED],
  ])("bloquea la consulta %s desde el canal web sin invocar el servicio", async (kind, payload, esperado) => {
    const { servicio, emitir, cancelar } = createServiceFixture();

    const resultado = await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(consulta(kind, payload), { ...sesion, channel: SessionChannel.WEB }, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(resultado).toEqual(esperado);
    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });

  it.each([
    [QueryKind.ISSUE_VERIFICACION_WEB, datosEmision, { tipo: VerificacionEmissionOutcome.UNAVAILABLE }],
    [QueryKind.CANCEL_VERIFICACION_WEB, datosCancelacion, VerificacionSolicitudOutcome.NOT_ALLOWED],
  ])("bloquea la consulta %s con persistencia apagada sin invocar el servicio", async (kind, payload, esperado) => {
    vi.stubEnv("DATABASE_ENABLED", "false");
    const { servicio, emitir, cancelar } = createServiceFixture();

    const resultado = await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(consulta(kind, payload), sesion, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(resultado).toEqual(esperado);
    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });

  it("no emite un enlace con el flag apagado", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    const { servicio, emitir, cancelar } = createServiceFixture();

    expect(
      await createVerificacionQueryFixture(servicio)
        .resolveVerificacionQuery(consulta(QueryKind.ISSUE_VERIFICACION_WEB, datosEmision), sesion, remitente)
        .then((respuestaConsulta) => respuestaConsulta.resultado),
    ).toEqual({
      tipo: VerificacionEmissionOutcome.UNAVAILABLE,
    });
    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });

  it("permite revocar una solicitud existente aunque se apague el flag", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    const { servicio, cancelar } = createServiceFixture();

    const resultado = await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(consulta(QueryKind.CANCEL_VERIFICACION_WEB, datosCancelacion), sesion, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(resultado).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(cancelar).toHaveBeenCalledExactlyOnceWith({ waId: remitente, ...datosCancelacion });
  });

  it("rechaza emitir una verificación para referencias cuando ese servicio está apagado", async () => {
    vi.stubEnv("REFERENCIAS_ENABLED", "false");
    const { servicio, emitir, cancelar } = createServiceFixture();
    const efecto = consulta(QueryKind.ISSUE_VERIFICACION_WEB, { ...datosEmision, proposito: PropositoVerificacion.REFERENCIAS });

    await expect(
      createVerificacionQueryFixture(servicio)
        .resolveVerificacionQuery(efecto, sesion, remitente)
        .then((respuestaConsulta) => respuestaConsulta.resultado),
    ).rejects.toBeInstanceOf(DisabledServiceQueryError);

    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });

  it("permite cancelar referencias pendientes aunque se apague ese servicio", async () => {
    vi.stubEnv("REFERENCIAS_ENABLED", "false");
    const { servicio, cancelar } = createServiceFixture();
    const referencia = { ...datosCancelacion, proposito: PropositoVerificacion.REFERENCIAS };

    const resultado = await createVerificacionQueryFixture(servicio)
      .resolveVerificacionQuery(consulta(QueryKind.CANCEL_VERIFICACION_WEB, referencia), sesion, remitente)
      .then((respuestaConsulta) => respuestaConsulta.resultado);

    expect(resultado).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(cancelar).toHaveBeenCalledExactlyOnceWith({ waId: remitente, ...referencia });
  });

  it.each([
    ["proposito", undefined],
    ["proposito", "OTRO"],
    ["proposito", 1],
    ["estadoReanudacion", undefined],
    ["estadoReanudacion", "estado_inexistente"],
    ["estadoReanudacion", 1],
    ["operacionId", null],
    ["operacionId", 1],
    ["operacionId", ""],
    ["operacionId", " "],
    ["operacionId", "operacion-no-uuid"],
  ])("rechaza el campo de emisión %s con valor %s antes de invocar el servicio", async (campo, valor) => {
    const { servicio, emitir, cancelar } = createServiceFixture();
    const efecto = consulta(QueryKind.ISSUE_VERIFICACION_WEB, { ...datosEmision, [campo]: valor });

    await expect(
      createVerificacionQueryFixture(servicio)
        .resolveVerificacionQuery(efecto, sesion, remitente)
        .then((respuestaConsulta) => respuestaConsulta.resultado),
    ).rejects.toBeInstanceOf(MissingSlotError);

    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });

  it.each([
    ["proposito", undefined],
    ["proposito", "OTRO"],
    ["generacion", undefined],
    ["generacion", 0],
    ["generacion", -1],
    ["generacion", 1.5],
    ["generacion", Number.NaN],
    ["generacion", Number.POSITIVE_INFINITY],
    ["generacion", "3"],
    ["solicitudId", undefined],
    ["solicitudId", null],
    ["solicitudId", 123],
    ["solicitudId", ""],
    ["solicitudId", " "],
    ["solicitudId", "solicitud-no-uuid"],
    ["operacionId", undefined],
    ["operacionId", null],
    ["operacionId", 123],
    ["operacionId", ""],
    ["operacionId", " "],
    ["operacionId", "operacion-no-uuid"],
  ])("rechaza el campo de cancelación %s con valor %s antes de invocar el servicio", async (campo, valor) => {
    const { servicio, emitir, cancelar } = createServiceFixture();
    const efecto = consulta(QueryKind.CANCEL_VERIFICACION_WEB, { ...datosCancelacion, [campo]: valor });

    await expect(
      createVerificacionQueryFixture(servicio)
        .resolveVerificacionQuery(efecto, sesion, remitente)
        .then((respuestaConsulta) => respuestaConsulta.resultado),
    ).rejects.toBeInstanceOf(MissingSlotError);

    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });

  it("rechaza otro tipo de consulta sin tratarlo como una cancelación", async () => {
    const { servicio, emitir, cancelar } = createServiceFixture();

    await expect(
      createVerificacionQueryFixture(servicio)
        .resolveVerificacionQuery(consulta(QueryKind.LIST_HORAS, datosCancelacion), sesion, remitente)
        .then((respuestaConsulta) => respuestaConsulta.resultado),
    ).rejects.toBeInstanceOf(UnhandledQueryKindError);

    expect(emitir).not.toHaveBeenCalled();
    expect(cancelar).not.toHaveBeenCalled();
  });
});
