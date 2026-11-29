import { mapErrorCause } from "@/lib/db/error-cause";
import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import { describe, expect, it } from "vitest";

describe("PersistenciaOperationError", () => {
  it("informa un código propio y mantiene únicamente la causa saneada", () => {
    const causa = mapErrorCause(new TypeError("mensaje privado"));
    const error = new PersistenciaOperationError(PersistenciaErrorCode.INVALID_DATA, causa);
    expect(error.name).toBe("PersistenciaOperationError");
    expect(error.code).toBe(PersistenciaErrorCode.INVALID_DATA);
    expect(error.message).toBe("No se pudo completar la operación de persistencia.");
    expect(error.cause).toBe(causa);
  });
});
