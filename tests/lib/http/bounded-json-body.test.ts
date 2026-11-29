import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { InvalidVerificacionContractError } from "@/lib/errors/invalid-verificacion-contract-error";
import { readBoundedJsonBody } from "@/lib/http/bounded-json-body";
import { describe, expect, it, vi } from "vitest";

describe("lector JSON acotado", () => {
  it("acepta JSON mediante lectura por bloques sin usar text", async () => {
    const peticion = new Request("https://example.test", { method: "POST", body: '{"limite":1}' });
    const texto = vi.spyOn(peticion, "text");
    expect(await readBoundedJsonBody(peticion, 12)).toEqual({ limite: 1 });
    expect(texto).not.toHaveBeenCalled();
  });

  it.each(["{", "", '"demasiado largo"'])("rechaza JSON inválido o superior al límite: %j", async (body) => {
    const peticion = new Request("https://example.test", { method: "POST", body });
    await expect(readBoundedJsonBody(peticion, 12)).rejects.toBeInstanceOf(InvalidVerificacionContractError);
    await expect(readBoundedJsonBody(new Request("https://example.test", { method: "POST", body }), 12)).rejects.toMatchObject({
      code: VerificacionContractErrorCode.JSON_BODY,
    });
  });
});
