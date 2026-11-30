import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";

export const PRISMA_ERROR_TYPES = [
  Prisma.PrismaClientKnownRequestError,
  Prisma.PrismaClientUnknownRequestError,
  Prisma.PrismaClientInitializationError,
  Prisma.PrismaClientRustPanicError,
] as const;

export const DIAGNOSTIC_ERROR_TYPES = [
  ...PRISMA_ERROR_TYPES,
  Prisma.PrismaClientValidationError,
  ZodError,
  TypeError,
  RangeError,
  ReferenceError,
  SyntaxError,
  URIError,
  EvalError,
  Error,
] as const;

export const PERSISTENCIA_ERROR_CODES: ReadonlyMap<string, PersistenciaErrorCode> = new Map([
  ["P2002", PersistenciaErrorCode.UNIQUE],
  ["23505", PersistenciaErrorCode.UNIQUE],
  ["P2000", PersistenciaErrorCode.INVALID_DATA],
  ["P2004", PersistenciaErrorCode.INVALID_DATA],
  ["23514", PersistenciaErrorCode.INVALID_DATA],
]);
