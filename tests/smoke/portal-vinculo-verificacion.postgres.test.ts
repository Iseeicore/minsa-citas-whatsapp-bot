import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { PortalVerificacionStore } from "@/lib/types/verificacion/portal-verificacion-store.types";
import type { SolicitudVerificacionStore } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type { VinculoVerificacionStore } from "@/lib/types/verificacion/vinculo-verificacion-store.types";
import { createPrismaPortalVerificacionStore } from "@/lib/verificacion/portal-verificacion-store";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import {
  createDisposablePostgresClient,
  createSolicitudesPostgresFixture,
  requireAppliedSolicitud,
  VERIFICACION_POSTGRES_TEST_URL as url,
} from "@/tests/support/smoke-postgres";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const custodia = createVerificacionCryptoFixture(Buffer.alloc(32, 31));

describe.skipIf(!url)("portal y vínculo en PostgreSQL desechable", () => {
  let cliente: PrismaClient;
  let escenario: ReturnType<typeof createSolicitudesPostgresFixture>;
  let repositorio: SolicitudVerificacionStore;
  let portal: PortalVerificacionStore;
  let vinculo: VinculoVerificacionStore;

  beforeAll(() => {
    cliente = createDisposablePostgresClient();
    escenario = createSolicitudesPostgresFixture(cliente, "portal", Buffer.alloc(32, 31));
    repositorio = escenario.solicitudesStore;
    portal = createPrismaPortalVerificacionStore({ client: cliente, executor: createPersistenciaExecutorFixture() });
    vinculo = escenario.vinculoStore;
  });

  afterAll(async () => {
    try {
      await escenario?.clear();
    } finally {
      await cliente?.$disconnect();
    }
  });

  async function verificar() {
    const solicitud = await escenario.createSolicitud();
    const hashSesionWeb = generateVerificacionTokenFixture().hash;
    const canjeada = requireAppliedSolicitud(
      await portal.exchangeInicioTokenForSesionWeb({ hashTokenInicio: solicitud.hashTokenInicio, hashSesionWeb }),
    );
    const esperando = requireAppliedSolicitud(
      await repositorio.applySolicitudTransition({
        ...canjeada,
        evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
        cambios: {
          twofaId: "desafio-ficticio",
          tipoDocumento: TipoDocumento.DNI,
          documentoCifrado: custodia.encryptDatoProtegido("12345678", { solicitudId: solicitud.id, tipo: Dato.DOCUMENTO }),
        },
      }),
    );
    const nonce = generateVerificacionTokenFixture();
    const verificada = requireAppliedSolicitud(
      await repositorio.applySolicitudTransition({
        ...esperando,
        evento: SolicitudVerificacionEvent.CODIGO_VERIFIED,
        cambios: {
          bearerCifrado: custodia.encryptDatoProtegido("credencial-ficticia", { solicitudId: solicitud.id, tipo: Dato.BEARER }),
          hashNonceVinculo: nonce.hash,
          nonceVinculoCifrado: custodia.encryptDatoProtegido(nonce.token, { solicitudId: solicitud.id, tipo: Dato.VINCULO_NONCE }),
          credencialVenceEn: new Date("2099-01-01T00:05:00Z"),
          venceVinculoEn: new Date("2099-01-01T00:04:00Z"),
        },
      }),
    );
    return {
      solicitud: verificada,
      nonce,
      entrada: {
        solicitudId: solicitud.id,
        waId: solicitud.waId,
        proposito: solicitud.proposito,
        operacionId: solicitud.operacionId,
        generacion: solicitud.generacion,
        hashNonceVinculo: nonce.hash,
      },
    };
  }

  it("un único canje concurrente establece la sesión y el otro no modifica su huella", async () => {
    const solicitud = await escenario.createSolicitud();
    const resultados = await Promise.all(
      [generateVerificacionTokenFixture(), generateVerificacionTokenFixture()].map(({ hash }) =>
        portal.exchangeInicioTokenForSesionWeb({ hashTokenInicio: solicitud.hashTokenInicio, hashSesionWeb: hash }),
      ),
    );
    expect(resultados.map(({ tipo }) => tipo).sort()).toEqual(
      [VerificacionSolicitudOutcome.APPLIED, VerificacionSolicitudOutcome.CONFLICT].sort(),
    );
    const fila = await repositorio.findSolicitudById(solicitud.id);
    expect(fila).toMatchObject({
      versionFila: 2,
      sesionWebCreadaEn: expect.any(Date),
      hashSesionWeb: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(await portal.findSolicitudBySesionHash(fila!.hashSesionWeb!)).toEqual(fila);
    expect(await portal.findSolicitudByInicioHash(solicitud.hashTokenInicio)).toEqual(fila);
  });

  it("un chat ajeno o una confirmación equivocada no consumen el vínculo", async () => {
    const { solicitud, entrada } = await verificar();
    expect(await vinculo.confirmVinculo({ ...entrada, waId: "otro-chat" })).toEqual({ tipo: VerificacionSolicitudOutcome.NOT_FOUND });
    expect(await vinculo.confirmVinculo({ ...entrada, hashNonceVinculo: generateVerificacionTokenFixture().hash })).toEqual({
      tipo: VerificacionSolicitudOutcome.CONFLICT,
    });
    expect(await vinculo.confirmVinculo({ ...entrada, operacionId: randomUUID() })).toEqual({
      tipo: VerificacionSolicitudOutcome.CONFLICT,
    });
    expect(await repositorio.findSolicitudById(solicitud.id)).toEqual(solicitud);
    expect(requireAppliedSolicitud(await vinculo.confirmVinculo(entrada)).estado).toBe(EstadoSolicitudVerificacion.COMPLETADA);
  });

  it("dos retornos completan una vez y recuperan la misma credencial tras un reintento", async () => {
    const { solicitud, entrada, nonce } = await verificar();
    const resultados = await Promise.all([vinculo.confirmVinculo(entrada), vinculo.confirmVinculo(entrada)]);
    expect(resultados.map(({ tipo }) => tipo)).toEqual([VerificacionSolicitudOutcome.APPLIED, VerificacionSolicitudOutcome.APPLIED]);
    const completada = await repositorio.findSolicitudById(solicitud.id);
    expect(completada).toMatchObject({ estado: EstadoSolicitudVerificacion.COMPLETADA, versionFila: solicitud.versionFila + 1 });
    expect(requireAppliedSolicitud(await vinculo.confirmVinculo(entrada)).versionFila).toBe(completada!.versionFila);
    expect(JSON.stringify(completada)).not.toContain(nonce.token);
    expect(custodia.decryptDatoProtegido(completada!.nonceVinculoCifrado!, { solicitudId: solicitud.id, tipo: Dato.VINCULO_NONCE })).toBe(
      nonce.token,
    );
  });

  it("una generación posterior impide recuperar el vínculo antiguo completado", async () => {
    const { solicitud, entrada } = await verificar();
    requireAppliedSolicitud(await vinculo.confirmVinculo(entrada));
    await escenario.createSolicitud(solicitud.waId);
    expect(await vinculo.confirmVinculo(entrada)).toEqual({ tipo: VerificacionSolicitudOutcome.CONFLICT });
  });

  it.each(["confirmacion", "credencial", "solicitud"] as const)(
    "rechaza el vencimiento de %s sin completar el vínculo",
    async (recurso) => {
      const { solicitud, entrada } = await verificar();
      const cambios =
        recurso === "confirmacion"
          ? Prisma.sql`vence_vinculo_en = fecha_creacion + interval '1 millisecond'`
          : recurso === "credencial"
            ? Prisma.sql`vence_vinculo_en = fecha_creacion + interval '1 millisecond', credencial_vence_en = fecha_creacion + interval '1 millisecond'`
            : Prisma.sql`vence_en = fecha_creacion + interval '1 millisecond', vence_vinculo_en = fecha_creacion + interval '1 millisecond',
        credencial_vence_en = fecha_creacion + interval '1 millisecond', hash_sesion_web = NULL, sesion_web_creada_en = NULL`;
      await cliente.$executeRaw(Prisma.sql`UPDATE chatbot.solicitud_verificacion SET ${cambios} WHERE id = ${solicitud.id}::uuid`);
      expect(await vinculo.confirmVinculo(entrada)).toEqual({ tipo: VerificacionSolicitudOutcome.EXPIRED });
      expect((await repositorio.findSolicitudById(solicitud.id))!.estado).toBe(EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO);
    },
  );

  it("la purga revoca también la sesión y la confirmación cifrada", async () => {
    const { solicitud, entrada } = await verificar();
    const completada = requireAppliedSolicitud(await vinculo.confirmVinculo(entrada));
    const purgada = requireAppliedSolicitud(await repositorio.purgeSolicitudCustodia(completada));
    expect(purgada).toMatchObject({ hashSesionWeb: null, sesionWebCreadaEn: null, nonceVinculoCifrado: null, hashNonceVinculo: null });
    expect(await portal.findSolicitudBySesionHash(solicitud.hashSesionWeb!)).toBeUndefined();
    expect((await vinculo.confirmVinculo(entrada)).tipo).not.toBe(VerificacionSolicitudOutcome.APPLIED);
  });

  it("el cierre elimina cookie y nonce además del documento y la credencial", async () => {
    const { solicitud } = await verificar();
    const cancelada = requireAppliedSolicitud(
      await repositorio.applySolicitudTransition({ ...solicitud, evento: SolicitudVerificacionEvent.CANCEL }),
    );
    expect(cancelada).toMatchObject({
      estado: EstadoSolicitudVerificacion.CANCELADA,
      hashSesionWeb: null,
      sesionWebCreadaEn: null,
      nonceVinculoCifrado: null,
      documentoCifrado: null,
      bearerCifrado: null,
    });
  });

  it("las nuevas restricciones rechazan una sesión parcial y un nonce en texto plano", async () => {
    const solicitud = await escenario.createSolicitud();
    await expect(cliente.$executeRaw`UPDATE chatbot.solicitud_verificacion SET sesion_web_creada_en = clock_timestamp()
      WHERE id = ${solicitud.id}::uuid`).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
    await expect(cliente.$executeRaw`UPDATE chatbot.solicitud_verificacion SET nonce_vinculo_cifrado = ${"nonce-en-claro"}
      WHERE id = ${solicitud.id}::uuid`).rejects.toMatchObject({ code: "P2010", meta: { code: "23514" } });
  });
});
