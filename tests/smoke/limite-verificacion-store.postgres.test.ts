import { MINUTE_MS } from "@/lib/constants/limits/time-units";
import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";
import { createOperacionPostgresFixture } from "@/tests/support/operacion-verificacion-postgres";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("limite-verificacion-store con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("limite-verificacion-store-pg");

  it("permite exactamente tres reservas simultáneas compartidas", async () => {
    const limitador = createPrismaLimiteVerificacionStore({
      client: fixture.client,
      hashEmisor: fixture.hashEmisor,
      executor: createPersistenciaExecutorFixture(),
    });
    const entrada = { ambito: AmbitoLimiteVerificacion.CANJE, clave: randomUUID(), limite: 3, ventanaMs: MINUTE_MS };
    const resultados = await Promise.all(Array.from({ length: 12 }, () => limitador.reserveVerificacionAttempt(entrada)));
    expect(resultados.filter(({ permitido }) => permitido)).toHaveLength(3);
    expect(resultados.filter(({ permitido }) => !permitido)).toHaveLength(9);
    await fixture.client.$executeRaw`UPDATE chatbot.limite_verificacion SET vence_en = clock_timestamp() - interval '1 millisecond'
      WHERE ambito = ${entrada.ambito} AND clave_hash = ${fixture.hashEmisor(entrada.clave)}`;
    expect((await limitador.reserveVerificacionAttempt(entrada)).permitido).toBe(true);
    await fixture.client
      .$executeRaw`DELETE FROM chatbot.limite_verificacion WHERE ambito = ${entrada.ambito} AND clave_hash = ${fixture.hashEmisor(entrada.clave)}`;
  });

  it("aísla canje, lectura de sesión y autenticación del worker incluso para la misma clave", async () => {
    const store = createPrismaLimiteVerificacionStore({
      client: fixture.client,
      hashEmisor: fixture.hashEmisor,
      executor: createPersistenciaExecutorFixture(),
    });
    const clave = randomUUID();
    const request = { clave, limite: 1, ventanaMs: MINUTE_MS };
    try {
      expect((await store.reserveVerificacionAttempt({ ...request, ambito: AmbitoLimiteVerificacion.CANJE })).permitido).toBe(true);
      expect((await store.reserveVerificacionAttempt({ ...request, ambito: AmbitoLimiteVerificacion.CANJE })).permitido).toBe(false);
      expect((await store.reserveVerificacionAttempt({ ...request, ambito: AmbitoLimiteVerificacion.CONSULTA_SESION })).permitido).toBe(
        true,
      );
      expect(
        (await store.reserveVerificacionAttempt({ ...request, ambito: AmbitoLimiteVerificacion.AUTENTICACION_WORKER })).permitido,
      ).toBe(true);
      expect(await fixture.client.limiteVerificacion.count({ where: { claveHash: fixture.hashEmisor(clave) } })).toBe(3);
    } finally {
      await fixture.client.limiteVerificacion.deleteMany({ where: { claveHash: fixture.hashEmisor(clave) } });
    }
  });
});
