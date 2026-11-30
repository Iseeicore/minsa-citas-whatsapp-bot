import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import {
  createDisposablePostgresClient,
  createSolicitudesPostgresFixture,
  VERIFICACION_POSTGRES_TEST_URL,
} from "@/tests/support/smoke-postgres";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("solicitudes de verificación: restricciones", () => {
  let prueba: ReturnType<typeof createSolicitudesPostgresFixture>;
  beforeAll(() => {
    prueba = createSolicitudesPostgresFixture(createDisposablePostgresClient(), "solicitud-restricciones");
  });
  afterAll(async () => {
    try {
      await prueba?.clear();
    } finally {
      await prueba?.client.$disconnect();
    }
  });

  const camposCustodiaVacios = Prisma.sql`twofa_id = NULL, tipo_documento = NULL, documento_cifrado = NULL, bearer_cifrado = NULL, credencial_vence_en = NULL, hash_nonce_vinculo = NULL, nonce_vinculo_cifrado = NULL, vence_vinculo_en = NULL`;
  async function comprobarRestriccion(solicitud: SolicitudVerificacion, cambio: Prisma.Sql) {
    const antes = await prueba.solicitudesStore.findSolicitudById(solicitud.id);
    await expect(
      prueba.client.$executeRaw(Prisma.sql`UPDATE chatbot.solicitud_verificacion SET ${cambio} WHERE id = ${solicitud.id}::uuid`),
    ).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(antes);
  }

  it("publica el catálogo de verificación en español sin índices del borrador", async () => {
    const columnas = await prueba.client.$queryRaw<Array<{ nombre: string }>>`
      SELECT column_name AS nombre FROM information_schema.columns
      WHERE table_schema = 'chatbot' AND table_name = 'solicitud_verificacion'`;
    expect(columnas).toHaveLength(30);
    expect(columnas.map(({ nombre }) => nombre)).toEqual(
      expect.arrayContaining(["estado_reanudacion", "hash_token_inicio", "hash_nonce_vinculo", "vence_vinculo_en", "vence_en"]),
    );
    const indices = await prueba.client.$queryRaw<Array<{ nombre: string }>>`
      SELECT indexname AS nombre FROM pg_indexes WHERE schemaname = 'chatbot' AND tablename = 'solicitud_verificacion'`;
    expect(indices.map(({ nombre }) => nombre).sort()).toEqual([
      "ix_solicitud_verificacion_custodia",
      "ix_solicitud_verificacion_estado_vence",
      "ix_solicitud_verificacion_vence",
      "pk_solicitud_verificacion",
      "uq_solicitud_verificacion_activa",
      "uq_solicitud_verificacion_generacion",
      "uq_solicitud_verificacion_hash_nonce_vinculo",
      "uq_solicitud_verificacion_hash_sesion_web",
      "uq_solicitud_verificacion_hash_token_inicio",
    ]);
    const [{ cantidad }] = await prueba.client.$queryRaw<Array<{ cantidad: number }>>`
      SELECT count(*)::integer AS cantidad FROM pg_constraint
      WHERE conrelid = 'chatbot.solicitud_verificacion'::regclass AND contype = 'c'`;
    expect(cantidad).toBe(18);
  });

  it("el CHECK de completada rechaza una fecha de vínculo en un estado anterior", async () => {
    const verificada = await prueba.verifySolicitudForVinculo();
    await comprobarRestriccion(verificada, Prisma.sql`completada_en = clock_timestamp()`);
  });

  it("el CHECK de vínculo vigente rechaza completar después del vencimiento de la confirmación", async () => {
    const verificada = await prueba.verifySolicitudForVinculo();
    await comprobarRestriccion(
      verificada,
      Prisma.sql`estado = ${EstadoSolicitudVerificacion.COMPLETADA},
      completada_en = fecha_creacion + interval '2 seconds', vence_vinculo_en = fecha_creacion + interval '1 second'`,
    );
  });

  it("el CHECK de cierre rechaza conservar documento y desafío al cancelar", async () => {
    await comprobarRestriccion(
      await prueba.waitForCodigo(await prueba.createSolicitud()),
      Prisma.sql`estado = ${EstadoSolicitudVerificacion.CANCELADA}`,
    );
  });

  it("el CHECK de contexto exige una purga explícita antes de borrar la custodia completada", async () => {
    await comprobarRestriccion(await prueba.completeSolicitud(), camposCustodiaVacios);
  });

  it("el CHECK de purga rechaza marcarla sin borrar la custodia", async () => {
    await comprobarRestriccion(await prueba.completeSolicitud(), Prisma.sql`custodia_purgada_en = clock_timestamp()`);
  });

  it("el CHECK de purga rechaza una fecha anterior a la vinculación", async () => {
    await comprobarRestriccion(
      await prueba.completeSolicitud(),
      Prisma.sql`${camposCustodiaVacios}, custodia_purgada_en = completada_en - interval '1 millisecond'`,
    );
  });

  it("los CHECK de estados y propósitos coinciden literalmente con sus enumeraciones", async () => {
    const restricciones = await prueba.client.$queryRaw<Array<{ nombre: string; definicion: string }>>`
      SELECT conname AS nombre, pg_get_constraintdef(oid) AS definicion FROM pg_constraint
      WHERE conrelid = 'chatbot.solicitud_verificacion'::regclass
        AND conname IN ('ck_solicitud_verificacion_estado', 'ck_solicitud_verificacion_proposito')`;
    const valores = (nombre: string) =>
      Array.from(
        restricciones.find((restriccion) => restriccion.nombre === nombre)!.definicion.matchAll(/'([^']+)'/g),
        (coincidencia) => coincidencia[1],
      ).sort();
    expect(valores("ck_solicitud_verificacion_estado")).toEqual(Object.values(EstadoSolicitudVerificacion).sort());
    expect(valores("ck_solicitud_verificacion_proposito")).toEqual(Object.values(PropositoVerificacion).sort());
  });

  it("la unicidad del hash inicial rechaza otro intento con el mismo secreto", async () => {
    const solicitud = await prueba.createSolicitud();
    await expect(
      prueba.client.solicitudVerificacion.create({
        data: { ...prueba.createInput(), hashTokenInicio: solicitud.hashTokenInicio, generacion: 1 },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });

  it("la unicidad de la confirmación rechaza compartirla entre solicitudes", async () => {
    const primera = await prueba.verifySolicitudForVinculo();
    const segunda = await prueba.verifySolicitudForVinculo();
    await expect(
      prueba.client.solicitudVerificacion.update({ where: { id: segunda.id }, data: { hashNonceVinculo: primera.hashNonceVinculo } }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await prueba.solicitudesStore.findSolicitudById(segunda.id)).toEqual(segunda);
  });

  it("la unicidad de generación se aplica incluso a solicitudes ya cerradas", async () => {
    const solicitud = await prueba.createSolicitud();
    await expect(
      prueba.client.solicitudVerificacion.create({
        data: {
          ...prueba.createInput(solicitud.waId),
          generacion: solicitud.generacion,
          estado: EstadoSolicitudVerificacion.CANCELADA,
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });

  it("la clave primaria rechaza reutilizar el identificador de una solicitud", async () => {
    const solicitud = await prueba.createSolicitud();
    await expect(
      prueba.client.solicitudVerificacion.create({ data: { ...prueba.createInput(), id: solicitud.id, generacion: 1 } }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });
  it.each([
    ["proposito", Prisma.sql`proposito = ${"OTRO"}`],
    ["estado", Prisma.sql`estado = ${"ESTADO_DESCONOCIDO"}`],
    ["identificadores: emisor", Prisma.sql`wa_id = ${" "}`],
    ["identificadores: reanudación", Prisma.sql`estado_reanudacion = ${" "}`],
    ["version: generación", Prisma.sql`generacion = ${0}`],
    ["contadores: documento", Prisma.sql`intentos_documento = ${-1}`],
    ["contadores: código", Prisma.sql`intentos_codigo = ${-1}`],
    ["contadores: reenvíos", Prisma.sql`reenvios_codigo = ${-1}`],
    ["contadores: vínculo", Prisma.sql`intentos_vinculo = ${-1}`],
    ["hashes: inicio", Prisma.sql`hash_token_inicio = ${"token-en-claro"}`],
    ["hashes: vínculo", Prisma.sql`hash_nonce_vinculo = ${"nonce-en-claro"}`],
    ["documento: tipo", Prisma.sql`tipo_documento = ${"02"}`],
    ["documento: desafío", Prisma.sql`twofa_id = ${" "}`],
    ["documento_cifrado", Prisma.sql`documento_cifrado = ${"12345678"}`],
    ["bearer_cifrado", Prisma.sql`bearer_cifrado = ${"credencial-en-claro"}`],
    ["vigencia", Prisma.sql`vence_en = fecha_creacion`],
    ["desafio", Prisma.sql`estado = ${EstadoSolicitudVerificacion.ESPERANDO_CODIGO}`],
    ["contexto", Prisma.sql`estado = ${EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO}`],
    ["custodia_purgada: estado", Prisma.sql`custodia_purgada_en = clock_timestamp()`],
  ])("el CHECK de %s rechaza la escritura y conserva la fila", async (_nombre, cambio) =>
    comprobarRestriccion(await prueba.createSolicitud(), cambio),
  );
});
