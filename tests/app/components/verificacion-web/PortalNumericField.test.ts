import { PortalNumericField } from "@/app/components/verificacion-web/PortalNumericField";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("interfaz de verificación web", () => {
  it("vincula un campo inválido con el motivo accesible", () => {
    const contenido = renderToStaticMarkup(
      createElement(PortalNumericField, {
        label: "Documento",
        value: "abc",
        maxLength: 8,
        loading: false,
        invalidReason: "Solo dígitos",
        onChange: () => undefined,
        onEnter: () => undefined,
      }),
    );
    expect(contenido).toContain('aria-invalid="true"');
    expect(contenido).toMatch(/aria-describedby="[^"]+-motivo"/);
    expect(contenido).toContain("Solo dígitos");
  });
});
