import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { InvalidSolicitudVerificacionError } from "@/lib/errors/invalid-solicitud-verificacion-error";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import { configureLogger } from "@/lib/observability/logger";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import { Prisma } from "@prisma/client";
import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";
const mensajeReservado = "SELECT * FROM datos_privados WHERE secreto='MARCADOR_RESERVADO'";
const marcoReservado = "    at guardar (C:\\Users\\persona_privada\\repositorio\\lib\\verificacion\\repositorio-prisma.ts:42:7)";
function requestFailingSolicitudFixture(fallo: unknown) {
  const { client: cliente } = createPrismaClientFixture({ query: vi.fn().mockRejectedValue(fallo) });
  return createPrismaSolicitudVerificacionStore({
    client: cliente,
    hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 14)),
    executor: createPersistenciaExecutorFixture(),
  }).findSolicitudById("00000000-0000-4000-8000-000000000001");
}
describe("fallos de persistencia de una solicitud", () => {
  it.each<[Error, PersistenciaErrorCode, string | undefined]>([
    [
      new Prisma.PrismaClientKnownRequestError(mensajeReservado, { code: "P2002", clientVersion: "prueba" }),
      PersistenciaErrorCode.UNIQUE,
      "P2002",
    ],
    [
      new Prisma.PrismaClientKnownRequestError(mensajeReservado, {
        code: "P2010",
        clientVersion: "prueba",
        meta: { code: "23514", message: mensajeReservado },
      }),
      PersistenciaErrorCode.INVALID_DATA,
      "23514",
    ],
    [new Prisma.PrismaClientInitializationError(mensajeReservado, "prueba", "P1001"), PersistenciaErrorCode.UNAVAILABLE, "P1001"],
    [
      new Prisma.PrismaClientUnknownRequestError(mensajeReservado, { clientVersion: "prueba" }),
      PersistenciaErrorCode.UNAVAILABLE,
      undefined,
    ],
    [new Prisma.PrismaClientRustPanicError(mensajeReservado, "prueba"), PersistenciaErrorCode.UNAVAILABLE, undefined],
  ])("conserva una proyección segura de la causa Prisma con código %s", async (fallo, codigo, codigoOrigen) => {
    fallo.stack = `${fallo.name}: ${mensajeReservado}\n${marcoReservado}`;
    const resultado = requestFailingSolicitudFixture(fallo);
    await expect(resultado).rejects.toBeInstanceOf(PersistenciaOperationError);
    await expect(resultado).rejects.toMatchObject({
      code: codigo,
      cause: { sourceType: fallo.name, sourceCode: codigoOrigen },
    });
  });
  it.each([
    new TypeError("fallo de programación"),
    new RangeError("rango interno"),
    new Prisma.PrismaClientValidationError("consulta incorrecta", { clientVersion: "prueba" }),
    null,
    { code: "P2002" },
  ])("propaga fallos ajenos a Prisma con su misma identidad: %s", async (fallo) => {
    await expect(requestFailingSolicitudFixture(fallo)).rejects.toBe(fallo);
  });
  it.each([
    new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.ENVELOPE_FORMAT),
    new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.CLOSURE_FAILED),
    new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.EXPIRED),
  ])("mantiene los errores propios sin un segundo registro: %s", async (fallo) => {
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea) });
    try {
      await expect(requestFailingSolicitudFixture(fallo)).rejects.toBe(fallo);
      expect(lineas).toEqual([]);
    } finally {
      restaurar();
    }
  });
  it("conserva tipo, código y marcos en diagnóstico sin incluir el mensaje SQL original", async () => {
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea) });
    const fallo = new Prisma.PrismaClientKnownRequestError(mensajeReservado, { code: "P2002", clientVersion: "prueba" });
    fallo.stack = `${fallo.name}: ${mensajeReservado}\n${marcoReservado}`;
    try {
      const error = await requestFailingSolicitudFixture(fallo).catch((causa: unknown) => causa);
      const representaciones = [JSON.stringify(error), inspect(error), ...lineas].join("\n");
      expect(lineas).toHaveLength(1);
      expect(JSON.parse(lineas[0])).toMatchObject({
        level: "error",
        event: "verificacion.persistence_failed",
        operacion: VerificacionPersistenceOperation.FIND_SOLICITUD_BY_ID,
        diagnostico: { sourceType: fallo.name, sourceCode: "P2002", sourceTrace: [marcoReservado] },
      });
      expect(representaciones).not.toMatch(/SELECT|MARCADOR_RESERVADO/);
      expect(representaciones).toContain("repositorio-prisma.ts:42:7");
    } finally {
      restaurar();
    }
  });
  it("propaga un TypeError sin atribuirlo a persistencia ni reemplazarlo por indisponibilidad", async () => {
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea) });
    const fallo = new TypeError(mensajeReservado);
    fallo.stack = `${fallo.name}: ${mensajeReservado}\n${marcoReservado}`;
    try {
      await expect(requestFailingSolicitudFixture(fallo)).rejects.toBe(fallo);
      expect(lineas).toEqual([]);
    } finally {
      restaurar();
    }
  });
});
