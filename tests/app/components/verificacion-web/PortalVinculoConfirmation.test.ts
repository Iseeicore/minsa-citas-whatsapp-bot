import { PortalVinculoConfirmation } from "@/app/components/verificacion-web/PortalVinculoConfirmation";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("interfaz de verificación web", () => {
  it("distingue documento validado de vinculación pendiente y muestra sólo el número enmascarado", () => {
    const contenido = renderToStaticMarkup(
      createElement(PortalVinculoConfirmation, {
        maskedWhatsappNumber: "***0777",
        whatsappUrl: "https://wa.me/51999000000?text=Continuar",
        loading: false,
      }),
    );
    expect(contenido).toContain("***0777");
    expect(contenido).toContain("Confirmar en WhatsApp");
    expect(contenido).toContain('rel="noopener noreferrer"');
    expect(contenido).toContain("no reconoces");
    expect(contenido).not.toContain("Sesión iniciada");
  });
  it("explica que el teléfono no está disponible y exige volver al mismo chat sin inventar un número", () => {
    const contenido = renderToStaticMarkup(
      createElement(PortalVinculoConfirmation, { whatsappUrl: "https://wa.me/51999000000?text=Continuar", loading: false }),
    );
    expect(contenido).toContain("No tenemos disponible el número");
    expect(contenido).toContain("mismo chat");
    expect(contenido).not.toContain("no reconoces este número");
    expect(contenido).not.toContain("****");
    expect(contenido).toContain("Confirmar en WhatsApp");
  });
});
