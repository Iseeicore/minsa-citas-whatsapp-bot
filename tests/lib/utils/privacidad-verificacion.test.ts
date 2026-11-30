import { VERIFICACION_REDACTED_VALUE } from "@/lib/constants/verificacion/privacidad";
import { SessionState } from "@/lib/enums/session-state";
import { redactWrittenCodigo } from "@/lib/utils/privacidad-verificacion";
import { describe, expect, it } from "vitest";

describe("códigos escritos espontáneamente", () => {
  it("oculta un OTP aislado incluso fuera del flujo de identidad", () => {
    expect(redactWrittenCodigo("1234", SessionState.CITA_AWAITING_WEB_VERIFICATION)).not.toContain("1234");
    expect(redactWrittenCodigo("1234", SessionState.MAIN_MENU)).not.toContain("1234");
  });
  it("conserva una fecha útil en el paso de selección de fecha", () => {
    expect(redactWrittenCodigo("26/11/2026", SessionState.CITA_AWAITING_FECHA_SELECT)).toBe("26/11/2026");
  });
  it.each([" 1234 ", "\t12345678\n"])("oculta el código aislado con espacios sin depender de un estado privado: %j", (codigoInput) => {
    expect(redactWrittenCodigo(codigoInput, SessionState.MAIN_MENU)).toBe(VERIFICACION_REDACTED_VALUE);
  });
  it("oculta códigos en una salida que retoma la identidad", () => {
    expect(redactWrittenCodigo("Mi código es 1234", SessionState.CITA_AWAITING_EXIT_CONFIRM, SessionState.CITA_AWAITING_OTP)).not.toContain(
      "1234",
    );
  });
});
