import { mapErrorCause } from "@/lib/db/error-cause";
import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { InvalidVerificacionContractError } from "@/lib/errors/invalid-verificacion-contract-error";
import { describe, expect, it } from "vitest";

describe("InvalidVerificacionContractError", () => {
  it.each(Object.values(VerificacionContractErrorCode))("mantiene el código %s, la causa y la traza nativa", (code) => {
    const source = new TypeError("credencial-MARCADOR");
    const cause = mapErrorCause(source);
    const error = new InvalidVerificacionContractError(code, cause);
    expect(error.name).toBe("InvalidVerificacionContractError");
    expect(error.code).toBe(code);
    expect(error.cause).toBe(cause);
    expect(error.stack).toContain("at ");
    expect(error.message).not.toContain("credencial-MARCADOR");
    expect(JSON.stringify(error)).not.toContain("credencial-MARCADOR");
  });
});
