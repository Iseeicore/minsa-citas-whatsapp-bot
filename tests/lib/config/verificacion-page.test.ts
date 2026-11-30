import { getVerificacionPageConfig } from "@/lib/config/verificacion-page";

import { describe, expect, it } from "vitest";

describe("configuración de las cabeceras de la página de verificación", () => {
  it("reserva las excepciones de HMR al ambiente de desarrollo", () => {
    expect(
      getVerificacionPageConfig("http://localhost:3000", {
        NODE_ENV: "development",
        MINSA_RESPONDE_PUBLIC_URL: "http://localhost:3000",
      }),
    ).toEqual({ desarrollo: true, forzarHttps: false });
    expect(getVerificacionPageConfig("http://localhost:3000", { NODE_ENV: "test" })).toEqual({
      desarrollo: false,
      forzarHttps: false,
    });
  });

  it.each([
    undefined,
    "http://responde.example.test",
    "https://usuario:clave@responde.example.test",
    "https://responde.example.test/otra",
    "no-es-url",
  ])("no fuerza recursos HTTPS con un origen público inválido o ausente: %s", (origen) => {
    expect(
      getVerificacionPageConfig("https://responde.example.test", {
        NODE_ENV: "production",
        MINSA_RESPONDE_PUBLIC_URL: origen,
      }),
    ).toEqual({ desarrollo: false, forzarHttps: false });
  });

  it("requiere coincidencia exacta del origen público HTTPS normalizado", () => {
    const entorno = { NODE_ENV: "production", MINSA_RESPONDE_PUBLIC_URL: "https://responde.example.test/" };

    expect(getVerificacionPageConfig("https://responde.example.test", entorno).forzarHttps).toBe(true);
    expect(getVerificacionPageConfig("https://responde.example.test:8443", entorno).forzarHttps).toBe(false);
  });
});
