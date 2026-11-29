import { DiagnosticCauseError } from "@/lib/errors/diagnostic-cause-error";
import { describe, expect, it } from "vitest";

describe("DiagnosticCauseError", () => {
  it("conserva tipo, código y marcos de origen junto con su propia traza nativa", () => {
    const frames = ["    at source (C:/project/service.ts:42:7)"];
    const error = new DiagnosticCauseError({ sourceType: "TypeError", sourceCode: "ECONNREFUSED", sourceTrace: frames });
    expect(error.getDiagnostic()).toEqual({ sourceType: "TypeError", sourceCode: "ECONNREFUSED", sourceTrace: frames });
    expect(error.stack).toContain("at ");
    expect(error.sourceTrace).not.toBe(frames);
    expect(Object.isFrozen(error.sourceTrace)).toBe(true);
  });
});
