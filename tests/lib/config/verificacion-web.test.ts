import { isVerificacionWebEnabled } from "@/lib/config/features";
import {
  findMinsaRespondePublicUrl,
  findWebVerificacionEncryptionKey,
  getWebVerificacionEmissionConfig,
} from "@/lib/config/verificacion-web";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkConfig, reportConfigIssues } from "@/lib/config/config-errors";
import { configureLogger } from "@/lib/observability/logger";

const ENTORNO_VALIDO = {
  NODE_ENV: "test",
  MINSA_DIGITAL_APP_URL: "https://digital.example.test",
  META_APP_SECRET: "test-secret",
  META_ACCESS_TOKEN: "test-token",
  META_PHONE_NUMBER_ID: "123",
};
const CLAVE = Buffer.alloc(32, 17).toString("base64");
const ENTORNO_ACTIVO = {
  ...ENTORNO_VALIDO,
  WEB_VERIFICATION_ENABLED: "true",
  MINSA_RESPONDE_PUBLIC_URL: "https://responde.example.test",
  WEB_VERIFICATION_ENCRYPTION_KEY: CLAVE,
  DATABASE_URL: "postgresql://test:test@localhost:5432/test_verificacion",
  WHATSAPP_PUBLIC_PHONE_NUMBER: "51999000000",
};
const codigosDe = (entorno: Record<string, string | undefined>) => checkConfig(entorno).map((issue) => issue.code);

afterEach(() => vi.unstubAllEnvs());

