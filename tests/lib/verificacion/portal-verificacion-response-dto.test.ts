import { portalVerificacionViewSchema } from "@/lib/verificacion/portal-verificacion-response-dto";
import { describe, expect, it } from "vitest";

describe("contrato público de la verificación web", () => {
  it("admite la vista de retorno sin datos de identidad", () => {
    expect(
      portalVerificacionViewSchema.safeParse({
        paso: "VINCULO",
        csrf: "A".repeat(43),
        numeroWhatsappEnmascarado: "***0777",
        urlWhatsapp: "https://wa.me/51999000000?text=Continuar",
      }).success,
    ).toBe(true);
  });

  it.each(["bearer", "numeroDocumento", "tokenSesion", "twofaId"])("rechaza el campo privado %s", (campo) => {
    expect(portalVerificacionViewSchema.safeParse({ paso: "DOCUMENTO", [campo]: "dato-privado" }).success).toBe(false);
  });

  it.each(["javascript:alert(1)", "https://wa.me.evil.test/51999000000", "https://usuario:clave@wa.me/51999000000"])(
    "rechaza el retorno no autorizado %s",
    (urlWhatsapp) => {
      expect(portalVerificacionViewSchema.safeParse({ paso: "VINCULO", urlWhatsapp }).success).toBe(false);
    },
  );

  it("rechaza estados desconocidos y enlaces de registro con credenciales", () => {
    expect(portalVerificacionViewSchema.safeParse({ paso: "OTRO" }).success).toBe(false);
    expect(portalVerificacionViewSchema.safeParse({ paso: "DOCUMENTO", urlRegistro: "https://usuario:clave@minsa.test/" }).success).toBe(
      false,
    );
  });
  it.each(["", "csrf-sin-formato", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "%"])(
    "rechaza csrf con formato inválido %j",
    (csrf) => {
      expect(portalVerificacionViewSchema.safeParse({ paso: "DOCUMENTO", csrf }).success).toBe(false);
    },
  );
});
