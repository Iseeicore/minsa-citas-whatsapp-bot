import { SOLICITUD_EMPTY_CUSTODY } from "@/lib/constants/verificacion/solicitud";
import { declararActorEn } from "@/lib/db/actor";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import {
  createDisposablePostgresClient,
  createSolicitudesPostgresFixture,
  requireAppliedSolicitud,
  VERIFICACION_POSTGRES_TEST_URL,
} from "@/tests/support/smoke-postgres";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("solicitudes de verificación: principal", () => {
  let prueba: ReturnType<typeof createSolicitudesPostgresFixture>;
  beforeAll(() => {
    prueba = createSolicitudesPostgresFixture(createDisposablePostgresClient(), "solicitud-principal");
  });
  afterAll(async () => {
    try {
      await prueba?.clear();
    } finally {
      await prueba?.client.$disconnect();
    }
  });

  it("crea un intento sin custodia y devuelve los contadores y auditoría iniciales", async () => {
    const solicitud = await prueba.createSolicitud();
    expect(solicitud).toMatchObject({
      estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
      versionFila: 1,
      generacion: 1,
      ...SOLICITUD_EMPTY_CUSTODY,
      custodiaPurgadaEn: null,
      intentosVinculo: 0,
      usuarioCreacion: "sistema:bot",
      usuarioModificacion: "sistema:bot",
    });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });

  it("conserva el estado al registrar un error de documento", async () => {
    const solicitud = await prueba.createSolicitud();
    const rechazada = requireAppliedSolicitud(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...solicitud,
        evento: SolicitudVerificacionEvent.DOCUMENTO_REJECTED,
        cambios: { intentosDocumento: 1 },
      }),
    );
    expect(rechazada).toMatchObject({
      estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
      intentosDocumento: 1,
      versionFila: 2,
      venceEn: solicitud.venceEn,
    });
  });

  it("un reenvío conserva los errores acumulados y la vigencia", async () => {
    const esperando = await prueba.waitForCodigo(await prueba.createSolicitud());
    const rechazada = requireAppliedSolicitud(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...esperando,
        evento: SolicitudVerificacionEvent.CODIGO_REJECTED,
        cambios: { intentosCodigo: 1 },
      }),
    );
    const reenviada = requireAppliedSolicitud(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...rechazada,
        evento: SolicitudVerificacionEvent.CODIGO_RESENT,
        cambios: { twofaId: "otro-desafio", reenviosCodigo: 1 },
      }),
    );
    expect(reenviada).toMatchObject({
      estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
      intentosCodigo: 1,
      reenviosCodigo: 1,
      venceEn: esperando.venceEn,
    });
    expect(await prueba.solicitudesStore.findSolicitudById(esperando.id)).toEqual(reenviada);
  });

  it("acepta un solo ganador cuando dos transacciones compiten por la misma versión", async () => {
    const solicitud = await prueba.createSolicitud();
    const comando = { ...solicitud, evento: SolicitudVerificacionEvent.DOCUMENTO_REJECTED, cambios: { intentosDocumento: 1 } };
    const resultados = await Promise.all([
      prueba.solicitudesStore.applySolicitudTransition(comando),
      prueba.solicitudesStore.applySolicitudTransition(comando),
    ]);
    expect(resultados.map((resultado) => resultado.tipo).sort()).toEqual(
      [VerificacionSolicitudOutcome.APPLIED, VerificacionSolicitudOutcome.CONFLICT].sort(),
    );
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toMatchObject({ versionFila: 2, intentosDocumento: 1 });
  });

  it("serializa generaciones concurrentes y conserva un solo intento activo", async () => {
    const waId = `${prueba.prefix}${randomUUID()}`;
    const resultados = await Promise.all([prueba.createSolicitud(waId), prueba.createSolicitud(waId)]);
    expect(resultados.map((solicitud) => solicitud.generacion).sort()).toEqual([1, 2]);
    const anterior = resultados.find((solicitud) => solicitud.generacion === 1);
    expect(await prueba.solicitudesStore.findSolicitudById(anterior!.id)).toMatchObject({
      estado: EstadoSolicitudVerificacion.REEMPLAZADA,
      versionFila: 2,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
    expect(
      await prueba.client.solicitudVerificacion.count({ where: { waId, estado: EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO } }),
    ).toBe(1);
  });

  it.each([
    ["otro emisor", { waId: "otro-chat" }, VerificacionSolicitudOutcome.NOT_FOUND],
    ["otro propósito", { proposito: PropositoVerificacion.REFERENCIAS }, VerificacionSolicitudOutcome.NOT_FOUND],
    ["otra operación", { operacionId: randomUUID() }, VerificacionSolicitudOutcome.CONFLICT],
    ["otra generación", { generacion: 9 }, VerificacionSolicitudOutcome.CONFLICT],
    ["otra versión", { versionFila: 9 }, VerificacionSolicitudOutcome.CONFLICT],
    ["otro estado", { estado: EstadoSolicitudVerificacion.ESPERANDO_CODIGO }, VerificacionSolicitudOutcome.CONFLICT],
  ])("clasifica %s sin exponer ni cambiar la solicitud", async (_nombre, distinto, tipo) => {
    const solicitud = await prueba.createSolicitud();
    expect(
      await prueba.solicitudesStore.applySolicitudTransition({ ...solicitud, ...distinto, evento: SolicitudVerificacionEvent.CANCEL }),
    ).toEqual({
      tipo,
    });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });

  it("distingue un identificador ausente sin devolver datos protegidos", async () => {
    const solicitud = await prueba.createSolicitud();
    expect(
      await prueba.solicitudesStore.applySolicitudTransition({ ...solicitud, id: randomUUID(), evento: SolicitudVerificacionEvent.CANCEL }),
    ).toEqual({
      tipo: VerificacionSolicitudOutcome.NOT_FOUND,
    });
  });

  it("impide reiniciar contadores mediante un reenvío", async () => {
    const esperando = await prueba.waitForCodigo(await prueba.createSolicitud());
    const conError = requireAppliedSolicitud(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...esperando,
        evento: SolicitudVerificacionEvent.CODIGO_REJECTED,
        cambios: { intentosCodigo: 2 },
      }),
    );
    expect(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...conError,
        evento: SolicitudVerificacionEvent.CODIGO_RESENT,
        cambios: { intentosCodigo: 0 },
      }),
    ).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
    expect(await prueba.solicitudesStore.findSolicitudById(conError.id)).toEqual(conError);
  });

  it("conserva la monotonía del contador de vinculación", async () => {
    const esperando = await prueba.waitForCodigo(await prueba.createSolicitud());
    const actualizada = requireAppliedSolicitud(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...esperando,
        evento: SolicitudVerificacionEvent.CODIGO_RESENT,
        cambios: { intentosVinculo: 2 },
      }),
    );
    expect(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...actualizada,
        evento: SolicitudVerificacionEvent.CODIGO_RESENT,
        cambios: { intentosVinculo: 1 },
      }),
    ).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
    expect(await prueba.solicitudesStore.findSolicitudById(esperando.id)).toMatchObject({
      intentosVinculo: 2,
      versionFila: actualizada.versionFila,
    });
  });

  it.each([{ documentoCifrado: "12345678" }, { bearerCifrado: "credencial-en-claro" }])(
    "rechaza texto plano antes de persistir: %j",
    async (cambios) => {
      const solicitud = await prueba.createSolicitud();
      await expect(
        prueba.solicitudesStore.applySolicitudTransition({ ...solicitud, evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED, cambios }),
      ).rejects.toMatchObject({ code: VerificacionCryptoErrorCode.ENVELOPE_FORMAT });
      expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
    },
  );

  it("la auditoría preserva creación y registra actor y versión de la modificación", async () => {
    const solicitud = await prueba.createSolicitud();
    const actualizada = await prueba.client.$transaction(async (transaccion) => {
      await declararActorEn(transaccion, "prueba:auditoria-verificacion");
      return transaccion.solicitudVerificacion.update({
        where: { id: solicitud.id },
        data: { intentosDocumento: 1, versionFila: 0, usuarioCreacion: "alterado" },
      });
    });
    expect(actualizada).toMatchObject({
      usuarioCreacion: solicitud.usuarioCreacion,
      fechaCreacion: solicitud.fechaCreacion,
      usuarioModificacion: "prueba:auditoria-verificacion",
      versionFila: solicitud.versionFila + 1,
    });
    expect(actualizada.fechaModificacion.getTime()).toBeGreaterThanOrEqual(solicitud.fechaModificacion.getTime());
  });

  it("el índice parcial rechaza dos solicitudes activas del mismo emisor y propósito", async () => {
    const solicitud = await prueba.createSolicitud();
    await expect(
      prueba.client.solicitudVerificacion.create({
        data: { ...prueba.createInput(solicitud.waId), generacion: solicitud.generacion + 1 },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
    expect(await prueba.client.solicitudVerificacion.count({ where: { waId: solicitud.waId } })).toBe(1);
  });
});