describe("configuración de verificación web", () => {
  it("habilita la emisión solo con bandera y configuración completas", () => {
    expect(getWebVerificacionEmissionConfig(ENTORNO_ACTIVO)).toEqual({
      urlPublica: "https://responde.example.test",
    });
    expect(getWebVerificacionEmissionConfig(ENTORNO_VALIDO)).toBeUndefined();
  });

  it("lee la configuración de emisión desde el entorno del servidor", () => {
    for (const [variable, valor] of Object.entries(ENTORNO_ACTIVO)) vi.stubEnv(variable, valor);
    expect(getWebVerificacionEmissionConfig(process.env)).toEqual({
      urlPublica: "https://responde.example.test",
    });
  });

  it.each([
    { WEB_VERIFICATION_ENABLED: "false" },
    { MINSA_RESPONDE_PUBLIC_URL: "https://usuario:clave@responde.example.test" },
    { WEB_VERIFICATION_ENCRYPTION_KEY: "clave-invalida" },
    { DATABASE_ENABLED: "false" },
    { DATABASE_URL: " " },
  ])("bloquea la emisión con configuración incompleta o inválida: %j", (cambio) => {
    expect(getWebVerificacionEmissionConfig({ ...ENTORNO_ACTIVO, ...cambio })).toBeUndefined();
  });
  it.each([
    { valor: undefined, activada: false },
    { valor: "true", activada: true },
    { valor: "false", activada: false },
    { valor: "1", activada: false },
    { valor: "TRUE", activada: true },
    { valor: "True", activada: true },
    { valor: " true ", activada: true },
    { valor: "\ttrue\n", activada: true },
  ])("normaliza la bandera antes de decidir su activación: $valor", ({ valor, activada }) => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", valor);

    expect(isVerificacionWebEnabled()).toBe(activada);
  });

  it("no exige datos de verificación mientras permanece desactivada", () => {
    expect(codigosDe(ENTORNO_VALIDO)).toEqual([]);
    expect(
      codigosDe({
        ...ENTORNO_VALIDO,
        WEB_VERIFICATION_ENABLED: "false",
        MINSA_RESPONDE_PUBLIC_URL: "not-a-url",
        WEB_VERIFICATION_ENCRYPTION_KEY: "not-a-clave",
        DATABASE_ENABLED: "false",
      }),
    ).toEqual([]);
  });

  it.each(["1", "yes", "enabled", "truth"])("informa la bandera inválida %j sin activarla", (valor) => {
    expect(codigosDe({ ...ENTORNO_VALIDO, WEB_VERIFICATION_ENABLED: valor })).toEqual(["WEB_VERIFICATION_ENABLED_INVALID"]);
  });

  it.each(["TRUE", " true "])("emite enlaces con la bandera normalizada %j y configuración completa", (bandera) => {
    expect(
      getWebVerificacionEmissionConfig({
        ...ENTORNO_ACTIVO,
        WEB_VERIFICATION_ENABLED: bandera,
      }),
    ).toEqual({
      urlPublica: ENTORNO_ACTIVO.MINSA_RESPONDE_PUBLIC_URL,
    });
  });

  it("valida las condiciones necesarias al activarse", () => {
    expect(codigosDe(ENTORNO_ACTIVO)).toEqual([]);
    expect(codigosDe({ ...ENTORNO_VALIDO, WEB_VERIFICATION_ENABLED: "true" })).toEqual([
      "MINSA_RESPONDE_PUBLIC_URL_MISSING",
      "WEB_VERIFICATION_ENCRYPTION_KEY_MISSING",
      "WHATSAPP_PUBLIC_PHONE_NUMBER_MISSING",
      "WEB_VERIFICATION_DATABASE_REQUIRED",
    ]);
    expect(codigosDe({ ...ENTORNO_ACTIVO, DATABASE_ENABLED: "false" })).toEqual(["WEB_VERIFICATION_DATABASE_REQUIRED"]);
    expect(codigosDe({ ...ENTORNO_ACTIVO, DATABASE_URL: " " })).toEqual(["WEB_VERIFICATION_DATABASE_REQUIRED"]);
  });

  it("normaliza el origen propio sin reutilizar el origen de MINSA Digital", () => {
    expect(
      findMinsaRespondePublicUrl({
        MINSA_RESPONDE_PUBLIC_URL: " https://RESPONDE.example.test/ ",
      }),
    ).toBe("https://responde.example.test");
    expect(findMinsaRespondePublicUrl(ENTORNO_VALIDO)).toBeUndefined();
  });

  it.each([
    "not-a-url",
    "http://responde.example.test",
    "https://user:password@responde.example.test",
    "https://responde.example.test/otra-ruta",
    "https://responde.example.test/?v=token",
    "https://responde.example.test/#token",
    "https://responde.example.test/?",
    "https://responde.example.test/#",
    "javascript:alert(1)",
  ])("rechaza una URL insegura o con componentes adicionales al origen: %j", (valor) => {
    expect(findMinsaRespondePublicUrl({ MINSA_RESPONDE_PUBLIC_URL: valor, NODE_ENV: "production" })).toBeUndefined();
    expect(codigosDe({ ...ENTORNO_ACTIVO, MINSA_RESPONDE_PUBLIC_URL: valor })).toEqual(["MINSA_RESPONDE_PUBLIC_URL_INVALID"]);
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"])(
    "admite HTTP local solo en desarrollo o pruebas explícitos: %s",
    (url) => {
      for (const NODE_ENV of ["development", "test"]) {
        expect(findMinsaRespondePublicUrl({ MINSA_RESPONDE_PUBLIC_URL: url, NODE_ENV })).toBe(url);
      }
      expect(findMinsaRespondePublicUrl({ MINSA_RESPONDE_PUBLIC_URL: url, NODE_ENV: "production" })).toBeUndefined();
      expect(findMinsaRespondePublicUrl({ MINSA_RESPONDE_PUBLIC_URL: url })).toBeUndefined();
      expect(
        findMinsaRespondePublicUrl({
          MINSA_RESPONDE_PUBLIC_URL: "http://localhost.example.test:3000",
          NODE_ENV: "test",
        }),
      ).toBeUndefined();
    },
  );

  it("obtiene una clave canónica base64 de 256 bits", () => {
    expect(findWebVerificacionEncryptionKey({ WEB_VERIFICATION_ENCRYPTION_KEY: CLAVE })).toEqual(Buffer.alloc(32, 17));
    expect(findWebVerificacionEncryptionKey({})).toBeUndefined();
  });

  it.each([" ", "invalid", Buffer.alloc(31).toString("base64"), Buffer.alloc(33).toString("base64"), CLAVE.slice(0, -1), CLAVE + " "])(
    "rechaza una clave ausente o no canónica sin exponer su valor: %j",
    (clave) => {
      expect(findWebVerificacionEncryptionKey({ WEB_VERIFICATION_ENCRYPTION_KEY: clave })).toBeUndefined();
      const errores = checkConfig({ ...ENTORNO_ACTIVO, WEB_VERIFICATION_ENCRYPTION_KEY: clave });
      expect(errores).toEqual([
        expect.objectContaining({
          code: clave.trim() ? "WEB_VERIFICATION_ENCRYPTION_KEY_INVALID" : "WEB_VERIFICATION_ENCRYPTION_KEY_MISSING",
          value: "",
        }),
      ]);
    },
  );

  it("informa errores sin registrar claves ni la conexión de base de datos", () => {
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_level, line) => lineas.push(line), level: "info" });
    const claveInvalida = "invalid-secret-clave-for-test";
    const urlInvalida = "https://name:sensitive-password@example.test";
    try {
      const errores = reportConfigIssues({
        ...ENTORNO_ACTIVO,
        MINSA_RESPONDE_PUBLIC_URL: urlInvalida,
        WEB_VERIFICATION_ENCRYPTION_KEY: claveInvalida,
      });
      expect(errores.map((issue) => issue.code)).toEqual(["MINSA_RESPONDE_PUBLIC_URL_INVALID", "WEB_VERIFICATION_ENCRYPTION_KEY_INVALID"]);
      expect(lineas).toHaveLength(2);
      expect(lineas.join("\n")).not.toContain(claveInvalida);
      expect(lineas.join("\n")).not.toContain(urlInvalida);
      expect(lineas.join("\n")).not.toContain(ENTORNO_ACTIVO.DATABASE_URL);
    } finally {
      restaurar();
    }
  });
});
