import { afterEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const db = vi.hoisted(() => ({ upsert: vi.fn() }));

vi.mock("@/lib/db/prisma", () => ({
  prisma: { usuario: { upsert: db.upsert } },
}));

import { createMemoryDniVerificadoStore, createPrismaDniVerificadoStore, saveDniVerificado } from "@/lib/usuario/dni-verificado";
import { DniVerificadoStatus } from "@/lib/enums/cita/dni-verificado-status";
import type { DniVerificadoStore } from "@/lib/types/dni-verificado.types";
import { captureLogs } from "@/tests/support/capture-logs";

const WA_ID = "51999000111";
const DNI = "45678912";

afterEach(() => {
  db.upsert.mockReset();
});

describe("saveDniVerificado", () => {
  it("keeps the verified DNI of the chat in the user, creating the user when it does not exist yet", async () => {
    db.upsert.mockResolvedValue({});

    await expect(saveDniVerificado(WA_ID, ` ${DNI} `, createPrismaDniVerificadoStore())).resolves.toBe(DniVerificadoStatus.SAVED);

    expect(db.upsert).toHaveBeenCalledWith({ where: { waId: WA_ID }, create: { waId: WA_ID, dni: DNI }, update: { dni: DNI } });
  });

  it.each(["001234567", ""])("does not keep %j, which is not a DNI", async (documento) => {
    const save = vi.fn(async () => undefined);

    await expect(saveDniVerificado(WA_ID, documento, { save })).resolves.toBe(DniVerificadoStatus.SKIPPED);

    expect(save).not.toHaveBeenCalled();
  });

  it("answers FAILED when the store fails and logs it without the DNI nor the chat id", async () => {
    const lines = captureLogs();
    const broken: DniVerificadoStore = { save: () => Promise.reject(new Error("conexion caida")) };

    await expect(saveDniVerificado(WA_ID, DNI, broken)).resolves.toBe(DniVerificadoStatus.FAILED);

    expect(lines).toEqual([expect.objectContaining({ level: "error", event: "usuario.dni_persist_failed" })]);
    expect(JSON.stringify(lines)).not.toContain(DNI);
    expect(JSON.stringify(lines)).not.toContain(WA_ID);
  });

  it("the memory store keeps it without a database", async () => {
    await expect(saveDniVerificado(WA_ID, DNI, createMemoryDniVerificadoStore())).resolves.toBe(DniVerificadoStatus.SAVED);
  });

  it("keeps Prisma diagnostics and internal frames without SQL, document, token or chat id", async () => {
    const lines = captureLogs();
    const message = `SELECT datos WHERE dni='${DNI}' AND llave='SECRETO_MARCADOR'`;
    const error = new Prisma.PrismaClientKnownRequestError(message, { code: "P2002", clientVersion: "prueba" });
    const sourceFrame = "    at guardar (C:/Users/persona_privada/repo/node_modules/@prisma/client/runtime/library.js:11:22)";
    error.stack = `${error.name}: ${message}\n${sourceFrame}`;

    expect(
      await saveDniVerificado(WA_ID, DNI, {
        save: async () => {
          throw error;
        },
      }),
    ).toBe(DniVerificadoStatus.FAILED);

    expect(lines).toEqual([
      expect.objectContaining({
        event: "usuario.dni_persist_failed",
        diagnostico: {
          sourceType: "PrismaClientKnownRequestError",
          sourceCode: "P2002",
          sourceTrace: [sourceFrame],
        },
      }),
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/SELECT|SECRETO_MARCADOR|12345678|45678912|51999000111/);
  });
});
