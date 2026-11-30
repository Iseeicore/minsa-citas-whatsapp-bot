import { mapErrorCause } from "@/lib/db/error-cause";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { describe, expect, it } from "vitest";

describe("InvalidVerificacionCryptoError", () => {
  it.each(Object.values(VerificacionCryptoErrorCode))("mantiene el código %s, la causa y la traza nativa", (code) => {
    const source = new TypeError("credencial-MARCADOR");
    const cause = mapErrorCause(source);
    const error = new InvalidVerificacionCryptoError(code, cause);
    expect(error.name).toBe("InvalidVerificacionCryptoError");
    expect(error.code).toBe(code);
    expect(error.cause).toBe(cause);
    expect(error.stack).toContain("at ");
    expect(error.message).not.toContain("credencial-MARCADOR");
    expect(JSON.stringify(error)).not.toContain("credencial-MARCADOR");
  });
});
