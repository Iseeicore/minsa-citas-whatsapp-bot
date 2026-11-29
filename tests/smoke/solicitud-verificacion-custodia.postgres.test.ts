import { SOLICITUD_EMPTY_CUSTODY } from "@/lib/constants/verificacion/solicitud";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import {
  createDisposablePostgresClient,
  createSolicitudesPostgresFixture,
  getVinculoConfirmationInput,
  requireAppliedSolicitud,
  VERIFICACION_POSTGRES_TEST_URL,
} from "@/tests/support/smoke-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("solicitudes de verificación: custodia", () => {
  let prueba: ReturnType<typeof createSolicitudesPostgresFixture>;
  beforeAll(() => {
    prueba = createSolicitudesPostgresFixture(createDisposablePostgresClient(), "solicitud-custodia");
  });
  afterAll(async () => {
    try {
      await prueba?.clear();
    } finally {
      await prueba?.client.$disconnect();
    }
  });

  it("cancela y limpia la custodia sin permitir reactivar el estado terminal", async () => {
    const esperando = await prueba.waitForCodigo(await prueba.createSolicitud());
    const cancelada = requireAppliedSolicitud(
      await prueba.solicitudesStore.applySolicitudTransition({ ...esperando, evento: SolicitudVerificacionEvent.CANCEL }),
    );
    expect(cancelada).toMatchObject({ estado: EstadoSolicitudVerificacion.CANCELADA, ...SOLICITUD_EMPTY_CUSTODY });
    expect(
      await prueba.solicitudesStore.applySolicitudTransition({ ...cancelada, evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED }),
    ).toEqual({
      tipo: VerificacionSolicitudOutcome.NOT_ALLOWED,
    });
  });

  it("completa una sola vez y conserva la custodia hasta su purga explícita", async () => {
    const completada = await prueba.completeSolicitud();
    expect(completada).toMatchObject({ estado: EstadoSolicitudVerificacion.COMPLETADA, twofaId: null, custodiaPurgadaEn: null });
    expect(completada.completadaEn).toBeInstanceOf(Date);
    expect(completada.hashNonceVinculo).toMatch(/^[0-9a-f]{64}$/);
    expect(
      prueba.custodia.decryptDatoProtegido(completada.documentoCifrado!, {
        solicitudId: completada.id,
        tipo: VerificacionProtectedDatoKind.DOCUMENTO,
      }),
    ).toBe("12345678");
    expect(await prueba.vinculoStore.confirmVinculo(getVinculoConfirmationInput(completada))).toMatchObject({
      tipo: VerificacionSolicitudOutcome.APPLIED,
      solicitud: { id: completada.id, versionFila: completada.versionFila },
    });
  });

  it.each([
    { hashNonceVinculo: generateVerificacionTokenFixture().hash },
    { venceVinculoEn: new Date(0) },
    { credencialVenceEn: new Date(0) },
    { intentosVinculo: 1 },
  ])("rechaza sustituir el contexto mediante el comando genérico retirado: %j", async (cambios) => {
    const solicitud = await prueba.verifySolicitudForVinculo();
    expect(
      await prueba.solicitudesStore.applySolicitudTransition({
        ...solicitud,
        evento: "VINCULO_CONFIRMADO" as SolicitudVerificacionEvent,
        cambios,
      }),
    ).toEqual({
      tipo: VerificacionSolicitudOutcome.NOT_ALLOWED,
    });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });

  it("purga documento, credencial y confirmación sin cambiar la operación completada", async () => {
    const completada = await prueba.completeSolicitud();
    const purgada = requireAppliedSolicitud(await prueba.solicitudesStore.purgeSolicitudCustodia(completada));
    expect(purgada).toMatchObject({
      estado: EstadoSolicitudVerificacion.COMPLETADA,
      operacionId: completada.operacionId,
      generacion: completada.generacion,
      completadaEn: completada.completadaEn,
      versionFila: completada.versionFila + 1,
      ...SOLICITUD_EMPTY_CUSTODY,
    });
    expect(purgada.custodiaPurgadaEn).toBeInstanceOf(Date);
    expect(purgada.custodiaPurgadaEn!.getTime()).toBeGreaterThanOrEqual(completada.completadaEn!.getTime());
    expect(await prueba.solicitudesStore.findSolicitudById(completada.id)).toEqual(purgada);
  });

  it("un solo purgador gana el CAS y una repetición no repone la custodia", async () => {
    const completada = await prueba.completeSolicitud();
    const resultados = await Promise.all([
      prueba.solicitudesStore.purgeSolicitudCustodia(completada),
      prueba.solicitudesStore.purgeSolicitudCustodia(completada),
    ]);
    expect(resultados.map((resultado) => resultado.tipo).sort()).toEqual(
      [VerificacionSolicitudOutcome.APPLIED, VerificacionSolicitudOutcome.CONFLICT].sort(),
    );
    const purgada = await prueba.solicitudesStore.findSolicitudById(completada.id);
    expect(purgada).toMatchObject({ versionFila: completada.versionFila + 1, ...SOLICITUD_EMPTY_CUSTODY });
    expect(await prueba.solicitudesStore.purgeSolicitudCustodia(purgada!)).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
  });

  it("la purga no exige que una custodia completada siga vigente", async () => {
    const completada = await prueba.completeSolicitud();
    await prueba.client.$executeRaw`UPDATE chatbot.solicitud_verificacion
      SET vence_en = completada_en + interval '1 millisecond', vence_vinculo_en = completada_en + interval '1 millisecond',
          credencial_vence_en = completada_en + interval '1 millisecond' WHERE id = ${completada.id}::uuid`;
    const caducada = await prueba.solicitudesStore.findSolicitudById(completada.id);
    expect(requireAppliedSolicitud(await prueba.solicitudesStore.purgeSolicitudCustodia(caducada!))).toMatchObject({
      ...SOLICITUD_EMPTY_CUSTODY,
      estado: EstadoSolicitudVerificacion.COMPLETADA,
    });
  });

  it("no purga un intento activo ni divulga uno ajeno", async () => {
    const solicitud = await prueba.createSolicitud();
    expect(await prueba.solicitudesStore.purgeSolicitudCustodia(solicitud)).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_ALLOWED });
    expect(await prueba.solicitudesStore.purgeSolicitudCustodia({ ...solicitud, waId: "otro-chat" })).toEqual({
      tipo: VerificacionSolicitudOutcome.NOT_FOUND,
    });
    expect(await prueba.solicitudesStore.findSolicitudById(solicitud.id)).toEqual(solicitud);
  });
});
