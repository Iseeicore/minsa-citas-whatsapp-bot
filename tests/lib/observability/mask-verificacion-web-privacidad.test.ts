import { createLogger } from "@/lib/observability/logger";
import { createTurnTrace } from "@/lib/observability/tracer";
import { describe, expect, it } from "vitest";

describe("privacidad mientras se espera la verificación web", () => {
  it.each(["1234", "12345678"])("omite el contenido espontáneo de %s en la salida final del logger", (texto) => {
    const lineas: string[] = [];
    const log = createLogger({ sink: (_nivel, linea) => lineas.push(linea), level: "info" });
    const sesion = { state: "cita_awaiting_web_verification", slots: {} };

    const traza = createTurnTrace("chat-privacidad", { type: "text", text: texto }, sesion, { log });
    traza.complete({ session: sesion, sentCount: 0 });
    traza.finish();

    expect(JSON.parse(lineas[0])).toMatchObject({ event: "turn.start", inputLength: texto.length });
    expect(JSON.parse(lineas[0])).not.toHaveProperty("inputPreview");
    expect(lineas.join("\n")).not.toContain(texto);
  });
});
