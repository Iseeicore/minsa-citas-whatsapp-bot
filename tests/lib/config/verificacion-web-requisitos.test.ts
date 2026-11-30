import { getWebVerificacionConfigCodes, getWebVerificacionEmissionConfig } from "@/lib/config/verificacion-web";
import { describe, expect, it } from "vitest";

const CONFIGURADO = {
  WEB_VERIFICATION_ENABLED: "true",
  MINSA_RESPONDE_PUBLIC_URL: "https://responde.example.test",
  WEB_VERIFICATION_ENCRYPTION_KEY: Buffer.alloc(32, 19).toString("base64"),
  DATABASE_URL: "postgresql://test:test@127.0.0.1:5432/portal_test",
  WHATSAPP_PUBLIC_PHONE_NUMBER: "51999000000",
};

describe("requisitos de activación del portal", () => {
  it("impide emitir enlaces sin un número público válido de retorno", () => {
    expect(
      getWebVerificacionEmissionConfig({
        ...CONFIGURADO,
        WHATSAPP_PUBLIC_PHONE_NUMBER: "",
      }),
    ).toBeUndefined();
    expect(
      getWebVerificacionEmissionConfig({
        ...CONFIGURADO,
        WHATSAPP_PUBLIC_PHONE_NUMBER: "no-es-numero",
      }),
    ).toBeUndefined();
  });

  it("en producción exige MINSA real y una configuración válida para recuperar trabajo durable", () => {
    expect(getWebVerificacionConfigCodes({ ...CONFIGURADO, NODE_ENV: "production" })).toEqual([
      "WEB_VERIFICATION_REAL_MINSA_REQUIRED",
      "WEB_VERIFICATION_WORKER_SECRET_MISSING",
      "WEB_VERIFICATION_RETENTION_INVALID",
    ]);
    expect(getWebVerificacionEmissionConfig({ ...CONFIGURADO, NODE_ENV: "production" })).toBeUndefined();
  });

  it("admite la simulación en desarrollo y producción con los servicios reales configurados", () => {
    expect(getWebVerificacionEmissionConfig({ ...CONFIGURADO, NODE_ENV: "test" })).toBeDefined();
    expect(
      getWebVerificacionEmissionConfig({
        ...CONFIGURADO,
        NODE_ENV: "production",
        SANDBOX_USE_REAL_MINSA: "true",
        WEB_VERIFICATION_WORKER_SECRET: "s".repeat(43),
        WEB_VERIFICATION_RETENTION_SECONDS: "86400",
      }),
    ).toBeDefined();
  });

  it("con la función apagada mantiene el flujo legado sin exigir esas variables", () => {
    expect(
      getWebVerificacionConfigCodes({
        NODE_ENV: "production",
        WEB_VERIFICATION_ENABLED: "false",
      }),
    ).toEqual([]);
  });
});
