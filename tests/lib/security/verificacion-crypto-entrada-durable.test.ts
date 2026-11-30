import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { isValidEncryptedVerificacionEnvelope } from "@/lib/verificacion/verificacion-envelope-dto";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { describe, expect, it } from "vitest";

const custodia = createVerificacionCryptoFixture(Buffer.alloc(32, 63));
const contexto = { solicitudId: "entrada-ficticia", tipo: Dato.WHATSAPP_ENTRADA };
const contenido = JSON.stringify({
  messages: [{ id: "mensaje", from_user_id: "chat", type: "text", timestamp: "1", text: { body: "🙂".repeat(4_096) } }],
});

describe("custodia acotada de entradas multibyte", () => {
  it("admite un mensaje Meta de 4096 caracteres multibyte con su envoltura JSON", () => {
    expect(Buffer.byteLength(contenido)).toBeGreaterThan(16_384);
    const cifrado = custodia.encryptDatoProtegido(contenido, contexto);
    expect(custodia.decryptDatoProtegido(cifrado, contexto)).toBe(contenido);
  });
  it("no admite reutilizar una entrada grande como documento o credencial", () => {
    const cifrado = custodia.encryptDatoProtegido(contenido, contexto);
    expect(isValidEncryptedVerificacionEnvelope(cifrado)).toBe(false);
    expect(() => custodia.decryptDatoProtegido(cifrado, { ...contexto, tipo: Dato.DOCUMENTO })).toThrow(InvalidVerificacionCryptoError);
    expect(() => custodia.decryptDatoProtegido(cifrado, { ...contexto, tipo: Dato.BEARER })).toThrow(InvalidVerificacionCryptoError);
  });
  it("rechaza una entrada que supera 32KiB y mantiene 16KiB para identidad", () => {
    expect(() => custodia.encryptDatoProtegido("a".repeat(32_769), contexto)).toThrow(InvalidVerificacionCryptoError);
    expect(() => custodia.encryptDatoProtegido("a".repeat(16_385), { ...contexto, tipo: Dato.VINCULO_NONCE })).toThrow(
      InvalidVerificacionCryptoError,
    );
  });
});
