import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { createVerificacionCryptoProvider, generateCspNonce, hashVerificacionToken } from "@/lib/security/verificacion-crypto";
import { createDecipheriv, createHash, createHmac } from "node:crypto";
import { inspect } from "node:util";
import { describe, expect, it, vi } from "vitest";

const masterKey = Buffer.alloc(32, 7);
const datoContext = { solicitudId: "00000000-0000-4000-8000-000000000001", tipo: Dato.BEARER };

describe("proveedor criptográfico reconstruido de verificación", () => {
  it("genera secretos distintos y no expone bytes sin codificar", () => {
    const provider = createVerificacionCryptoProvider({ masterKey });
    const tokens = Array.from({ length: 64 }, () => provider.generateSecureToken());
    expect(new Set(tokens.map(({ token }) => token)).size).toBe(64);
    for (const token of tokens) {
      expect(Buffer.from(token.token, "base64url")).toHaveLength(32);
      expect(token.hash).toBe(createHash("sha256").update(token.token).digest("hex"));
    }
  });

  it.each([0, 1, 11, 13])("rechaza una fuente que entrega %s bytes para el vector", (byteCount) => {
    const provider = createVerificacionCryptoProvider({ masterKey, generateBytes: () => Buffer.alloc(byteCount) });
    expect(() => provider.encryptDatoProtegido("dato", datoContext)).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.ENTROPY }),
    );
  });

  it("conserva el contexto y la clave entregados por el consumidor", () => {
    const originalContext = structuredClone(datoContext);
    const originalKey = Buffer.from(masterKey);
    const provider = createVerificacionCryptoProvider({ masterKey });
    const encrypted = provider.encryptDatoProtegido("dato", datoContext);
    provider.decryptDatoProtegido(encrypted, datoContext);
    expect(datoContext).toEqual(originalContext);
    expect(masterKey).toEqual(originalKey);
  });

  it("no traduce errores de programación del contrato de token", () => {
    const originalError = new TypeError("Fallo de contrato reservado");
    const invalidValue = {
      toString: () => {
        throw originalError;
      },
    } as unknown as string;
    const provider = createVerificacionCryptoProvider({ masterKey });
    expect(() => provider.hashVerificacionToken(invalidValue)).toThrow(originalError);
    expect(() => provider.isSesionCsrfValid(Buffer.alloc(32, 19).toString("base64url"), invalidValue)).toThrow(originalError);
  });
  it("genera nonce CSP sin solicitar una clave ni crear custodia", () => {
    const nonces = Array.from({ length: 8 }, () => generateCspNonce());

    expect(nonces.every((nonce) => /^[A-Za-z0-9_-]{43}$/.test(nonce))).toBe(true);
    expect(new Set(nonces).size).toBe(8);
  });

  it("conserva tokens de 32 bytes y su SHA-256 sin incluir el secreto en el hash", () => {
    const generateBytes = vi.fn((byteCount: number) => Buffer.alloc(byteCount, 11));
    const provider = createVerificacionCryptoProvider({ masterKey, generateBytes });

    const generatedToken = provider.generateSecureToken();

    expect(generatedToken.token).toBe(Buffer.alloc(32, 11).toString("base64url"));
    expect(generatedToken.hash).toBe(createHash("sha256").update(generatedToken.token).digest("hex"));
    expect(generateBytes).toHaveBeenCalledExactlyOnceWith(32);
    expect(generatedToken.hash).not.toContain(generatedToken.token);
  });

  it.each(["", "MINSA-7F3K-9Q2P", "a".repeat(42), "!".repeat(43), "_".repeat(43)])(
    "rechaza el token no canónico %s con su error específico",
    (invalidToken) => {
      expect(() => hashVerificacionToken(invalidToken)).toThrow(
        expect.objectContaining({ code: VerificacionCryptoErrorCode.TOKEN_FORMAT }),
      );
    },
  );

  it("conserva el vector independiente HKDF de huellas y captura la clave una sola vez", () => {
    const mutableKey = Buffer.from(masterKey);
    const provider = createVerificacionCryptoProvider({ masterKey: mutableKey });
    mutableKey.fill(0);

    expect(provider.hashEmisor("AR.bsuid-fixture")).toBe("2e52302e1258146eb28eed8d79a1ab271feb68faba53773bb7251ed268788ae3");
    expect(provider.hashEmisor("AR.bsuid-otro")).not.toBe(provider.hashEmisor("AR.bsuid-fixture"));
  });

  it("conserva la subclave CSRF independiente y rechaza otra sesión o clave", () => {
    const provider = createVerificacionCryptoProvider({ masterKey });
    const tokenSesion = Buffer.alloc(32, 19).toString("base64url");
    const expectedCsrf = createHmac("sha256", Buffer.from("e35011de6e6c25e37b1c28ed38a6b6744e944b5fee3991047d27269a237d4c7c", "hex"))
      .update(`verificacion-web:csrf:v1\0${tokenSesion}`)
      .digest("base64url");

    expect(provider.createSesionCsrf(tokenSesion)).toBe(expectedCsrf);
    expect(provider.isSesionCsrfValid(tokenSesion, expectedCsrf)).toBe(true);
    expect(provider.isSesionCsrfValid(Buffer.alloc(32, 20).toString("base64url"), expectedCsrf)).toBe(false);
    expect(provider.isSesionCsrfValid(tokenSesion, "no-es-un-csrf")).toBe(false);
    expect(createVerificacionCryptoProvider({ masterKey: Buffer.alloc(32, 8) }).isSesionCsrfValid(tokenSesion, expectedCsrf)).toBe(false);
  });

  it("mantiene el sobre AES-256-GCM y el AAD compatibles con el vector anterior", () => {
    const generateBytes = vi.fn((byteCount: number) => Buffer.alloc(byteCount, 13));
    const provider = createVerificacionCryptoProvider({ masterKey, generateBytes });

    const encryptedEnvelope = provider.encryptDatoProtegido("dato-protegido", datoContext);
    const [version, encodedVector, encodedContent, encodedTag] = encryptedEnvelope.split(".");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from("1c6893b141eff376fc6ee1766e821d278aa95ad2ac013e6bebb31972bb2f9f14", "hex"),
      Buffer.from(encodedVector, "base64url"),
    );
    decipher.setAAD(Buffer.from(JSON.stringify(["solicitud_verificacion", datoContext.solicitudId, datoContext.tipo])));
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));

    expect(version).toBe("v1");
    expect(Buffer.from(encodedVector, "base64url")).toEqual(Buffer.alloc(12, 13));
    expect(Buffer.from(encodedTag, "base64url")).toHaveLength(16);
    expect(Buffer.concat([decipher.update(Buffer.from(encodedContent, "base64url")), decipher.final()]).toString("utf8")).toBe(
      "dato-protegido",
    );
    expect(provider.decryptDatoProtegido(encryptedEnvelope, datoContext)).toBe("dato-protegido");
    expect(generateBytes).toHaveBeenCalledExactlyOnceWith(12);
  });

  it.each([Dato.DOCUMENTO, Dato.VINCULO_NONCE, Dato.WHATSAPP_ENTRADA])(
    "no permite descifrar un bearer bajo el propósito %s",
    (otherKind) => {
      const provider = createVerificacionCryptoProvider({ masterKey });
      const encryptedEnvelope = provider.encryptDatoProtegido("credencial-prueba", datoContext);

      expect(() => provider.decryptDatoProtegido(encryptedEnvelope, { ...datoContext, tipo: otherKind })).toThrow(
        expect.objectContaining({ code: VerificacionCryptoErrorCode.AUTHENTICATION }),
      );
    },
  );

  it("rechaza otra solicitud, otra clave y una etiqueta alterada", () => {
    const provider = createVerificacionCryptoProvider({ masterKey });
    const encryptedEnvelope = provider.encryptDatoProtegido("credencial-prueba", datoContext);
    const tamperedParts = encryptedEnvelope.split(".");
    tamperedParts[3] = Buffer.alloc(16).toString("base64url");

    expect(() => provider.decryptDatoProtegido(encryptedEnvelope, { ...datoContext, solicitudId: "otra-solicitud" })).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.AUTHENTICATION }),
    );
    expect(() =>
      createVerificacionCryptoProvider({ masterKey: Buffer.alloc(32, 8) }).decryptDatoProtegido(encryptedEnvelope, datoContext),
    ).toThrow(expect.objectContaining({ code: VerificacionCryptoErrorCode.AUTHENTICATION }));
    expect(() => provider.decryptDatoProtegido(tamperedParts.join("."), datoContext)).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.AUTHENTICATION }),
    );
  });

  it.each(["", "v2.a.b.c", "v1.a.b", "v1.!.!.!", "v1.YQ.YQ.YQ"])(
    "rechaza el sobre malformado %s sin incluirlo en el error",
    (invalidEnvelope) => {
      const provider = createVerificacionCryptoProvider({ masterKey });

      expect(() => provider.decryptDatoProtegido(invalidEnvelope, datoContext)).toThrow(
        expect.objectContaining({ code: VerificacionCryptoErrorCode.ENVELOPE_FORMAT }),
      );
    },
  );

  it.each([0, 16, 31, 33])("rechaza una clave de %s bytes sin crear el proveedor", (byteCount) => {
    expect(() => createVerificacionCryptoProvider({ masterKey: Buffer.alloc(byteCount) })).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.INVALID_KEY }),
    );
  });

  it("distingue una clave ausente de un dato o un contexto inválido", () => {
    const provider = createVerificacionCryptoProvider({ masterKey });

    expect(() => createVerificacionCryptoProvider({ masterKey: undefined })).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.MISSING_KEY }),
    );
    expect(() => provider.encryptDatoProtegido("", datoContext)).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.INVALID_DATO }),
    );
    expect(() => provider.encryptDatoProtegido("dato", { ...datoContext, solicitudId: " " })).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.INVALID_CONTEXT }),
    );
  });

  it.each([
    [Dato.BEARER, 16_384],
    [Dato.WHATSAPP_ENTRADA, 32_768],
  ])("conserva el límite de %s en %s bytes y rechaza el siguiente byte", (dataKind, maxBytes) => {
    const provider = createVerificacionCryptoProvider({ masterKey });
    const boundedContext = { ...datoContext, tipo: dataKind as Dato };
    const protectedDato = "x".repeat(Number(maxBytes));

    const encryptedEnvelope = provider.encryptDatoProtegido(protectedDato, boundedContext);

    expect(provider.decryptDatoProtegido(encryptedEnvelope, boundedContext)).toBe(protectedDato);
    expect(() => provider.encryptDatoProtegido(`${protectedDato}x`, boundedContext)).toThrow(
      expect.objectContaining({ code: VerificacionCryptoErrorCode.INVALID_DATO }),
    );
  });

  it.each([0, 1, 31, 33])("rechaza un generador que entrega %s bytes para el token", (byteCount) => {
    const provider = createVerificacionCryptoProvider({ masterKey, generateBytes: () => Buffer.alloc(byteCount) });

    expect(() => provider.generateSecureToken()).toThrow(expect.objectContaining({ code: VerificacionCryptoErrorCode.ENTROPY }));
  });

  it("conserva únicamente una causa saneada cuando el generador externo falla", () => {
    const transportCause = Object.assign(new Error("SELECT privado 12345678"), { code: "ECONNREFUSED" });
    const provider = createVerificacionCryptoProvider({
      masterKey,
      generateBytes: () => {
        throw new Error("credencial-privada", { cause: transportCause });
      },
    });
    let capturedError: unknown;
    try {
      provider.generateSecureToken();
    } catch (error) {
      capturedError = error;
    }

    expect(capturedError).toBeInstanceOf(InvalidVerificacionCryptoError);
    expect(capturedError).toMatchObject({ code: VerificacionCryptoErrorCode.ENTROPY });
    expect(capturedError).toMatchObject({ cause: { sourceType: "Error", sourceCode: "ECONNREFUSED" } });
    expect(`${JSON.stringify(capturedError)}${inspect(capturedError)}`).not.toMatch(/SELECT|12345678|credencial-privada/);
  });

  it("coteja secretos sin depender de su longitud", () => {
    const provider = createVerificacionCryptoProvider({ masterKey });

    expect(provider.areSecretsEqual("secreto", "secreto")).toBe(true);
    expect(provider.areSecretsEqual("secreto", "otro-más-largo")).toBe(false);
  });
});
