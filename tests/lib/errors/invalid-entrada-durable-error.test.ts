import { mapErrorCause } from "@/lib/db/error-cause";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import { describe, expect, it } from "vitest";

describe("InvalidEntradaDurableError", () => {
  it.each(Object.values(EntradaDurableErrorCode))("mantiene el código %s, la causa y la traza nativa", (code) => {
    const source = new TypeError("credencial-MARCADOR");
    const cause = mapErrorCause(source);
    const error = new InvalidEntradaDurableError(code, cause);
    expect(error.name).toBe("InvalidEntradaDurableError");
    expect(error.code).toBe(code);
    expect(error.cause).toBe(cause);
    expect(error.stack).toContain("at ");
    expect(error.message).not.toContain("credencial-MARCADOR");
    expect(JSON.stringify(error)).not.toContain("credencial-MARCADOR");
  });
});
