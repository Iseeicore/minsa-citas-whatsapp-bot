import { isValidVerificacionGeneracion } from "@/lib/verificacion/solicitud-generacion-dto";
import { describe, expect, it } from "vitest";

describe("generaci?n de una solicitud de verificaci?n", () => {
  it.each([1, 2, Number.MAX_SAFE_INTEGER])("admite la generaci?n entera positiva %j", (generacion) => {
    expect(isValidVerificacionGeneracion(generacion)).toBe(true);
  });
  it.each([undefined, null, "1", 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN])(
    "rechaza la generaci?n inv?lida %j",
    (generacion) => {
      expect(isValidVerificacionGeneracion(generacion)).toBe(false);
    },
  );
});
