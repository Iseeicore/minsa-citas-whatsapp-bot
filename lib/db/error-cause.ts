import {
  CRYPTO_ERROR_CODES,
  ERROR_STACK_LINE_SEPARATOR,
  TRANSPORT_ERROR_CODES,
  UNTYPED_ERROR_TYPE,
} from "@/lib/constants/error-diagnostic";
import { DIAGNOSTIC_ERROR_TYPES, PRISMA_ERROR_TYPES } from "@/lib/constants/persistence-diagnostic";
import { DIAGNOSTIC_MAX_CAUSES } from "@/lib/constants/limits/diagnostic";
import { PERSISTENCIA_CODE_PATTERN } from "@/lib/constants/regex/verificacion";
import { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";
import { isString } from "@/lib/utils/type-guards";
import { Prisma } from "@prisma/client";

function getErrorCauseChain(error: unknown): Error[] {
  const causeChain: Error[] = [];
  let currentCause = error;
  while (currentCause instanceof Error && !causeChain.includes(currentCause) && causeChain.length < DIAGNOSTIC_MAX_CAUSES) {
    causeChain.push(currentCause);
    currentCause = currentCause.cause;
  }
  return causeChain;
}

function findAllowedNativeErrorCode(causeChain: readonly Error[], allowedCodes: ReadonlySet<string>): string | undefined {
  for (const error of causeChain) {
    if ("code" in error && isString(error.code) && allowedCodes.has(error.code)) return error.code;
  }
  return undefined;
}

function findAllowedSourceCode(candidate: unknown): string | undefined {
  if (!isString(candidate)) return undefined;
  if (!PERSISTENCIA_CODE_PATTERN.test(candidate)) return undefined;
  return candidate;
}

function findErrorSourceCode(error: unknown): string | undefined {
  if (error instanceof DiagnosticCauseError) return error.sourceCode;
  if (error instanceof Prisma.PrismaClientInitializationError) return findAllowedSourceCode(error.errorCode);
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return undefined;
  const metadataCode = error.meta?.code;
  if (isString(metadataCode)) return findAllowedSourceCode(metadataCode);
  return findAllowedSourceCode(error.code);
}

function findSourceTrace(error: unknown): readonly string[] | undefined {
  if (error instanceof DiagnosticCauseError) return error.sourceTrace;
  if (!(error instanceof Error)) return undefined;
  const sourceStack = error.stack;
  if (!isString(sourceStack)) return undefined;
  const sourceHeaderText = error.message ? `${error.name}: ${error.message}` : error.name;
  const sourceHeader = `${sourceHeaderText}${ERROR_STACK_LINE_SEPARATOR}`;
  if (!sourceStack.startsWith(sourceHeader)) return undefined;
  return sourceStack.slice(sourceHeader.length).split(ERROR_STACK_LINE_SEPARATOR);
}

export function mapErrorCause(error: unknown): DiagnosticCauseError {
  const causeChain = getErrorCauseChain(error);
  const source =
    causeChain.find(
      (candidate) => candidate instanceof DiagnosticCauseError || PRISMA_ERROR_TYPES.some((type) => candidate instanceof type),
    ) ??
    causeChain.at(-1) ??
    error;
  let sourceType = DIAGNOSTIC_ERROR_TYPES.find((type) => source instanceof type)?.name ?? UNTYPED_ERROR_TYPE;
  if (source instanceof DiagnosticCauseError) sourceType = source.sourceType;
  return new DiagnosticCauseError({
    sourceType,
    sourceCode:
      findErrorSourceCode(source) ??
      findAllowedNativeErrorCode(causeChain, TRANSPORT_ERROR_CODES) ??
      findAllowedNativeErrorCode(causeChain, CRYPTO_ERROR_CODES),
    sourceTrace: findSourceTrace(source),
  });
}
