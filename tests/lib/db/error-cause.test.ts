import { mapErrorCause } from "@/lib/db/error-cause";
import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import { Prisma } from "@prisma/client";
import { createCipheriv } from "node:crypto";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const sourceFrame = "    at save (C:/project/lib/db/actor.ts:42:7)";

describe("diagnóstico genérico de errores", () => {
  it("conserva la traza de origen sin el mensaje sensible ni líneas falsas del mensaje multilínea", () => {
    const source = new TypeError("SELECT MARCADOR_RESERVADO\n    at mensaje-privado:99:9");
    source.stack = `${source.name}: ${source.message}\n${sourceFrame}`;
    const cause = mapErrorCause(source);
    expect(cause.getDiagnostic()).toEqual({ sourceType: "TypeError", sourceCode: undefined, sourceTrace: [sourceFrame] });
    expect(`${JSON.stringify(cause)}${inspect(cause)}`).not.toMatch(/SELECT|MARCADOR_RESERVADO|mensaje-privado|99:9/);
    expect(cause.stack).toContain("at ");
  });

  it("conserva la traza de un Error nativo sin mensaje", () => {
    const source = new Error();
    const nativeFrames = source.stack?.split("\n").slice(1);
    source.stack = [source.name, ...(nativeFrames ?? [])].join("\n");
    expect(nativeFrames?.length).toBeGreaterThan(0);
    expect(mapErrorCause(source).sourceTrace).toEqual(nativeFrames);
  });
  it("conserva el código técnico real de un fallo criptográfico de Node", () => {
    let source: unknown;
    try {
      createCipheriv("aes-256-gcm", Buffer.alloc(32), Buffer.alloc(0));
    } catch (error) {
      source = error;
    }
    expect(source).toBeInstanceOf(TypeError);
    expect(mapErrorCause(source).getDiagnostic()).toMatchObject({
      sourceType: "TypeError",
      sourceCode: "ERR_CRYPTO_INVALID_IV",
      sourceTrace: expect.any(Array),
    });
  });

  it("conserva el tipo real y la traza de Zod sin copiar el mensaje de validación", () => {
    let source: unknown;
    try {
      z.string().parse(123);
    } catch (error) {
      source = error;
    }
    expect(source).toBeInstanceOf(z.ZodError);
    const cause = mapErrorCause(source);
    expect(cause.sourceType).toBe("ZodError");
    expect(cause.sourceTrace?.length).toBeGreaterThan(0);
    expect(cause.message).not.toContain("invalid_type");
  });
  it("no sustituye la traza nativa del error de persistencia", () => {
    const source = new Prisma.PrismaClientInitializationError("mensaje privado", "test", "P1001");
    const cause = mapErrorCause(source);
    const wrapped = new PersistenciaOperationError(PersistenciaErrorCode.UNAVAILABLE, cause);
    expect(wrapped.stack).toContain("at ");
    expect(wrapped.cause).toBe(cause);
    expect(mapErrorCause(wrapped).getDiagnostic()).toEqual(cause.getDiagnostic());
  });

  it("recupera código Prisma de la causa anidada sin copiar la consulta ni sus metadatos", () => {
    const source = new Prisma.PrismaClientKnownRequestError("consulta privada 12345678", {
      code: "P2010",
      clientVersion: "test",
      meta: { code: "23514", message: "SELECT privado" },
    });
    const cause = mapErrorCause(new Error("token privado", { cause: source }));
    expect(cause.getDiagnostic()).toMatchObject({
      sourceType: "PrismaClientKnownRequestError",
      sourceCode: "23514",
      sourceTrace: expect.any(Array),
    });
    expect(`${JSON.stringify(cause)}${inspect(cause)}`).not.toMatch(/consulta privada|12345678|SELECT|token privado/);
  });

  it.each(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"])(
    "conserva el código permitido %s y sus marcos",
    (code) => {
      const source = Object.assign(new Error("credencial-MARCADOR"), { code });
      const cause = mapErrorCause(new TypeError("fetch failed", { cause: source }));
      expect(cause.getDiagnostic()).toMatchObject({ sourceType: "Error", sourceCode: code, sourceTrace: expect.any(Array) });
      expect(inspect(cause)).not.toMatch(/credencial-MARCADOR|fetch failed/);
    },
  );

  it("no confía en nombres ni códigos forjados de un error de programación", () => {
    const source = Object.assign(new TypeError("mensaje reservado"), { name: "MARCADOR_RESERVADO", code: "P2002" });
    const cause = mapErrorCause(source);
    expect(cause.sourceType).toBe("TypeError");
    expect(cause.sourceCode).toBeUndefined();
    expect(inspect(cause)).not.toContain("MARCADOR_RESERVADO");
  });

  it("no incorpora una pila que no coincide con el encabezado del error", () => {
    const source = new TypeError("mensaje reservado");
    source.stack = "SELECT privado\n    at ubicacion-falsa:42:7";
    const cause = mapErrorCause(source);
    expect(cause.sourceTrace).toBeUndefined();
    expect(inspect(cause)).not.toMatch(/SELECT|ubicacion-falsa/);
    expect(cause.stack).toContain("at ");
  });

  it("recorre causas cíclicas sin perder la identidad del error", () => {
    const inner = new Error("causa privada");
    const outer = new TypeError("fallo privado", { cause: inner });
    inner.cause = outer;
    expect(mapErrorCause(outer).sourceType).toBe("Error");
    expect(mapErrorCause(outer).sourceTrace).toEqual(inner.stack?.split("\n").slice(1));
  });

  it.each([null, "fallo", { code: "ECONNREFUSED" }])("omite causas sin identidad de Error: %j", (value) => {
    expect(mapErrorCause(new Error("privado", { cause: value })).sourceType).toBe("Error");
    expect(mapErrorCause(value).getDiagnostic()).toEqual({ sourceType: "UntypedError", sourceCode: undefined, sourceTrace: undefined });
  });

  it("rechaza códigos numéricos o ajenos al catálogo", () => {
    const numeric = Object.assign(new Error("privado"), { code: 500 });
    const unknown = Object.assign(new Error("privado"), { code: "MARCADOR_RESERVADO" });
    expect(mapErrorCause(numeric).sourceCode).toBeUndefined();
    expect(mapErrorCause(unknown).sourceCode).toBeUndefined();
    const prisma = new Prisma.PrismaClientKnownRequestError("privado", { code: "MARCADOR_RESERVADO", clientVersion: "test" });
    expect(mapErrorCause(prisma).sourceCode).toBeUndefined();
  });
});
