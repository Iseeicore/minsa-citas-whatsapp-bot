import { findVerificacionRetention } from "@/lib/config/verificacion-retention";
import { VerificacionConfigErrorCode } from "@/lib/enums/verificacion/verificacion-config-error-code";
import { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";
import { describe, expect, it } from "vitest";

const invalidRetention = { status: VerificacionRetentionStatus.INVALID, code: VerificacionConfigErrorCode.RETENTION };

describe("plazo institucional de retención", () => {
  it.each(["test", "development"])("expresa la ausencia de política sin inventar un plazo: %s", (environment) => {
    expect(findVerificacionRetention({ NODE_ENV: environment })).toEqual({ status: VerificacionRetentionStatus.ABSENT });
  });
  it.each(["production", "staging", undefined])("devuelve una política inválida sin lanzar en ambientes cerrados: %s", (environment) => {
    expect(findVerificacionRetention({ NODE_ENV: environment })).toEqual(invalidRetention);
  });
  it("convierte el plazo mínimo explícito de segundos a milisegundos", () => {
    expect(findVerificacionRetention({ WEB_VERIFICATION_RETENTION_SECONDS: "86400" })).toEqual({
      status: VerificacionRetentionStatus.VALID,
      milliseconds: 86_400_000,
    });
  });
  it.each(["86399", "0", "-1", "1.5", "abc", "Infinity"])("devuelve la causa tipada del plazo inválido %s", (value) => {
    expect(findVerificacionRetention({ WEB_VERIFICATION_RETENTION_SECONDS: value })).toEqual(invalidRetention);
  });
  it("valida el rango de Date sin consultar el reloj", () => {
    expect(findVerificacionRetention({ WEB_VERIFICATION_RETENTION_SECONDS: "8640000000000" })).toEqual({
      status: VerificacionRetentionStatus.VALID,
      milliseconds: 8_640_000_000_000_000,
    });
    expect(findVerificacionRetention({ WEB_VERIFICATION_RETENTION_SECONDS: "8640000000001" })).toEqual(invalidRetention);
  });
});
