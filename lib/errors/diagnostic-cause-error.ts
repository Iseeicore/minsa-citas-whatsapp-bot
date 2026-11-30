import type { DiagnosticCauseDetails } from "@/lib/types/diagnostico-error.types";

const diagnosticProjections = new WeakSet<object>();

export function isDiagnosticCauseDetails(value: unknown): value is DiagnosticCauseDetails {
  return value instanceof Object && diagnosticProjections.has(value);
}

export class DiagnosticCauseError extends Error {
  readonly sourceType: string;
  readonly sourceCode: string | undefined;
  readonly sourceTrace: readonly string[] | undefined;

  constructor({ sourceType, sourceCode, sourceTrace }: DiagnosticCauseDetails) {
    super("Diagnóstico de origen sin el mensaje sensible de la operación.");
    this.name = "DiagnosticCauseError";
    this.sourceType = sourceType;
    this.sourceCode = sourceCode;
    this.sourceTrace = sourceTrace ? Object.freeze([...sourceTrace]) : undefined;
  }

  getDiagnostic() {
    const diagnostic = Object.freeze({ sourceType: this.sourceType, sourceCode: this.sourceCode, sourceTrace: this.sourceTrace });
    diagnosticProjections.add(diagnostic);
    return diagnostic;
  }
}
