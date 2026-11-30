import { PersistenciaErrorCode } from "@/lib/enums/verificacion/persistencia-error-code";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import { createPrismaNumeroWhatsappStore } from "@/lib/verificacion/numero-whatsapp-store";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import { createPrismaClientFixture } from "@/tests/support/solicitud-verificacion";
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

function createNumeroStoreFixture() {
  const findUnique = vi.fn<(input: Prisma.UsuarioFindUniqueArgs) => Promise<{ phoneNumber: string | null } | null>>();
  const base = createPrismaClientFixture();
  const client = new Proxy(base.client, {
    get(target, property) {
      if (property === "usuario") return { findUnique };
      return Reflect.get(target, property);
    },
  });
  const store = createPrismaNumeroWhatsappStore({ client, executor: createPersistenciaExecutorFixture() });
  return { store, findUnique };
}

describe("numero-whatsapp-store", () => {
  it.each([
    { stored: { phoneNumber: "51911222333" }, expected: "51911222333" },
    { stored: { phoneNumber: null }, expected: undefined },
    { stored: null, expected: undefined },
  ])("devuelve solo el teléfono almacenado: %j", async ({ stored, expected }) => {
    const fixture = createNumeroStoreFixture();
    fixture.findUnique.mockResolvedValue(stored);
    const opaqueEmisor = "bsuid-opaco-con-digitos-51999888777";

    const number = await fixture.store.findNumeroByWhatsappEmisor(opaqueEmisor);

    expect(number).toBe(expected);
    expect(fixture.findUnique).toHaveBeenCalledExactlyOnceWith({ where: { waId: opaqueEmisor }, select: { phoneNumber: true } });
  });

  it("propaga el fallo de persistencia tipado sin exponer el mensaje del proveedor", async () => {
    const fixture = createNumeroStoreFixture();
    fixture.findUnique.mockRejectedValue(new Prisma.PrismaClientInitializationError("SELECT secreto=12345678", "test", "P1001"));

    const outcome = fixture.store.findNumeroByWhatsappEmisor("bsuid-ficticio");

    await expect(outcome).rejects.toBeInstanceOf(PersistenciaOperationError);
    await expect(outcome).rejects.toMatchObject({ code: PersistenciaErrorCode.UNAVAILABLE, cause: { sourceCode: "P1001" } });
    await expect(outcome).rejects.not.toMatchObject({ message: expect.stringMatching(/SELECT|12345678/) });
  });
});
