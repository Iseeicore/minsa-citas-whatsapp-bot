import { VERIFICACION_START_PARAMETER } from "@/lib/constants/verificacion/enlace";
import { SOLICITUD_EMPTY_CUSTODY } from "@/lib/constants/verificacion/solicitud";
import { SessionState } from "@/lib/enums/session-state";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionEmissionOutcome as Emision } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { SolicitudVerificacionStore } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type {
  SolicitudVerificacionReference,
  VerificacionEmissionResult,
  VerificacionWebService,
} from "@/lib/types/verificacion/verificacion-web-service.types";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";
import { createVerificacionWebService } from "@/lib/verificacion/verificacion-web-service";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import {
  createDisposablePostgresClient,
  createSolicitudesPostgresFixture,
  requireAppliedSolicitud,
  VERIFICACION_POSTGRES_TEST_URL as url,
} from "@/tests/support/smoke-postgres";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const custodia = createVerificacionCryptoFixture(Buffer.alloc(32, 23));

function emitida(resultado: VerificacionEmissionResult) {
  expect(resultado.tipo).toBe(Emision.ISSUED);
  if (resultado.tipo !== Emision.ISSUED) return expect.fail("La preparación exige una emisión disponible.");
  return resultado;
}

describe.skipIf(!url)("servicio de verificación web en PostgreSQL desechable", () => {
  let cliente: PrismaClient;
  let escenario: ReturnType<typeof createSolicitudesPostgresFixture>;
  let repositorio: SolicitudVerificacionStore;
  let servicio: VerificacionWebService;

  beforeAll(() => {
    cliente = createDisposablePostgresClient();
    escenario = createSolicitudesPostgresFixture(cliente, "servicio", Buffer.alloc(32, 23));
    repositorio = escenario.solicitudesStore;
    servicio = createVerificacionWebService({
      solicitudStore: repositorio,
      limitStore: createPrismaLimiteVerificacionStore({
        client: cliente,
        hashEmisor: escenario.hashEmisor,
        executor: createPersistenciaExecutorFixture(),
      }),
      getConfig: () => ({ urlPublica: "https://responde.example.test" }),
      now: () => new Date("2099-01-01T00:00:00Z"),
      createId: randomUUID,
      createToken: generateVerificacionTokenFixture,
    });
  });

  afterAll(async () => {
    try {
      await escenario?.clear();
    } finally {
      await cliente?.$disconnect();
    }
  });

  const datosEmision = () => ({
    waId: `${escenario.prefix}${randomUUID()}`,
    proposito: PropositoVerificacion.CITA,
    estadoReanudacion: SessionState.CITA_UBIGEO_PENDING,
  });

  async function iniciar() {
    const entrada = datosEmision();
    const resultado = emitida(await servicio.issueVerificacionLink(entrada));
    return { ...resultado, waId: entrada.waId };
  }

  async function verifyViaWeb(referencia: SolicitudVerificacionReference) {
    const pendiente = await repositorio.findSolicitudById(referencia.solicitudId);
    expect(pendiente).toBeDefined();
    const esperando = requireAppliedSolicitud(
      await repositorio.applySolicitudTransition({
        ...pendiente!,
        evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
        cambios: {
          twofaId: "desafio-web-ficticio",
          tipoDocumento: TipoDocumento.DNI,
          documentoCifrado: custodia.encryptDatoProtegido("12345678", {
            solicitudId: referencia.solicitudId,
            tipo: VerificacionProtectedDatoKind.DOCUMENTO,
          }),
        },
      }),
    );
    const nonce = generateVerificacionTokenFixture();
    return requireAppliedSolicitud(
      await repositorio.applySolicitudTransition({
        ...esperando,
        evento: SolicitudVerificacionEvent.CODIGO_VERIFIED,
        cambios: {
          bearerCifrado: custodia.encryptDatoProtegido("credencial-ficticia", {
            solicitudId: referencia.solicitudId,
            tipo: VerificacionProtectedDatoKind.BEARER,
          }),
          credencialVenceEn: new Date("2099-01-01T00:05:00Z"),
          hashNonceVinculo: nonce.hash,
          nonceVinculoCifrado: custodia.encryptDatoProtegido(nonce.token, {
            solicitudId: referencia.solicitudId,
            tipo: VerificacionProtectedDatoKind.VINCULO_NONCE,
          }),
          venceVinculoEn: new Date("2099-01-01T00:04:00Z"),
        },
      }),
    );
  }

  it("reenvía en la misma operación con nueva generación y conserva solo huellas", async () => {
    const primera = await iniciar();
    const segunda = emitida(
      await servicio.issueVerificacionLink({
        waId: primera.waId,
        proposito: primera.proposito,
        operacionId: primera.operacionId,
        estadoReanudacion: SessionState.CITA_UBIGEO_PENDING,
      }),
    );
    const filaPrimera = await repositorio.findSolicitudById(primera.solicitudId);
    const filaSegunda = await repositorio.findSolicitudById(segunda.solicitudId);
    const tokenPrimero = new URL(primera.url).searchParams.get(VERIFICACION_START_PARAMETER)!;
    const tokenSegundo = new URL(segunda.url).searchParams.get(VERIFICACION_START_PARAMETER)!;

    expect(segunda).toMatchObject({ operacionId: primera.operacionId, generacion: primera.generacion + 1 });
    expect(segunda.solicitudId).not.toBe(primera.solicitudId);
    expect(tokenSegundo).not.toBe(tokenPrimero);
    expect(filaPrimera).toMatchObject({
      estado: EstadoSolicitudVerificacion.REEMPLAZADA,
      hashTokenInicio: custodia.hashVerificacionToken(tokenPrimero),
      ...SOLICITUD_EMPTY_CUSTODY,
    });
    expect(filaSegunda).toMatchObject({
      estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
      hashTokenInicio: custodia.hashVerificacionToken(tokenSegundo),
    });
    expect(JSON.stringify([filaPrimera, filaSegunda])).not.toContain(tokenPrimero);
    expect(JSON.stringify([filaPrimera, filaSegunda])).not.toContain(tokenSegundo);
  });

  it("cancela y limpia la custodia después de avanzar la versión desde la web", async () => {
    const referencia = await iniciar();
    const verificada = await verifyViaWeb(referencia);
    expect(verificada.versionFila).toBe(3);

    expect(await servicio.cancelVerificacionRequest(referencia)).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(await repositorio.findSolicitudById(referencia.solicitudId)).toMatchObject({
      estado: EstadoSolicitudVerificacion.CANCELADA,
      versionFila: verificada.versionFila + 1,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
  });

  it("rechaza otro emisor u operación sin consumir ni modificar la solicitud", async () => {
    const referencia = await iniciar();
    const verificada = await verifyViaWeb(referencia);

    expect(await servicio.cancelVerificacionRequest({ ...referencia, waId: "otro-chat" })).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(await servicio.cancelVerificacionRequest({ ...referencia, operacionId: randomUUID() })).toBe(
      VerificacionSolicitudOutcome.CONFLICT,
    );
    expect(await repositorio.findSolicitudById(referencia.solicitudId)).toEqual(verificada);
  });

  it("cierra como vencida una solicitud caducada y elimina toda la custodia", async () => {
    const referencia = await iniciar();
    await verifyViaWeb(referencia);
    await cliente.$executeRaw`UPDATE chatbot.solicitud_verificacion SET vence_en = fecha_creacion + interval '1 millisecond',
      vence_vinculo_en = fecha_creacion + interval '1 millisecond', credencial_vence_en = fecha_creacion + interval '1 millisecond'
      WHERE id = ${referencia.solicitudId}::uuid`;

    expect(await servicio.cancelVerificacionRequest(referencia)).toBe(VerificacionSolicitudOutcome.APPLIED);
    expect(await repositorio.findSolicitudById(referencia.solicitudId)).toMatchObject({
      estado: EstadoSolicitudVerificacion.VENCIDA,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
  });

  it("serializa emisiones concurrentes dejando un solo enlace activo", async () => {
    const entrada = { ...datosEmision(), operacionId: randomUUID() };
    const resultados = (await Promise.all([servicio.issueVerificacionLink(entrada), servicio.issueVerificacionLink(entrada)])).map(emitida);
    const filas = await cliente.solicitudVerificacion.findMany({ where: { waId: entrada.waId }, orderBy: { generacion: "asc" } });

    expect(resultados.map(({ generacion }) => generacion).sort()).toEqual([1, 2]);
    expect(filas.map(({ estado }) => estado)).toEqual([
      EstadoSolicitudVerificacion.REEMPLAZADA,
      EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
    ]);
    expect(filas.map(({ operacionId }) => operacionId)).toEqual([entrada.operacionId, entrada.operacionId]);
    expect(filas[0].hashTokenInicio).not.toBe(filas[1].hashTokenInicio);
  });

  it("dos cancelaciones concurrentes cierran una sola vez sin reponer la custodia", async () => {
    const referencia = await iniciar();
    const verificada = await verifyViaWeb(referencia);
    const resultados = await Promise.all([servicio.cancelVerificacionRequest(referencia), servicio.cancelVerificacionRequest(referencia)]);

    expect(resultados).toContain(VerificacionSolicitudOutcome.APPLIED);
    expect(
      resultados.every(
        (resultado) => resultado === VerificacionSolicitudOutcome.APPLIED || resultado === VerificacionSolicitudOutcome.CONFLICT,
      ),
    ).toBe(true);
    expect(await repositorio.findSolicitudById(referencia.solicitudId)).toMatchObject({
      estado: EstadoSolicitudVerificacion.CANCELADA,
      versionFila: verificada.versionFila + 1,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
  });
});
