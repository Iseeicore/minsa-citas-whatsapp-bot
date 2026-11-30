import { SOLICITUD_EMPTY_CUSTODY } from "@/lib/constants/verificacion/solicitud";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPrismaVinculoVerificacionStore } from "@/lib/verificacion/vinculo-verificacion-store";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import {
  createDisposablePostgresClient,
  createPostgresClockFixture,
  createSolicitudesPostgresFixture,
  getVinculoConfirmationInput,
  requireAppliedSolicitud,
  VERIFICACION_POSTGRES_TEST_URL,
} from "@/tests/support/smoke-postgres";
import { Prisma } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("solicitudes de verificación: tiempo", () => {
  let prueba: ReturnType<typeof createSolicitudesPostgresFixture>;
  beforeAll(() => {
    prueba = createSolicitudesPostgresFixture(createDisposablePostgresClient(), "solicitud-tiempo");
  });
  afterAll(async () => {
    try {
      await prueba?.clear();
    } finally {
      await prueba?.client.$disconnect();
    }
  });

  it("marca vencido el intento caducado al crear su nueva generación", async () => {
    const anterior = await prueba.createSolicitud();
    await prueba.client
      .$executeRaw`UPDATE chatbot.solicitud_verificacion SET vence_en = fecha_creacion + interval '1 millisecond' WHERE id = ${anterior.id}::uuid`;
    const actual = await prueba.createSolicitud(anterior.waId);
    expect(actual.generacion).toBe(2);
    expect(await prueba.solicitudesStore.findSolicitudById(anterior.id)).toMatchObject({
      estado: EstadoSolicitudVerificacion.VENCIDA,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
  });

  it("revierte el reemplazo si el nuevo enlace vence mientras espera el bloqueo", async () => {
    const anterior = await prueba.createSolicitud();
    const reloj = await createPostgresClockFixture(prueba.client, "2099-01-01T00:00:00Z");
    const repositorioReloj = createPrismaSolicitudVerificacionStore({
      client: reloj.client,
      hashEmisor: prueba.hashEmisor,
      executor: createPersistenciaExecutorFixture(),
    });
    let confirmarBloqueo!: () => void;
    let liberarBloqueo!: () => void;
    const bloqueoTomado = new Promise<void>((resolver) => {
      confirmarBloqueo = resolver;
    });
    const liberacion = new Promise<void>((resolver) => {
      liberarBloqueo = resolver;
    });
    const bloqueante = prueba.client.$transaction(async (transaccion) => {
      await transaccion.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${anterior.waId}), hashtext(${anterior.proposito}))`;
      confirmarBloqueo();
      await liberacion;
    });
    await bloqueoTomado;
    const datos = prueba.createInput(anterior.waId);
    const creacion = repositorioReloj.createSolicitudVerificacion(datos).then(
      (solicitud) => ({ solicitud }),
      (error: unknown) => ({ error }),
    );
    try {
      await expect
        .poll(async () => {
          const [{ esperando }] = await prueba.client.$queryRaw<Array<{ esperando: boolean }>>`
          SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
            AND classid = hashtext(${anterior.waId})::oid AND objid = hashtext(${anterior.proposito})::oid
            AND objsubid = 2 AND database = (SELECT oid FROM pg_database WHERE datname = current_database())) AS esperando`;
          return esperando;
        })
        .toBe(true);
      await reloj.setInstant(datos.venceEn.toISOString());
    } finally {
      liberarBloqueo();
      await bloqueante;
      await creacion;
      await reloj.close();
    }
    const resultado = await creacion;
    expect("error" in resultado).toBe(true);
    if ("error" in resultado) expect(resultado.error).toMatchObject({ code: SolicitudVerificacionErrorCode.EXPIRED });
    expect(await prueba.solicitudesStore.findSolicitudById(anterior.id)).toEqual(anterior);
    expect(await prueba.solicitudesStore.findSolicitudById(datos.id)).toBeUndefined();
    expect(await prueba.client.solicitudVerificacion.count({ where: { waId: anterior.waId } })).toBe(1);
  });

  it("rechaza un vencimiento prematuro sin modificar la solicitud", async () => {
    const solicitud = await prueba.createSolicitud();
    expect(await prueba.solicitudesStore.applySolicitudTransition({ ...solicitud, evento: SolicitudVerificacionEvent.EXPIRE })).toEqual({
      tipo: VerificacionSolicitudOutcome.NOT_ALLOWED,
    });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });

  it("clasifica la caducidad por reloj de la base y permite cerrarla como vencida", async () => {
    const original = await prueba.createSolicitud();
    await prueba.client
      .$executeRaw`UPDATE chatbot.solicitud_verificacion SET vence_en = fecha_creacion + interval '1 millisecond' WHERE id = ${original.id}::uuid`;
    const solicitud = (await prueba.solicitudesStore.findSolicitudById(original.id))!;
    expect(await prueba.solicitudesStore.applySolicitudTransition({ ...solicitud, evento: SolicitudVerificacionEvent.CANCEL })).toEqual({
      tipo: VerificacionSolicitudOutcome.EXPIRED,
    });
    expect(
      requireAppliedSolicitud(
        await prueba.solicitudesStore.applySolicitudTransition({ ...solicitud, evento: SolicitudVerificacionEvent.EXPIRE }),
      ),
    ).toMatchObject({
      estado: EstadoSolicitudVerificacion.VENCIDA,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
  });

  it.each([
    ["confirmación", Prisma.sql`vence_vinculo_en = fecha_creacion + interval '1 millisecond'`],
    [
      "credencial",
      Prisma.sql`vence_vinculo_en = fecha_creacion + interval '1 millisecond', credencial_vence_en = fecha_creacion + interval '1 millisecond'`,
    ],
  ])("clasifica la %s caducada al completar sin consumir el intento", async (_nombre, cambio) => {
    const solicitud = await prueba.verifySolicitudForVinculo();
    await prueba.client.$executeRaw(Prisma.sql`UPDATE chatbot.solicitud_verificacion SET ${cambio} WHERE id = ${solicitud.id}::uuid`);
    const vigente = await prueba.solicitudesStore.findSolicitudById(solicitud.id);
    expect(await prueba.vinculoStore.confirmVinculo(getVinculoConfirmationInput(vigente!))).toEqual({
      tipo: VerificacionSolicitudOutcome.EXPIRED,
    });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(vigente);
  });

  it("rechaza completar cuando el reloj redondeado alcanza el vencimiento del vínculo", async () => {
    const solicitud = await prueba.verifySolicitudForVinculo();
    const vencimiento = new Date("2099-01-01T00:03:00Z");
    const instante = new Date(vencimiento.getTime() - 1).toISOString().replace(".999Z", ".9996Z");
    await prueba.client.$executeRaw`UPDATE chatbot.solicitud_verificacion SET vence_vinculo_en = ${vencimiento},
      credencial_vence_en = ${vencimiento} WHERE id = ${solicitud.id}::uuid`;
    const vigente = await prueba.solicitudesStore.findSolicitudById(solicitud.id);
    const reloj = await createPostgresClockFixture(prueba.client, instante);
    try {
      const [{ anterior, mismoVencimiento }] = await reloj.client.$queryRaw<Array<{ anterior: boolean; mismoVencimiento: boolean }>>`
        SELECT clock_timestamp() < ${vencimiento}::timestamptz AS anterior,
          clock_timestamp()::timestamptz(3) = ${vencimiento}::timestamptz AS "mismoVencimiento"`;
      expect({ anterior, mismoVencimiento }).toEqual({ anterior: true, mismoVencimiento: true });
      const repositorioReloj = createPrismaVinculoVerificacionStore({
        client: reloj.client,
        hashEmisor: prueba.hashEmisor,
        executor: createPersistenciaExecutorFixture(),
      });
      expect(await repositorioReloj.confirmVinculo(getVinculoConfirmationInput(vigente!))).toEqual({
        tipo: VerificacionSolicitudOutcome.EXPIRED,
      });
      expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(vigente);
    } finally {
      await reloj.close();
    }
  });
});
