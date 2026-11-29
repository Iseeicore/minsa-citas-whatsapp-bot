import { VerificacionWorkerErrorCode } from "@/lib/enums/verificacion/worker-error-code";
import { WorkerVerificacionError } from "@/lib/errors/worker-verificacion-error";
import { describe, expect, it } from "vitest";

describe("WorkerVerificacionError", () => {
  it.each(Object.values(VerificacionWorkerErrorCode))("conserva el código %s con una respuesta opaca", (codigo) => {
    const error = new WorkerVerificacionError(codigo);
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(WorkerVerificacionError);
    expect(error.name).toBe("WorkerVerificacionError");
    expect(error.code).toBe(codigo);
    expect(error.message).toBe("La operación interna de verificación no está disponible.");
    expect(error).not.toHaveProperty("cause");
  });
});
