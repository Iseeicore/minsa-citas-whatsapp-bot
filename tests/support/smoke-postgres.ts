import { MINUTE_MS } from "@/lib/constants/limits/time-units";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { SessionState } from "@/lib/enums/session-state";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import type {
  SolicitudVerificacion,
  SolicitudVerificacionMutationOutcome,
  SolicitudVerificacionStore,
} from "@/lib/types/verificacion/solicitud-verificacion.types";
import type { VinculoVerificacionStore } from "@/lib/types/verificacion/vinculo-verificacion-store.types";
import { createPrismaSolicitudVerificacionStore } from "@/lib/verificacion/solicitud-verificacion-store";
import { createPrismaVinculoVerificacionStore } from "@/lib/verificacion/vinculo-verificacion-store";
import { createVerificacionCryptoFixture, generateVerificacionTokenFixture } from "@/tests/support/verificacion-crypto";
import { createPersistenciaExecutorFixture, createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { expect } from "vitest";

export const VERIFICACION_POSTGRES_TEST_URL = process.env.WEB_VERIFICATION_TEST_DATABASE_URL;
const FIXTURE_BASE_TIME_MS = Date.parse("2099-01-01T00:00:00Z");

export function getDisposablePostgresTarget(url = VERIFICACION_POSTGRES_TEST_URL): URL {
  if (!url) return expect.fail("Falta la conexión explícita a la base desechable.");
  let target: URL;
  try {
    target = new URL(url);
  } catch (formatError) {
    if (!(formatError instanceof TypeError)) throw formatError;
    return expect.fail("La conexión de prueba no tiene formato válido.");
  }
  expect(process.env.WEB_VERIFICATION_TEST_DATABASE_ISOLATED).toBe("true");
  expect(["postgresql:", "postgres:"]).toContain(target.protocol);
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(target.hostname);
  expect(target.pathname.endsWith("_test")).toBe(true);
  return target;
}

export function createDisposablePostgresClient(url = VERIFICACION_POSTGRES_TEST_URL): PrismaClient {
  return new PrismaClient({ datasources: { db: { url: getDisposablePostgresTarget(url).toString() } } });
}

export function requireAppliedSolicitud(mutation: SolicitudVerificacionMutationOutcome): SolicitudVerificacion {
  expect(mutation.tipo).toBe(VerificacionSolicitudOutcome.APPLIED);
  if (mutation.tipo !== VerificacionSolicitudOutcome.APPLIED) return expect.fail("La preparación exige una mutación aplicada.");
  return mutation.solicitud;
}

type SolicitudesFixtureContext = {
  client: PrismaClient;
  prefix: string;
  hashEmisor: VerificacionHashGenerator;
  custodia: VerificacionCryptoProvider;
  solicitudesStore: SolicitudVerificacionStore;
  vinculoStore: VinculoVerificacionStore;
};

function createSolicitudInputForFixture(prefix: string, waId = `${prefix}${randomUUID()}`) {
  return {
    id: randomUUID(),
    waId,
    proposito: PropositoVerificacion.CITA,
    operacionId: randomUUID(),
    estadoReanudacion: SessionState.CITA_UBIGEO_PENDING,
    hashTokenInicio: generateVerificacionTokenFixture().hash,
    venceEn: new Date(FIXTURE_BASE_TIME_MS + 10 * MINUTE_MS),
  };
}

async function setSolicitudWaitingForCodigo(fixture: SolicitudesFixtureContext, solicitud: SolicitudVerificacion) {
  return requireAppliedSolicitud(
    await fixture.solicitudesStore.applySolicitudTransition({
      ...solicitud,
      evento: SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
      cambios: {
        twofaId: "desafio-ficticio",
        tipoDocumento: TipoDocumento.DNI,
        documentoCifrado: fixture.custodia.encryptDatoProtegido("12345678", {
          solicitudId: solicitud.id,
          tipo: VerificacionProtectedDatoKind.DOCUMENTO,
        }),
      },
    }),
  );
}

async function setSolicitudVerifiedForVinculo(fixture: SolicitudesFixtureContext) {
  const waitingSolicitud = await setSolicitudWaitingForCodigo(
    fixture,
    await fixture.solicitudesStore.createSolicitudVerificacion(createSolicitudInputForFixture(fixture.prefix)),
  );
  const nonce = generateVerificacionTokenFixture();
  return requireAppliedSolicitud(
    await fixture.solicitudesStore.applySolicitudTransition({
      ...waitingSolicitud,
      evento: SolicitudVerificacionEvent.CODIGO_VERIFIED,
      cambios: {
        bearerCifrado: fixture.custodia.encryptDatoProtegido("credencial-minsa-ficticia", {
          solicitudId: waitingSolicitud.id,
          tipo: VerificacionProtectedDatoKind.BEARER,
        }),
        credencialVenceEn: new Date(FIXTURE_BASE_TIME_MS + 6 * MINUTE_MS),
        hashNonceVinculo: nonce.hash,
        nonceVinculoCifrado: fixture.custodia.encryptDatoProtegido(nonce.token, {
          solicitudId: waitingSolicitud.id,
          tipo: VerificacionProtectedDatoKind.VINCULO_NONCE,
        }),
        venceVinculoEn: new Date(FIXTURE_BASE_TIME_MS + 5 * MINUTE_MS),
      },
    }),
  );
}

export function getVinculoConfirmationInput(solicitud: SolicitudVerificacion) {
  if (!solicitud.hashNonceVinculo) return expect.fail("La solicitud de prueba aún no fue verificada.");
  return {
    solicitudId: solicitud.id,
    waId: solicitud.waId,
    proposito: solicitud.proposito,
    operacionId: solicitud.operacionId,
    generacion: solicitud.generacion,
    hashNonceVinculo: solicitud.hashNonceVinculo,
  };
}

async function completeSolicitudFixture(fixture: SolicitudesFixtureContext) {
  return requireAppliedSolicitud(
    await fixture.vinculoStore.confirmVinculo(getVinculoConfirmationInput(await setSolicitudVerifiedForVinculo(fixture))),
  );
}

async function clearSolicitudesFixture(fixture: SolicitudesFixtureContext) {
  return fixture.client.$transaction(async (transaction) => {
    await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
    const emisores = await transaction.$queryRaw<Array<{ waId: string }>>`
      SELECT DISTINCT wa_id AS "waId" FROM chatbot.solicitud_verificacion WHERE wa_id LIKE ${`${fixture.prefix}%`}`;
    await transaction.$executeRaw`DELETE FROM chatbot.solicitud_verificacion WHERE wa_id LIKE ${`${fixture.prefix}%`}`;
    if (emisores.length === 0) return;
    const emisorHashes = emisores.map(({ waId }) => fixture.hashEmisor(waId));
    await transaction.$executeRaw`DELETE FROM chatbot.secuencia_verificacion WHERE hash_emisor IN (${Prisma.join(emisorHashes)})`;
    await transaction.$executeRaw`DELETE FROM chatbot.limite_verificacion WHERE clave_hash IN (${Prisma.join(emisorHashes)})`;
  });
}

export function createSolicitudesPostgresFixture(client: PrismaClient, name: string, masterKey = Buffer.alloc(32, 7)) {
  const hashEmisor = createVerificacionHashFixture(masterKey);
  const executor = createPersistenciaExecutorFixture();
  const fixture: SolicitudesFixtureContext = {
    client,
    prefix: `prueba-${name}-${randomUUID()}-`,
    hashEmisor,
    custodia: createVerificacionCryptoFixture(masterKey),
    solicitudesStore: createPrismaSolicitudVerificacionStore({ client, hashEmisor, executor }),
    vinculoStore: createPrismaVinculoVerificacionStore({ client, hashEmisor, executor }),
  };
  return {
    ...fixture,
    createInput: (waId?: string) => createSolicitudInputForFixture(fixture.prefix, waId),
    createSolicitud: (waId?: string) =>
      fixture.solicitudesStore.createSolicitudVerificacion(createSolicitudInputForFixture(fixture.prefix, waId)),
    waitForCodigo: (solicitud: SolicitudVerificacion) => setSolicitudWaitingForCodigo(fixture, solicitud),
    verifySolicitudForVinculo: () => setSolicitudVerifiedForVinculo(fixture),
    completeSolicitud: () => completeSolicitudFixture(fixture),
    clear: () => clearSolicitudesFixture(fixture),
  };
}

export async function createPostgresClockFixture(client: PrismaClient, instant: string) {
  const schemaName = `prueba_reloj_${randomUUID().replaceAll("-", "")}`;
  const target = getDisposablePostgresTarget();
  target.searchParams.set("connection_limit", "1");
  const clockClient = createDisposablePostgresClient(target.toString());
  await client.$executeRaw(Prisma.sql`CREATE SCHEMA ${Prisma.raw(schemaName)}`);
  await client.$executeRaw(Prisma.sql`CREATE TABLE ${Prisma.raw(schemaName)}.reloj (actual timestamptz NOT NULL)`);
  await client.$executeRaw(Prisma.sql`INSERT INTO ${Prisma.raw(schemaName)}.reloj (actual) VALUES (${instant}::timestamptz)`);
  await client.$executeRaw(Prisma.sql`CREATE FUNCTION ${Prisma.raw(schemaName)}.clock_timestamp() RETURNS timestamptz
    LANGUAGE sql VOLATILE AS $$ SELECT actual FROM ${Prisma.raw(schemaName)}.reloj $$`);
  await clockClient.$executeRaw`SELECT set_config('search_path', ${`${schemaName},public,pg_catalog`}, false)`;
  return {
    client: clockClient,
    setInstant: (nextInstant: string) =>
      client.$executeRaw(Prisma.sql`UPDATE ${Prisma.raw(schemaName)}.reloj SET actual = ${nextInstant}::timestamptz`),
    close: async () => {
      await clockClient.$disconnect();
      await client.$executeRaw(Prisma.sql`DROP SCHEMA ${Prisma.raw(schemaName)} CASCADE`);
    },
  };
}
