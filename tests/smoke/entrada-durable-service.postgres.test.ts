import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createOperacionPostgresFixture } from "@/tests/support/operacion-verificacion-postgres";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("entrada-durable-service con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("entrada-durable-service-pg");

  it("procesa la entrada original desde su custodia y marca el resultado durable", async () => {
    const { valor } = await fixture.saveEntradaFixture();
    const procesar = vi.fn(async () => undefined);
    expect(await fixture.createEntradaService(procesar).processNextEntradaDurable()).toBe(true);
    expect(procesar).toHaveBeenCalledExactlyOnceWith(valor);
  });

  it("acepta el borde multibyte y rechaza más de 32KiB en el almacenamiento", async () => {
    const clave = randomUUID();
    fixture.deduplicationKeys.push(fixture.hashEmisor(clave));
    const procesar = vi.fn(async () => undefined);
    const cola = fixture.createEntradaService(procesar);
    await cola.saveEntradaDurable(
      { messages: [{ id: clave, from_user_id: "chat-prueba", timestamp: "1", type: "text", text: { body: "🙂".repeat(4_096) } }] },
      clave,
    );
    expect(await cola.processNextEntradaDurable()).toBe(true);
    expect(procesar).toHaveBeenCalledOnce();
    const excesivo = `v1.${"A".repeat(16)}.${"A".repeat(43_692)}.${"A".repeat(22)}`;
    await expect(fixture.client
      .$executeRaw`INSERT INTO chatbot.entrada_durable_whatsapp (id, clave_deduplicacion, clave_orden, contenido_cifrado)
      VALUES (${randomUUID()}::uuid, ${generateVerificacionTokenFixture().hash}, ${fixture.hashEmisor("borde")}, ${excesivo})`).rejects.toMatchObject(
      {
        code: "P2010",
        meta: { code: "23514" },
      },
    );
  });
});
