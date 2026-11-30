import { findWebVerificacionLinkToken, redactVerificacionSendDiagnostic } from "@/lib/whatsapp/privacidad-verificacion-web";
import { VERIFICACION_REDACTED_VALUE } from "@/lib/constants/verificacion/privacidad";
import { afterEach, describe, expect, it, vi } from "vitest";

const token = Buffer.alloc(32, 19).toString("base64url");
const verificationUrl = `https://responde.example.test/?v=${token}`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("privacidad del enlace de verificación en WhatsApp", () => {
  it("conserva números finitos y booleanos y oculta diagnósticos no finitos", () => {
    expect(
      redactVerificacionSendDiagnostic(
        { finite: 400, yes: true, no: false, nan: NaN, infinity: Infinity, negativeInfinity: -Infinity },
        token,
      ),
    ).toEqual({
      finite: 400,
      yes: true,
      no: false,
      nan: VERIFICACION_REDACTED_VALUE,
      infinity: VERIFICACION_REDACTED_VALUE,
      negativeInfinity: VERIFICACION_REDACTED_VALUE,
    });
  });
  it.each(["URL inválida", "", "https://example.test/registro", `https://example.test/?v=${"_".repeat(43)}`])(
    "descarta enlaces sin un token canónico: %s",
    (candidateUrl) => {
      expect(findWebVerificacionLinkToken(candidateUrl)).toBeUndefined();
    },
  );

  it("sigue identificando y ocultando tokens aunque el flujo público esté apagado", () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
    const identifiedToken = findWebVerificacionLinkToken(verificationUrl);
    expect(identifiedToken).toBe(token);
    const diagnostic = redactVerificacionSendDiagnostic({ url: verificationUrl, message: `Eco ${token}` }, identifiedToken);
    expect(JSON.stringify(diagnostic)).not.toContain(token);
  });

  it("no oculta fallos inesperados de la implementación de URL", () => {
    const originalError = new RangeError("Fallo de contrato reservado");
    vi.stubGlobal("URL", function rejectUrlConstruction() {
      throw originalError;
    });
    try {
      findWebVerificacionLinkToken(verificationUrl);
      expect.fail("El fallo de contrato debe propagarse.");
    } catch (error) {
      expect(error).toBe(originalError);
    }
  });

  it("preserva tipos seguros y evita publicar objetos o el mensaje original de un error", () => {
    const originalError = new Error(`Eco ${token}`);
    originalError.name = `Meta-${token}`;
    const diagnostic = redactVerificacionSendDiagnostic(
      { error: originalError, text: token, status: 400, retry: false, absent: null, missing: undefined, nested: { token } },
      token,
    );
    expect(JSON.stringify(diagnostic)).not.toContain(token);
    expect(diagnostic).toMatchObject({ status: 400, retry: false, absent: null, missing: undefined });
    expect(diagnostic.error).toMatchObject({ name: expect.any(String), message: expect.any(String) });
    expect(diagnostic.nested).toEqual(expect.any(String));
  });

  it("mantiene el diagnóstico original cuando el CTA no es de verificación", () => {
    const diagnostic = { status: 400, message: "CTA heredado" };
    expect(redactVerificacionSendDiagnostic(diagnostic, undefined)).toBe(diagnostic);
  });
});
