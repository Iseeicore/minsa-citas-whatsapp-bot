import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { isValidEncryptedVerificacionEnvelope } from "@/lib/verificacion/verificacion-envelope-dto";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { describe, expect, it } from "vitest";

describe("sobre de custodia antes de persistir", () => {
  it("acepta solo el sobre canónico y rechaza datos en claro", () => {
    const crypto = createVerificacionCryptoFixture();
    const envelope = crypto.encryptDatoProtegido("dato", { solicitudId: "solicitud-ficticia", tipo: VerificacionProtectedDatoKind.BEARER });
    expect(isValidEncryptedVerificacionEnvelope(envelope)).toBe(true);
    for (const value of ["12345678", "token-en-claro", "v1.a.b.c", "", undefined])
      expect(isValidEncryptedVerificacionEnvelope(value as never)).toBe(false);
  });
});
