import { PortalVerificacionErrorCode } from "@/lib/enums/verificacion/portal/portal-error-code";
import { PortalVerificacionError } from "@/lib/errors/portal-verificacion-error";
import { describe, expect, it } from "vitest";

describe("PortalVerificacionError", () => {
  it.each(Object.values(PortalVerificacionErrorCode))("conserva el código %s con una respuesta opaca", (codigo) => {
    const error = new PortalVerificacionError(codigo);
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(PortalVerificacionError);
    expect(error.name).toBe("PortalVerificacionError");
    expect(error.code).toBe(codigo);
    expect(error.message).toBe("No se pudo completar la verificación. Revisa el enlace o solicita uno nuevo desde tu chat.");
    expect(error).not.toHaveProperty("cause");
  });
});
