import { getPortalVerificacionConfig } from "@/lib/config/verificacion-web";
import { describe, expect, it } from "vitest";

const entornoValido = {
  WEB_VERIFICATION_ENABLED: "true",
  DATABASE_ENABLED: "true",
  DATABASE_URL: "postgresql://prueba:prueba@localhost:5432/portal_test",
  MINSA_RESPONDE_PUBLIC_URL: "https://responde.example.test",
  WEB_VERIFICATION_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
  WHATSAPP_PUBLIC_PHONE_NUMBER: "51999000111",
  MINSA_DIGITAL_APP_URL: "https://digital.example.test",
  SANDBOX_USE_REAL_MINSA: "true",
  WEB_VERIFICATION_WORKER_SECRET: "secreto-worker-ficticio-sin-acceso-real-2026",
  WEB_VERIFICATION_RETENTION_SECONDS: "604800",
  NODE_ENV: "production",
};

describe("configuración del portal de verificación", () => {
  it("usa el número público del bot y construye el registro sin datos personales", () => {
    const configuracion = getPortalVerificacionConfig(entornoValido);

    expect(configuracion).toMatchObject({
      origen: "https://responde.example.test",
      telefonoWhatsapp: "51999000111",
      cookieSegura: true,
      urlRegistro: "https://digital.example.test/login",
    });
  });

  it.each([
    { WEB_VERIFICATION_ENABLED: "false" },
    { DATABASE_ENABLED: "false" },
    { DATABASE_URL: "" },
    { MINSA_RESPONDE_PUBLIC_URL: "" },
    { WEB_VERIFICATION_ENCRYPTION_KEY: "" },
    { WHATSAPP_PUBLIC_PHONE_NUMBER: "" },
    { WHATSAPP_PUBLIC_PHONE_NUMBER: "+51999000111" },
    { WHATSAPP_PUBLIC_PHONE_NUMBER: "137816024870550412345" },
    { MINSA_RESPONDE_PUBLIC_URL: "http://localhost:3000" },
  ])("bloquea la configuración incompleta o inválida: %s", (cambio) => {
    expect(getPortalVerificacionConfig({ ...entornoValido, ...cambio })).toBeUndefined();
  });

  it("permite cookie local sin Secure únicamente con origen loopback de desarrollo", () => {
    const configuracion = getPortalVerificacionConfig({
      ...entornoValido,
      NODE_ENV: "development",
      MINSA_RESPONDE_PUBLIC_URL: "http://localhost:3000",
    });

    expect(configuracion?.cookieSegura).toBe(false);
  });

  it("omite un enlace de registro que contenga credenciales o use un protocolo inseguro", () => {
    expect(
      getPortalVerificacionConfig({
        ...entornoValido,
        MINSA_DIGITAL_APP_URL: "https://usuario:clave@digital.example.test",
      })?.urlRegistro,
    ).toBeUndefined();
    expect(
      getPortalVerificacionConfig({
        ...entornoValido,
        MINSA_DIGITAL_APP_URL: "http://digital.example.test",
      })?.urlRegistro,
    ).toBeUndefined();
  });
});
