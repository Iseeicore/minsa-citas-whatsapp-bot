import { SessionState } from "@/lib/enums/session-state";
import { createLogger } from "@/lib/observability/logger";
import { createTurnTrace } from "@/lib/observability/tracer";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("privacidad del retorno en otros estados", () => {
  it.each(["Continuar verificación MINSA-" + "A".repeat(43), "B".repeat(43)])(
    "oculta tokens de verificación existentes aunque la funcionalidad esté deshabilitada: %s",
    (texto) => {
      vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
      const lineas: string[] = [];
      const log = createLogger({ sink: (_nivel, linea) => lineas.push(linea), level: "info" });
      log.info("turn.note", { detalle: texto });
      expect(lineas.join("\n")).not.toContain(texto);
      expect(lineas.join("\n")).not.toContain(texto.slice(-43));
    },
  );

  it.each(["A".repeat(43), "Continuar verificación MINSA-" + "A".repeat(43), "1234"])("no muestra un secreto espontáneo %s", (texto) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    const lineas: string[] = [];
    const log = createLogger({ sink: (_nivel, linea) => lineas.push(linea), level: "info" });
    const sesion = { state: SessionState.MAIN_MENU, slots: {} };
    const traza = createTurnTrace("otro-chat", { type: "text", text: texto }, sesion, { log });
    traza.complete({ session: sesion, sentCount: 0 });
    traza.finish();
    expect(lineas.join("\n")).not.toContain(texto);
    expect(lineas.join("\n")).not.toContain("A".repeat(43));
  });
});
