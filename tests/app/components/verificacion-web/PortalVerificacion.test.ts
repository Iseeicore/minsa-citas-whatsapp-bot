import { PortalVerificacion } from "@/app/components/verificacion-web/PortalVerificacion";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

describe("interfaz de verificación web", () => {
  it("el primer render servidor permanece cerrado y no consulta ni consume enlaces", () => {
    const transporte = vi.spyOn(globalThis, "fetch");
    try {
      expect(renderToStaticMarkup(createElement(PortalVerificacion))).toBe("");
      expect(transporte).not.toHaveBeenCalled();
    } finally {
      transporte.mockRestore();
    }
  });
});
