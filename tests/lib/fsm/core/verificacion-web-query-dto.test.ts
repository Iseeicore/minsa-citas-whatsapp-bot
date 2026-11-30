import { QueryKind } from "@/lib/enums/query-kind";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { verificacionQueryResultSchema } from "@/lib/fsm/core/verificacion-web-query-dto";
import { describe, expect, it } from "vitest";

const emision = {
  tipo: VerificacionEmissionOutcome.ISSUED,
  solicitudId: "00000000-0000-4000-8000-000000000001",
  operacionId: "00000000-0000-4000-8000-000000000002",
  proposito: PropositoVerificacion.CITA,
  generacion: 1,
  venceEn: new Date("2026-11-27T12:00:00Z"),
  url: "https://portal.example.test/",
};

describe("contrato de respuesta de las consultas de verificación", () => {
  it("acepta identificadores UUID canónicos del servicio de verificación", () => {
    expect(verificacionQueryResultSchema.safeParse({ consulta: QueryKind.ISSUE_VERIFICACION_WEB, resultado: emision }).success).toBe(true);
  });
  it.each(["solicitudId", "operacionId"])("rechaza un %s que no sea UUID antes de continuar el flujo", (field) => {
    expect(
      verificacionQueryResultSchema.safeParse({
        consulta: QueryKind.ISSUE_VERIFICACION_WEB,
        resultado: { ...emision, [field]: "not-a-uuid" },
      }).success,
    ).toBe(false);
  });
  it.each([
    { tipo: VerificacionEmissionOutcome.ISSUED },
    { ...emision, solicitudId: undefined },
    { ...emision, generacion: 0 },
    { ...emision, proposito: "OTRO" },
    { ...emision, venceEn: new Date("fecha inválida") },
  ])("rechaza una emisión incompleta antes de entregarla al flujo: %j", (respuestaEmision) => {
    expect(
      verificacionQueryResultSchema.safeParse({ consulta: QueryKind.ISSUE_VERIFICACION_WEB, resultado: respuestaEmision }).success,
    ).toBe(false);
  });
});
