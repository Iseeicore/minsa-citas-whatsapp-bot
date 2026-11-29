import { verificacionIdSchema } from "@/lib/verificacion/solicitud-id-dto";
import { describe, expect, it } from "vitest";

describe("identificadores de verificación", () => {
  it("acepta un UUID canónico", () => {
    expect(verificacionIdSchema.safeParse("00000000-0000-4000-8000-000000000001").success).toBe(true);
  });

  it.each([undefined, null, 1, "", "solicitud", " 00000000-0000-4000-8000-000000000001 "])(
    "rechaza el identificador inválido %s",
    (value) => {
      expect(verificacionIdSchema.safeParse(value).success).toBe(false);
    },
  );
});
