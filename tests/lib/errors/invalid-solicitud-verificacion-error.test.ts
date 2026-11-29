import { mapErrorCause } from "@/lib/db/error-cause";
import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import { InvalidSolicitudVerificacionError } from "@/lib/errors/invalid-solicitud-verificacion-error";
import { describe, expect, it } from "vitest";

describe("InvalidSolicitudVerificacionError", () => {
  it.each(Object.values(SolicitudVerificacionErrorCode))("mantiene el código %s, la causa y la traza nativa", (code) => {
    const source = new TypeError("credencial-MARCADOR");
    const cause = mapErrorCause(source);
    const error = new InvalidSolicitudVerificacionError(code, cause);
    expect(error.name).toBe("InvalidSolicitudVerificacionError");
    expect(error.code).toBe(code);
    expect(error.cause).toBe(cause);
    expect(error.stack).toContain("at ");
    expect(error.message).not.toContain("credencial-MARCADOR");
    expect(JSON.stringify(error)).not.toContain("credencial-MARCADOR");
  });
});
