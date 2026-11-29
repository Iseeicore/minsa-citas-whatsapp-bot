import { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";
import { createLogger } from "@/lib/observability/logger";
import { describe, expect, it } from "vitest";

describe("diagnóstico interno y redacción de códigos", () => {
  it("conserva el código técnico de la proyección interna y sanea sus marcos", () => {
    const lines: string[] = [];
    const logger = createLogger({ sink: (_level, line) => lines.push(line) });
    const diagnostic = new DiagnosticCauseError({
      sourceType: "PrismaClientKnownRequestError",
      sourceCode: "P2002",
      sourceTrace: ["at save (https://example.test/route?token=PRIVATE_TOKEN)", "at account (DNI 12345678)"],
    }).getDiagnostic();

    logger.error("verificacion.persistence_failed", { diagnostico: diagnostic });

    expect(JSON.parse(lines[0]).diagnostico).toMatchObject({ sourceType: "PrismaClientKnownRequestError", sourceCode: "P2002" });
    expect(lines[0]).not.toContain("PRIVATE_TOKEN");
    expect(lines[0]).not.toContain("12345678");
    expect(Object.isFrozen(diagnostic)).toBe(true);
  });

  it.each(["P2002", "1234", "Bearer PRIVATE_TOKEN"])("mantiene redactado sourceCode en objetos no confiables: %s", (sourceCode) => {
    const lines: string[] = [];
    const logger = createLogger({ sink: (_level, line) => lines.push(line) });

    logger.error("verificacion.persistence_failed", { diagnostico: { sourceType: "PrismaClientKnownRequestError", sourceCode } });

    expect(JSON.parse(lines[0]).diagnostico.sourceCode).toBe("[redacted]");
    expect(lines[0]).not.toContain(sourceCode);
  });
});
