import { ENTRADA_DURABLE_MAX_ATTEMPTS } from "@/lib/constants/limits/entrada-durable";
import { SessionState } from "@/lib/enums/session-state";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import {
  cleanVerificacionPostgresFixture,
  createOperacionPostgresFixture,
  requireEntradaDurableLease,
} from "@/tests/support/operacion-verificacion-postgres";
import { createPersistenciaExecutorFixture } from "@/tests/support/persistencia-verificacion";
import { VERIFICACION_POSTGRES_TEST_URL } from "@/tests/support/smoke-postgres";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

describe.skipIf(!VERIFICACION_POSTGRES_TEST_URL)("mantenimiento-verificacion-store con PostgreSQL desechable", () => {
  const fixture = createOperacionPostgresFixture("mantenimiento-verificacion-store-pg");

  it("elimina todas las cuotas vencidas aunque el lote de solicitudes sea uno y conserva las vigentes", async () => {
    const expiredKeys = [1, 2, 3].map((index) => fixture.hashEmisor(`${fixture.solicitudes.prefix}-expired-${index}`));
    const activeKey = fixture.hashEmisor(`${fixture.solicitudes.prefix}-active`);
    const fixtureKeys = [...expiredKeys, activeKey];
    try {
      await fixture.client.limiteVerificacion.createMany({
        data: fixtureKeys.map((claveHash) => ({
          ambito: AmbitoLimiteVerificacion.CANJE,
          claveHash,
          utilizados: 1,
          venceEn: new Date(claveHash === activeKey ? "2099-01-01T00:00:00Z" : "2000-01-01T00:00:00Z"),
        })),
      });

      const summary = await cleanVerificacionPostgresFixture(1, undefined, fixture.client);
      const remaining = await fixture.client.limiteVerificacion.findMany({
        where: { claveHash: { in: fixtureKeys } },
        select: { claveHash: true },
      });

      expect(summary.erroresLimpieza).toBe(0);
      expect(remaining.map(({ claveHash }) => claveHash)).toEqual([activeKey]);
    } finally {
      await fixture.client.limiteVerificacion.deleteMany({ where: { claveHash: { in: fixtureKeys } } });
    }
  });

  it("la retención elimina la fila pero mantiene la generación sin conservar DNI ni token", async () => {
    const repositorio = createPrismaSolicitudVerificacionStore({
      client: fixture.client,
      hashEmisor: fixture.hashEmisor,
      executor: createPersistenciaExecutorFixture(),
    });
    const datos = {
      id: randomUUID(),
      waId: `${fixture.solicitudes.prefix}-retencion-${randomUUID()}`,
      proposito: PropositoVerificacion.CITA,
      operacionId: randomUUID(),
      estadoReanudacion: SessionState.CITA_UBIGEO_PENDING,
      hashTokenInicio: generateVerificacionTokenFixture().hash,
      venceEn: new Date("2099-01-01T00:10:00Z"),
    };
    const anterior = await repositorio.createSolicitudVerificacion(datos);
    await fixture.client.$executeRaw`UPDATE chatbot.solicitud_verificacion SET vence_en = fecha_creacion + interval '1 millisecond'
      WHERE id = ${anterior.id}::uuid`;
    await cleanVerificacionPostgresFixture(100, 1, fixture.client);
    expect(await repositorio.findSolicitudById(anterior.id)).toBeUndefined();
    const nueva = await repositorio.createSolicitudVerificacion({
      ...datos,
      id: randomUUID(),
      operacionId: randomUUID(),
      hashTokenInicio: generateVerificacionTokenFixture().hash,
    });
    expect(nueva.generacion).toBe(anterior.generacion + 1);
  });

  it("purga la custodia completada vencida sin borrar su resultado cuando no hay política de retención", async () => {
    const repositorio = createPrismaSolicitudVerificacionStore({
      client: fixture.client,
      hashEmisor: fixture.hashEmisor,
      executor: createPersistenciaExecutorFixture(),
    });
    const solicitud = await repositorio.createSolicitudVerificacion({
      id: randomUUID(),
      waId: `${fixture.solicitudes.prefix}-purga-${randomUUID()}`,
      proposito: PropositoVerificacion.CITA,
      operacionId: randomUUID(),
      estadoReanudacion: SessionState.CITA_UBIGEO_PENDING,
      hashTokenInicio: generateVerificacionTokenFixture().hash,
      venceEn: new Date("2099-01-01T00:10:00Z"),
    });
    const proteger = (valor: string, tipo: VerificacionProtectedDatoKind) =>
      fixture.custodia.encryptDatoProtegido(valor, { solicitudId: solicitud.id, tipo });
    const nonce = generateVerificacionTokenFixture();
    await fixture.client.$executeRaw`UPDATE chatbot.solicitud_verificacion SET estado = ${EstadoSolicitudVerificacion.COMPLETADA},
      completada_en = fecha_creacion, tipo_documento = ${TipoDocumento.DNI},
      documento_cifrado = ${proteger("12345678", VerificacionProtectedDatoKind.DOCUMENTO)},
      bearer_cifrado = ${proteger("credencial-ficticia", VerificacionProtectedDatoKind.BEARER)},
      hash_nonce_vinculo = ${nonce.hash}, nonce_vinculo_cifrado = ${proteger(nonce.token, VerificacionProtectedDatoKind.VINCULO_NONCE)},
      vence_vinculo_en = fecha_creacion + interval '1 millisecond', credencial_vence_en = fecha_creacion + interval '1 millisecond',
      hash_sesion_web = ${generateVerificacionTokenFixture().hash}, sesion_web_creada_en = fecha_creacion WHERE id = ${solicitud.id}::uuid`;
    const resumen = await cleanVerificacionPostgresFixture(100, undefined, fixture.client);
    expect(resumen.retencionConfigurada).toBe(false);
    expect(resumen.purgadas).toBeGreaterThanOrEqual(1);
    expect(await repositorio.findSolicitudById(solicitud.id)).toMatchObject({
      estado: EstadoSolicitudVerificacion.COMPLETADA,
      completadaEn: solicitud.fechaCreacion,
      custodiaPurgadaEn: expect.any(Date),
      documentoCifrado: null,
      bearerCifrado: null,
      hashSesionWeb: null,
      sesionWebCreadaEn: null,
      hashNonceVinculo: null,
      nonceVinculoCifrado: null,
    });
  });

  it("la retención conserva pendientes y reservas vencidas y elimina solo resultados terminales", async () => {
    await fixture.saveEntradaFixture();
    const completada = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    await fixture.entradaStore.completeEntradaDurable(requireEntradaDurableLease(completada));
    await fixture.saveEntradaFixture();
    const fallida = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    await fixture.client
      .$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET intentos = ${ENTRADA_DURABLE_MAX_ATTEMPTS} WHERE id = ${requireEntradaDurableLease(fallida).id}::uuid`;
    await fixture.entradaStore.failEntradaDurable(requireEntradaDurableLease(fallida));
    await fixture.saveEntradaFixture();
    const procesando = await fixture.entradaStore.claimNextEntradaDurable(randomUUID());
    await fixture.client
      .$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET reclamo_vence_en = clock_timestamp() - interval '1 millisecond'
      WHERE id = ${requireEntradaDurableLease(procesando).id}::uuid`;
    await fixture.saveEntradaFixture();
    const resumen = await cleanVerificacionPostgresFixture(100, 1, fixture.client);
    expect(resumen.entradasVencidasSinAtender).toBeGreaterThanOrEqual(2);
    expect(await fixture.client.entradaDurableWhatsapp.findUnique({ where: { id: requireEntradaDurableLease(completada).id } })).toBeNull();
    expect(await fixture.client.entradaDurableWhatsapp.findUnique({ where: { id: requireEntradaDurableLease(fallida).id } })).toBeNull();
    expect(
      await fixture.client.entradaDurableWhatsapp.findUnique({ where: { id: requireEntradaDurableLease(procesando).id } }),
    ).toMatchObject({ estado: "PROCESANDO" });
    expect(await fixture.entradaStore.hasPendingEntradas()).toBe(true);
  });

  it("cuenta un fallo de limpieza aislado y continúa venciendo las demás solicitudes", async () => {
    const primera = await fixture.solicitudes.createSolicitud();
    const segunda = await fixture.solicitudes.createSolicitud();
    await fixture.client.$executeRaw`UPDATE chatbot.solicitud_verificacion SET vence_en = fecha_creacion + interval '1 millisecond'
      WHERE id IN (${primera.id}::uuid, ${segunda.id}::uuid)`;
    const ejecutar = vi
      .fn(fixture.client.$transaction.bind(fixture.client))
      .mockRejectedValueOnce(new TypeError("Fallo ficticio al cerrar un intento"));
    const interceptado = new Proxy(fixture.client, {
      get(objetivo, propiedad) {
        if (propiedad === "$transaction") return ejecutar;
        const valor = Reflect.get(objetivo, propiedad);
        return typeof valor === "function" ? valor.bind(objetivo) : valor;
      },
    });
    const resumen = await cleanVerificacionPostgresFixture(2, undefined, interceptado);
    expect(resumen).toMatchObject({ erroresLimpieza: 1, vencidas: 1 });
    const filas = await fixture.client.solicitudVerificacion.findMany({
      where: { id: { in: [primera.id, segunda.id] } },
      select: { estado: true },
    });
    expect(filas.map(({ estado }) => estado).sort()).toEqual(
      [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, EstadoSolicitudVerificacion.VENCIDA].sort(),
    );
  });
});
