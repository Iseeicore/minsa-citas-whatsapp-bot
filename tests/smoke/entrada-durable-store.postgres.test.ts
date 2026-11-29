import { ENTRADA_DURABLE_MAX_ATTEMPTS } from "@/lib/constants/limits/entrada-durable";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { createOperacionPostgresFixture, requireEntradaDurableLease } from "@/tests/support/operacion-verificacion-postgres";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("entrada-durable-store con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("entrada-durable-store-pg");

  it("deduplica el evento y nunca conserva el documento en claro", async () => {
    const { clave, valor, cola } = await fixture.saveEntradaFixture();
    await cola.saveEntradaDurable(valor, clave);
    const filas = await fixture.client.$queryRaw<Array<{ contenido: string }>>`SELECT contenido_cifrado AS contenido
      FROM chatbot.entrada_durable_whatsapp WHERE clave_deduplicacion = ${fixture.deduplicationKeys[0]}`;
    expect(filas).toHaveLength(1);
    expect(JSON.stringify(filas)).not.toContain("12345678");
  });

  it("dos trabajadores compiten por un solo permiso y el completado destruye el contenido", async () => {
    await fixture.saveEntradaFixture();
    const reclamos = await Promise.all([
      fixture.entradaStore.claimNextEntradaDurable(randomUUID()),
      fixture.entradaStore.claimNextEntradaDurable(randomUUID()),
    ]);
    const ganadores = reclamos.filter((entrada) => entrada !== undefined);
    expect(ganadores).toHaveLength(1);
    expect(await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(ganadores[0]))).toBe(true);
    const [fila] = await fixture.client.$queryRaw<Array<{ contenido: string | null; estado: string }>>`
      SELECT contenido_cifrado AS contenido, estado FROM chatbot.entrada_durable_whatsapp WHERE id = ${requireEntradaDurableLease(ganadores[0]).id}::uuid`;
    expect(fila).toEqual({ contenido: null, estado: "COMPLETADA" });
  });

  it("recupera el permiso vencido y bloquea cualquier confirmación del trabajador anterior", async () => {
    await fixture.saveEntradaFixture();
    const anterior = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    await fixture.client
      .$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET reclamo_vence_en = clock_timestamp() - interval '1 millisecond'
      WHERE id = ${requireEntradaDurableLease(anterior).id}::uuid`;
    expect(await fixture.entradaStore.claimNextEntradaDurable(randomUUID())).toBeUndefined();
    await fixture.client
      .$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET disponible_en = clock_timestamp() - interval '1 millisecond'
      WHERE id = ${requireEntradaDurableLease(anterior).id}::uuid`;
    const actual = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    expect(requireEntradaDurableLease(actual).versionReclamo).toBe(requireEntradaDurableLease(anterior).versionReclamo + 1);
    await expect(fixture.entradaStore.assertEntradaLeaseActive(requireEntradaDurableLease(anterior))).rejects.toMatchObject({
      code: EntradaDurableErrorCode.LEASE_EXPIRED,
    });
    expect(await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(anterior))).toBe(false);
    expect(await fixture.entradaStore.renewEntradaLease(requireEntradaDurableLease(anterior))).toBe(false);
    expect(await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(actual))).toBe(true);
  });

  it("renueva y reprograma un fallo sin permitir un reclamo prematuro", async () => {
    await fixture.saveEntradaFixture();
    const anterior = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    expect(await fixture.entradaStore.renewEntradaLease(requireEntradaDurableLease(anterior))).toBe(true);
    expect(await fixture.entradaStore.retryEntradaDurable(requireEntradaDurableLease(anterior))).toBe(true);
    expect(await fixture.entradaStore.claimNextEntradaDurable(randomUUID())).toBeUndefined();
    await fixture.client
      .$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET disponible_en = clock_timestamp() - interval '1 millisecond'
      WHERE id = ${requireEntradaDurableLease(anterior).id}::uuid`;
    const recuperada = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    expect(requireEntradaDurableLease(recuperada).versionReclamo).toBe(requireEntradaDurableLease(anterior).versionReclamo + 1);
    expect(await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(recuperada))).toBe(true);
  });

  it("aplica espera al permiso vencido y cierra una sola vez después del máximo de intentos", async () => {
    await fixture.saveEntradaFixture();
    const inicial = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    await fixture.client.$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET intentos = ${ENTRADA_DURABLE_MAX_ATTEMPTS},
      reclamo_vence_en = clock_timestamp() - interval '1 millisecond' WHERE id = ${requireEntradaDurableLease(inicial).id}::uuid`;
    expect(await fixture.entradaStore.claimNextEntradaDurable(randomUUID())).toBeUndefined();
    await fixture.client
      .$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET disponible_en = clock_timestamp() - interval '1 millisecond'
      WHERE id = ${requireEntradaDurableLease(inicial).id}::uuid`;
    const agotada = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    expect(agotada).toMatchObject({ agotada: true, intentos: ENTRADA_DURABLE_MAX_ATTEMPTS });
    const cierres = await Promise.all([
      fixture.entradaStore.failEntradaDurable(requireEntradaDurableLease(agotada)),
      fixture.entradaStore.failEntradaDurable(requireEntradaDurableLease(agotada)),
    ]);
    expect(cierres.sort()).toEqual([false, true]);
    expect(await fixture.client.entradaDurableWhatsapp.findUnique({ where: { id: requireEntradaDurableLease(agotada).id } })).toMatchObject(
      {
        estado: "FALLIDA",
        contenidoCifrado: null,
        fallidaEn: expect.any(Date),
        tokenReclamo: null,
      },
    );
    expect(await fixture.entradaStore.hasPendingEntradas()).toBe(false);
  });

  it("ordena el mismo chat por recepción aun con la misma fecha y UUID invertidos sin bloquear otro chat", async () => {
    const primero = `ffffffff-${randomUUID().slice(9)}`;
    const segundo = `00000000-${randomUUID().slice(9)}`;
    const ajeno = randomUUID();
    const proteger = (id: string) =>
      fixture.custodia.encryptDatoProtegido(JSON.stringify({ messages: [] }), {
        solicitudId: id,
        tipo: VerificacionProtectedDatoKind.WHATSAPP_ENTRADA,
      });
    const hashes = ["primero", "segundo", "ajeno"].map((etiqueta) => fixture.hashEmisor(`${fixture.solicitudes.prefix}-${etiqueta}`));
    const orden = fixture.hashEmisor(`${fixture.solicitudes.prefix}-chat-a`);
    const otroOrden = fixture.hashEmisor(`${fixture.solicitudes.prefix}-chat-b`);
    fixture.deduplicationKeys.push(...hashes);
    await fixture.client.$executeRaw`INSERT INTO chatbot.entrada_durable_whatsapp (id, clave_deduplicacion, clave_orden, contenido_cifrado)
      VALUES (${primero}::uuid, ${hashes[0]}, ${orden}, ${proteger(primero)}),
        (${segundo}::uuid, ${hashes[1]}, ${orden}, ${proteger(segundo)}),
        (${ajeno}::uuid, ${hashes[2]}, ${otroOrden}, ${proteger(ajeno)})`;
    const fechas = await fixture.client.$queryRaw<Array<{ cantidad: number }>>`SELECT count(DISTINCT fecha_creacion)::int AS cantidad
      FROM chatbot.entrada_durable_whatsapp WHERE clave_deduplicacion IN (${Prisma.join(hashes)})`;
    expect(fechas[0].cantidad).toBe(1);
    const tomados = await Promise.all([
      fixture.entradaStore.claimNextEntradaDurable(randomUUID()),
      fixture.entradaStore.claimNextEntradaDurable(randomUUID()),
    ]);
    expect(tomados.map((entrada) => requireEntradaDurableLease(entrada).id).sort()).toEqual([primero, ajeno].sort());
    for (const entrada of tomados)
      expect(await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(entrada))).toBe(true);
    const posterior = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    expect(requireEntradaDurableLease(posterior).id).toBe(segundo);
    expect(await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(posterior))).toBe(true);
  });
});
