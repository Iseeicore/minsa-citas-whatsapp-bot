import { createPaginaVerificacionHeaders } from "@/lib/security/verificacion-page-headers";
import { describe, expect, it } from "vitest";

const NONCE = "A".repeat(43);

describe("política de contenido de la verificación web", () => {
  it("permite únicamente scripts con nonce y mantiene independientes los atributos de estilo", () => {
    const { policy, headers } = createPaginaVerificacionHeaders(NONCE, {
      desarrollo: false,
      forzarHttps: false,
    });
    const directives = policy.split("; ");

    expect(directives.find((directiveValue) => directiveValue.startsWith("script-src "))).toBe(
      `script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'`,
    );
    expect(directives.find((directiveValue) => directiveValue.startsWith("style-src "))).toBe(`style-src 'self' 'nonce-${NONCE}'`);
    expect(directives).toContain("style-src-attr 'unsafe-inline'");
    expect(directives).toContain("img-src 'self' data: blob:");
    expect(directives).toContain("font-src 'self'");
    expect(directives).toContain("connect-src 'self'");
    expect(headers.get("Content-Security-Policy")).toBe(policy);
  });

  it("crea cabeceras independientes por respuesta sin modificar el catálogo", () => {
    const primera = createPaginaVerificacionHeaders(NONCE, { desarrollo: false, forzarHttps: false });
    primera.headers.set("Cache-Control", "public");
    const segunda = createPaginaVerificacionHeaders("B".repeat(43), {
      desarrollo: false,
      forzarHttps: false,
    });

    expect(segunda.headers.get("Cache-Control")).toContain("no-store");
    expect(segunda.policy).not.toContain(`'nonce-${NONCE}'`);
  });
});
