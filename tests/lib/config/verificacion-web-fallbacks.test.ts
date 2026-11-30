import { findMinsaRespondePublicUrl, getPortalVerificacionConfig } from "@/lib/config/verificacion-web";
import { afterEach, describe, expect, it, vi } from "vitest";

const NativeUrl = globalThis.URL;
const portalEnv = {
  NODE_ENV: "test",
  WEB_VERIFICATION_ENABLED: "true",
  DATABASE_URL: "postgresql://test:test@localhost:5432/test_verificacion",
  MINSA_RESPONDE_PUBLIC_URL: "https://responde.example.test",
  WEB_VERIFICATION_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  WHATSAPP_PUBLIC_PHONE_NUMBER: "51999000111",
  MINSA_DIGITAL_APP_URL: "https://digital.example.test",
};

function stubUrlFailure(target: string, failure: Error): void {
  vi.stubGlobal(
    "URL",
    vi.fn(function (input: string | URL, base?: string | URL) {
      if (input === target) throw failure;
      return new NativeUrl(input, base);
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("respaldo explícito al interpretar los orígenes configurados", () => {
  it("findMinsaRespondePublicUrl devuelve ausencia ante TypeError de formato", () => {
    const target = portalEnv.MINSA_RESPONDE_PUBLIC_URL;
    stubUrlFailure(target, new TypeError("formato no admitido"));
    expect(findMinsaRespondePublicUrl(portalEnv)).toBeUndefined();
  });

  it("findMinsaRespondePublicUrl propaga un error inesperado del constructor", () => {
    const failure = new RangeError("fallo de programación");
    stubUrlFailure(portalEnv.MINSA_RESPONDE_PUBLIC_URL, failure);
    expect(() => findMinsaRespondePublicUrl(portalEnv)).toThrow(failure);
  });

  it("findMinsaDigitalRegistroUrl omite el registro ante TypeError sin bloquear la verificación", () => {
    stubUrlFailure(portalEnv.MINSA_DIGITAL_APP_URL, new TypeError("formato no admitido"));
    const config = getPortalVerificacionConfig(portalEnv);
    expect(config).toBeDefined();
    expect(config?.urlRegistro).toBeUndefined();
  });

  it("findMinsaDigitalRegistroUrl propaga un error inesperado en vez de ocultarlo", () => {
    const failure = new RangeError("fallo de programación");
    stubUrlFailure(portalEnv.MINSA_DIGITAL_APP_URL, failure);
    expect(() => getPortalVerificacionConfig(portalEnv)).toThrow(failure);
  });
});
