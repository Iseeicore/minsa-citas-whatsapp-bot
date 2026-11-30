import { PortalDocumentoForm } from "@/app/components/verificacion-web/PortalDocumentoForm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("interfaz de verificación web", () => {
  it("presenta DNI y carné, entrada accesible y continuación deshabilitada sin documento", () => {
    const contenido = renderToStaticMarkup(createElement(PortalDocumentoForm, { loading: false, onSubmit: async () => undefined }));
    expect(contenido).toContain("DNI");
    expect(contenido).toContain("Carné de extranjería");
    expect(contenido).toContain("Número de documento");
    expect(contenido).toContain('inputMode="numeric"');
    expect(contenido).toContain('disabled=""');
    expect(contenido).not.toContain('type="file"');
  });
});
