import { mapErrorCause } from "@/lib/db/error-cause";
import { createPersistenciaExecutor } from "@/lib/db/operacion-persistencia";
import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

describe("frontera de persistencia", () => {
  it("relanza errores de programación por identidad sin atribuirlos a persistencia", async () => {
    const originalError = new TypeError("SELECT dato_privado WHERE dni=12345678");
    const reportFailure = vi.fn();
    const executor = createPersistenciaExecutor({ mapErrorCause: mapErrorCause, reportFailure });
    await expect(
      executor.executePersistenciaOperation({
        operation: "prueba",
        run: async () => {
          throw originalError;
        },
      }),
    ).rejects.toBe(originalError);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it("mapea errores reales de Prisma conservando únicamente su código seguro", async () => {
    const originalError = new Prisma.PrismaClientKnownRequestError("SQL privado 12345678", { code: "P2002", clientVersion: "prueba" });
    const reportFailure = vi.fn();
    const executor = createPersistenciaExecutor({ mapErrorCause: mapErrorCause, reportFailure });
    const operation = executor.executePersistenciaOperation({
      operation: "crear",
      run: async () => {
        throw originalError;
      },
    });
    await expect(operation).rejects.toBeInstanceOf(PersistenciaOperationError);
    await expect(operation).rejects.toMatchObject({ code: PersistenciaErrorCode.UNIQUE, cause: { sourceCode: "P2002" } });
    expect(JSON.stringify(reportFailure.mock.calls)).not.toMatch(/SQL|12345678/);
  });
});
