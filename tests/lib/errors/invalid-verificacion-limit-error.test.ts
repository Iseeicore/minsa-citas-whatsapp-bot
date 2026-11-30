import { mapErrorCause } from "@/lib/db/error-cause";
import { VerificacionLimitErrorCode } from "@/lib/enums/verificacion/verificacion-limit-error-code";
import { InvalidVerificacionLimitError } from "@/lib/errors/invalid-verificacion-limit-error";
import { describe, expect, it } from "vitest";

describe("InvalidVerificacionLimitError", () => {
  it.each(Object.values(VerificacionLimitErrorCode))("mantiene el código %s, la causa y la traza nativa", (code) => {
    const source = new TypeError("credencial-MARCADOR");
    const cause = mapErrorCause(source);
    const error = new InvalidVerificacionLimitError(code, cause);
    expect(error.name).toBe("InvalidVerificacionLimitError");
    expect(error.code).toBe(code);
    expect(error.cause).toBe(cause);
    expect(error.stack).toContain("at ");
    expect(error.message).not.toContain("credencial-MARCADOR");
    expect(JSON.stringify(error)).not.toContain("credencial-MARCADOR");
  });
});
