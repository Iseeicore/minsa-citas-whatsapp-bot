import VerificacionPage from "@/app/verificacion/page";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("página de verificación", () => {
  it.each([undefined, "false"])("con flag %s no publica la verificación web", (valor) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", valor);
    expect(() => VerificacionPage()).toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  it("con flag activo sirve la landing sin un chat adicional ni campos renderizados antes de hidratar", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    const html = renderToStaticMarkup(VerificacionPage());
    expect(html).toContain("Programa tu cita presencial");
    expect(html).not.toContain("Código de verificación");
    expect(html).not.toContain("data-chat-widget");
  });
});
