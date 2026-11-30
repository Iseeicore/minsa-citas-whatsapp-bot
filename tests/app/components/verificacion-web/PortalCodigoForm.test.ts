import { PortalCodigoForm } from "@/app/components/verificacion-web/PortalCodigoForm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("interfaz de verificación web", () => {
  it("ofrece autocompletado OTP numérico y conserva el foco durante una consulta", () => {
    const contenido = renderToStaticMarkup(
      createElement(PortalCodigoForm, {
        loading: true,
        onSubmit: async () => undefined,
        onResend: async () => undefined,
      }),
    );
    const entrada = contenido.match(/<input[^>]*>/)?.[0];
    expect(entrada).toContain('autoComplete="one-time-code"');
    expect(entrada).toContain('inputMode="numeric"');
    expect(entrada).toContain('readOnly=""');
    expect(entrada).toContain('aria-busy="true"');
    expect(entrada).not.toContain('disabled=""');
  });
  it("deshabilita otro reenvío cuando el servidor informa que llegó al tope", () => {
    const contenido = renderToStaticMarkup(
      createElement(PortalCodigoForm, {
        loading: false,
        canResend: false,
        onSubmit: async () => undefined,
        onResend: async () => undefined,
      }),
    );
    const boton = contenido.match(/<button[^>]*>Enviar otro código<\/button>/)?.[0];
    expect(boton).toContain('disabled=""');
  });
});
