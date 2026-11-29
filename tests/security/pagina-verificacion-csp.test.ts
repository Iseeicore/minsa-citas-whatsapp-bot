import { proxy } from "@/proxy";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
  vi.stubEnv("MINSA_RESPONDE_PUBLIC_URL", "https://responde.example.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("CSP de la página de verificación", () => {
  it.each(["/?v=token-reservado", "/verificacion"])("protege únicamente la entrada %s con nonce SSR y cabeceras privadas", (ruta) => {
    const respuesta = proxy(new NextRequest(`https://responde.example.test${ruta}`));
    const politica = respuesta.headers.get("Content-Security-Policy");
    const nonce = respuesta.headers.get("x-middleware-request-x-nonce");

    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(politica).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(politica).toContain(`style-src 'self' 'nonce-${nonce}'`);
    expect(politica).toContain("style-src-attr 'unsafe-inline'");
    expect(politica).toContain("connect-src 'self'");
    expect(politica).toContain("frame-ancestors 'none'");
    expect(politica).toContain("base-uri 'none'");
    expect(politica).toContain("object-src 'none'");
    expect(politica).toContain("form-action 'self'");
    expect(politica).not.toContain("'unsafe-eval'");
    expect(respuesta.headers.get("x-middleware-request-content-security-policy")).toBe(politica);
    expect(respuesta.headers.get("Cache-Control")).toContain("no-store");
    expect(respuesta.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(respuesta.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(respuesta.headers.get("X-Frame-Options")).toBe("DENY");
    expect(respuesta.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(respuesta.headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=(), payment=()");
    expect(respuesta.headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(respuesta.headers.has("Set-Cookie")).toBe(false);
    expect(politica).not.toContain("token-reservado");
  });

  it("reemplaza nonce y CSP aportados por el cliente antes de reenviar la petición a Next", () => {
    const respuesta = proxy(
      new NextRequest("https://responde.example.test/?v=reservado", {
        headers: {
          "x-nonce": "nonce-forjado",
          "Content-Security-Policy": "script-src 'unsafe-inline'",
          "X-Otro": "conservar",
        },
      }),
    );

    expect(respuesta.headers.get("x-middleware-request-x-nonce")).not.toBe("nonce-forjado");
    expect(respuesta.headers.get("x-middleware-request-content-security-policy")).toBe(respuesta.headers.get("Content-Security-Policy"));
    expect(respuesta.headers.get("x-middleware-request-x-otro")).toBe("conservar");
  });

  it("genera un nonce nuevo e impredecible en cada petición de página", () => {
    const nonces = Array.from({ length: 8 }, () =>
      proxy(new NextRequest("https://responde.example.test/verificacion")).headers.get("x-middleware-request-x-nonce"),
    );

    expect(nonces.every((nonce) => /^[A-Za-z0-9_-]{43}$/.test(nonce ?? ""))).toBe(true);
    expect(new Set(nonces).size).toBe(8);
  });

  it.each(["/", "/?x=1", "/?v2=otro", "/sandbox?v=reservado", "/api/verificacion/sesion", "/verificacion/otra"])(
    "no cambia cabeceras de %s",
    (ruta) => {
      const respuesta = proxy(new NextRequest(`https://responde.example.test${ruta}`));

      expect(respuesta.headers.get("Content-Security-Policy")).toBeNull();
      expect(respuesta.headers.get("Cache-Control")).toBeNull();
      expect(respuesta.headers.get("Referrer-Policy")).toBeNull();
      expect(respuesta.headers.get("x-middleware-request-x-nonce")).toBeNull();
    },
  );

  it("protege parámetros vacíos o duplicados sin canjearlos ni emitir cookies", () => {
    const respuesta = proxy(new NextRequest("https://responde.example.test/?v=&v=reservado"));

    expect(respuesta.headers.get("Content-Security-Policy")).toContain("'strict-dynamic'");
    expect(respuesta.headers.has("Set-Cookie")).toBe(false);
  });

  it("sigue protegiendo el documento que contiene el token aunque se desactive la funcionalidad", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");

    const respuesta = proxy(new NextRequest("https://responde.example.test/?v=reservado"));

    expect(respuesta.headers.get("Cache-Control")).toContain("no-store");
    expect(respuesta.headers.get("Content-Security-Policy")).toContain("'strict-dynamic'");
    expect(respuesta.headers.has("Set-Cookie")).toBe(false);
  });

  it("habilita únicamente los permisos de depuración y HMR en desarrollo, sin forzar HTTPS local", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MINSA_RESPONDE_PUBLIC_URL", "http://localhost:3000");
    const politica = proxy(new NextRequest("http://localhost:3000/verificacion")).headers.get("Content-Security-Policy");

    expect(politica).toContain("'unsafe-eval'");
    expect(politica).toContain("style-src 'self' 'unsafe-inline'");
    expect(politica).toContain("connect-src 'self' ws: wss:");
    expect(politica).not.toContain("upgrade-insecure-requests");
  });

  it("fuerza recursos HTTPS solo cuando el origen coincide con la configuración HTTPS validada", () => {
    const segura = proxy(new NextRequest("https://responde.example.test/verificacion")).headers.get("Content-Security-Policy");
    const distinta = proxy(new NextRequest("https://otro.example.test/verificacion")).headers.get("Content-Security-Policy");

    expect(segura).toContain("upgrade-insecure-requests");
    expect(distinta).not.toContain("upgrade-insecure-requests");
  });
});
