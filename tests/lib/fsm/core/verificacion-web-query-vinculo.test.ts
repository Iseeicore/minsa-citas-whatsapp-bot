import { createVinculoQueryFixture } from "@/tests/support/vinculo-verificacion";
import { QueryKind } from "@/lib/enums/query-kind";
import { SessionState } from "@/lib/enums/session-state";
import { SlotKey } from "@/lib/enums/slot-key";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import type { QueryEffect, Session } from "@/lib/fsm/core/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESION: Session = {
  state: SessionState.CITA_AWAITING_WEB_VERIFICATION,
  channel: "whatsapp",
  slots: {
    [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: "00000000-0000-4000-8000-000000000001",
    [SlotKey.CITA_VERIFICACION_OPERACION_ID]: "00000000-0000-4000-8000-000000000002",
    [SlotKey.CITA_VERIFICACION_GENERACION]: 2,
    [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion.CITA,
  },
  counters: {},
};
const CONSULTA: QueryEffect = {
  kind: QueryKind.CONFIRM_VERIFICACION_VINCULO,
  payload: {
    nonce: "nonce-prueba",
    waId: "intruso",
    solicitudId: "ajena",
    operacionId: "ajena",
    generacion: 999,
    proposito: PropositoVerificacion.REFERENCIAS,
  },
};

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("DATABASE_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

describe("adaptador de confirmación del vínculo", () => {
  it("usa únicamente el remitente y la referencia guardada en el servidor", async () => {
    const { resolve, vinculo } = createVinculoQueryFixture(SESION, CONSULTA, "remitente-confiable");

    await resolve();

    expect(vinculo.confirmVinculoVerificacion).toHaveBeenCalledWith({
      solicitudId: "00000000-0000-4000-8000-000000000001",
      operacionId: "00000000-0000-4000-8000-000000000002",
      generacion: 2,
      proposito: PropositoVerificacion.CITA,
      waId: "remitente-confiable",
      nonce: "nonce-prueba",
    });
  });

  it.each(["WEB_VERIFICATION_ENABLED", "DATABASE_ENABLED"])("no ejecuta ningún servicio con %s desactivada", async (variable) => {
    vi.stubEnv(variable, "false");
    const { resolve, vinculo } = createVinculoQueryFixture(SESION, CONSULTA, "remitente-confiable");

    expect(await resolve()).toEqual({ tipo: VerificacionVinculoOutcome.REJECTED });
    expect(vinculo.confirmVinculoVerificacion).not.toHaveBeenCalled();
  });

  it("no confirma el vínculo ni guarda identidad si el propósito Referencias quedó deshabilitado", async () => {
    vi.stubEnv("REFERENCIAS_ENABLED", "false");
    const { resolve, vinculo } = createVinculoQueryFixture(SESION, CONSULTA, "remitente-confiable");
    const sesion = { ...SESION, slots: { ...SESION.slots, [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion.REFERENCIAS } };

    await expect(resolve(sesion)).rejects.toMatchObject({ name: "DisabledServiceQueryError" });

    expect(vinculo.confirmVinculoVerificacion).not.toHaveBeenCalled();
  });

  it.each([
    { ...SESION, channel: "web" as const },
    { ...SESION, state: SessionState.CITA_AWAITING_DNI },
    { ...SESION, slots: {} },
    { ...SESION, slots: { ...SESION.slots, [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: "solicitud-no-uuid" } },
    { ...SESION, slots: { ...SESION.slots, [SlotKey.CITA_VERIFICACION_OPERACION_ID]: "operacion-no-uuid" } },
  ])("rechaza canal, estado o referencia que no autorizan retomar: %j", async (sesion) => {
    const { resolve, vinculo } = createVinculoQueryFixture(SESION, CONSULTA, "remitente-confiable");

    expect(await resolve(sesion)).toEqual({ tipo: VerificacionVinculoOutcome.REJECTED });
    expect(vinculo.confirmVinculoVerificacion).not.toHaveBeenCalled();
  });
});
