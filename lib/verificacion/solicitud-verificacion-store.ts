import { SOLICITUD_VERIFICACION_SQL_COLUMNS } from "@/lib/constants/verificacion/columnas";
import { SOLICITUD_CHANGE_COLUMNS, SOLICITUD_COUNTER_KEYS } from "@/lib/constants/verificacion/persistencia";
import { SOLICITUD_LOCKED_TIME_SQL, VERIFICACION_CURRENT_TIME_SQL } from "@/lib/constants/verificacion/reloj-solicitud";
import { SOLICITUD_ACTIVE_STATES, SOLICITUD_EMPTY_CUSTODY } from "@/lib/constants/verificacion/solicitud";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionErrorCode } from "@/lib/enums/verificacion/solicitud-verificacion-error-code";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { InvalidSolicitudVerificacionError } from "@/lib/errors/invalid-solicitud-verificacion-error";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import type {
  ActiveSolicitudVerificacion,
  SolicitudVerificacionSnapshot,
} from "@/lib/types/verificacion/situacion-solicitud-verificacion.types";
import type {
  NewSolicitudVerificacion,
  SolicitudVerificacion,
  SolicitudVerificacionChanges,
  SolicitudVerificacionCustodiaPurge,
  SolicitudVerificacionMutationOutcome,
  SolicitudVerificacionStore,
  SolicitudVerificacionStoreDependencies,
  SolicitudVerificacionTransition,
} from "@/lib/types/verificacion/solicitud-verificacion.types";
import { buildSolicitudEmisorLockSql } from "@/lib/verificacion/solicitud-verificacion-sql";
import { toSolicitudVerificacion } from "@/lib/verificacion/solicitud-verificacion-dto";
import { getSolicitudCustodiaChanges, getSolicitudStateAfterEvent } from "@/lib/verificacion/solicitud-verificacion-transitions";
import { isValidEncryptedVerificacionEnvelope } from "@/lib/verificacion/verificacion-envelope-dto";
import { Prisma } from "@prisma/client";
function createSolicitudVerificacion(
  dependencies: SolicitudVerificacionStoreDependencies,
  newSolicitud: NewSolicitudVerificacion,
): Promise<SolicitudVerificacion> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.CREATE_SOLICITUD,
    run: () => insertSolicitudWithNextGeneracion(dependencies, newSolicitud),
  });
}

function findSolicitudById(
  dependencies: SolicitudVerificacionStoreDependencies,
  solicitudId: string,
): Promise<SolicitudVerificacion | undefined> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.FIND_SOLICITUD_BY_ID,
    run: async () => {
      const solicitudRow = await dependencies.client.solicitudVerificacion.findUnique({ where: { id: solicitudId } });
      return solicitudRow ? toSolicitudVerificacion(solicitudRow) : undefined;
    },
  });
}

function applySolicitudTransition(
  dependencies: SolicitudVerificacionStoreDependencies,
  requestedTransition: SolicitudVerificacionTransition,
): Promise<SolicitudVerificacionMutationOutcome> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.APPLY_SOLICITUD_TRANSITION,
    run: () => runSolicitudTransition(dependencies, requestedTransition),
  });
}

function purgeSolicitudCustodia(
  dependencies: SolicitudVerificacionStoreDependencies,
  requestedCustody: SolicitudVerificacionCustodiaPurge,
): Promise<SolicitudVerificacionMutationOutcome> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.PURGE_SOLICITUD_CUSTODIA,
    run: () => purgeSolicitudCustodiaInTransaction(dependencies, requestedCustody),
  });
}

function buildSolicitudAssignmentsSql(solicitudChanges: SolicitudVerificacionChanges): Prisma.Sql[] {
  return SOLICITUD_CHANGE_COLUMNS.filter(({ propertyKey }) => solicitudChanges[propertyKey] !== undefined).map(
    ({ propertyKey, columnName }) => Prisma.sql`${Prisma.raw(columnName)} = ${solicitudChanges[propertyKey]}`,
  );
}

function buildSolicitudIdentityGuardSql(solicitudInput: SolicitudVerificacionCustodiaPurge | SolicitudVerificacionTransition): Prisma.Sql {
  return Prisma.sql`id = ${solicitudInput.id}::uuid AND wa_id = ${solicitudInput.waId} AND proposito = ${solicitudInput.proposito}
    AND operacion_id = ${solicitudInput.operacionId}::uuid AND generacion = ${solicitudInput.generacion} AND version_fila = ${solicitudInput.versionFila}`;
}

async function findSolicitudSnapshot(
  transaction: Prisma.TransactionClient,
  solicitudInput: SolicitudVerificacionCustodiaPurge | SolicitudVerificacionTransition,
): Promise<SolicitudVerificacionSnapshot | undefined> {
  const expectedStateSql = "estado" in solicitudInput ? Prisma.sql`AND estado = ${solicitudInput.estado}` : Prisma.empty;
  const [currentSnapshot] = await transaction.$queryRaw<SolicitudVerificacionSnapshot[]>`
    WITH instante AS MATERIALIZED (${VERIFICACION_CURRENT_TIME_SQL})
    SELECT estado,
      (version_fila = ${solicitudInput.versionFila} AND generacion = ${solicitudInput.generacion}
        AND operacion_id = ${solicitudInput.operacionId}::uuid ${expectedStateSql}) AS coincide,
      coalesce(vence_en <= instante.actual, true) AS vencida
    FROM chatbot.solicitud_verificacion CROSS JOIN instante
    WHERE id = ${solicitudInput.id}::uuid AND wa_id = ${solicitudInput.waId} AND proposito = ${solicitudInput.proposito}`;
  return currentSnapshot;
}

async function classifySolicitudUpdateFailure(
  transaction: Prisma.TransactionClient,
  solicitudInput: SolicitudVerificacionCustodiaPurge | SolicitudVerificacionTransition,
): Promise<SolicitudVerificacionMutationOutcome> {
  const currentSnapshot = await findSolicitudSnapshot(transaction, solicitudInput);
  if (!currentSnapshot) return { tipo: VerificacionSolicitudOutcome.NOT_FOUND };
  if (!currentSnapshot.coincide) return { tipo: VerificacionSolicitudOutcome.CONFLICT };
  if (!("evento" in solicitudInput))
    return {
      tipo:
        currentSnapshot.estado === EstadoSolicitudVerificacion.COMPLETADA
          ? VerificacionSolicitudOutcome.CONFLICT
          : VerificacionSolicitudOutcome.NOT_ALLOWED,
    };
  if (currentSnapshot.vencida)
    return {
      tipo:
        solicitudInput.evento === SolicitudVerificacionEvent.EXPIRE
          ? VerificacionSolicitudOutcome.CONFLICT
          : VerificacionSolicitudOutcome.EXPIRED,
    };
  if (solicitudInput.evento === SolicitudVerificacionEvent.EXPIRE) return { tipo: VerificacionSolicitudOutcome.NOT_ALLOWED };
  return { tipo: VerificacionSolicitudOutcome.CONFLICT };
}

async function updateSolicitudWithVersionAndExpiry(
  transaction: Prisma.TransactionClient,
  solicitudInput: SolicitudVerificacionTransition,
  targetState: EstadoSolicitudVerificacion,
  solicitudChanges: SolicitudVerificacionChanges,
): Promise<SolicitudVerificacion | undefined> {
  const expiryGuardSql =
    solicitudInput.evento === SolicitudVerificacionEvent.EXPIRE
      ? Prisma.sql`vence_en <= instante.actual`
      : Prisma.sql`vence_en > instante.actual`;
  const assignmentsSql = [
    Prisma.sql`estado = ${targetState}`,
    Prisma.sql`version_fila = version_fila + 1`,
    Prisma.sql`fecha_modificacion = instante.actual`,
    Prisma.sql`usuario_modificacion = ${ACTOR_SISTEMA_BOT}`,
    ...buildSolicitudAssignmentsSql(solicitudChanges),
    ...(!SOLICITUD_ACTIVE_STATES.has(targetState) ? [Prisma.sql`hash_sesion_web = NULL, sesion_web_creada_en = NULL`] : []),
  ];
  const counterConditionsSql = SOLICITUD_CHANGE_COLUMNS.filter(({ propertyKey }) => SOLICITUD_COUNTER_KEYS.has(propertyKey)).map(
    ({ propertyKey, columnName }) =>
      Prisma.sql`(${solicitudChanges[propertyKey] ?? null}::integer IS NULL OR ${solicitudChanges[propertyKey] ?? null} >= ${Prisma.raw(columnName)})`,
  );
  const [storedSolicitud] = await transaction.$queryRaw<SolicitudVerificacion[]>`
    WITH objetivo AS MATERIALIZED (
      SELECT id AS solicitud_id FROM chatbot.solicitud_verificacion
      WHERE ${buildSolicitudIdentityGuardSql(solicitudInput)} AND estado = ${solicitudInput.estado} FOR UPDATE
    ), instante AS MATERIALIZED (
      ${SOLICITUD_LOCKED_TIME_SQL}
    )
    UPDATE chatbot.solicitud_verificacion SET ${Prisma.join(assignmentsSql)}
    FROM instante WHERE id = instante.solicitud_id
      AND ${expiryGuardSql} AND ${Prisma.join(counterConditionsSql, " AND ")}
    RETURNING ${SOLICITUD_VERIFICACION_SQL_COLUMNS}`;
  return storedSolicitud;
}

async function applySolicitudTransitionInTransaction(
  transaction: Prisma.TransactionClient,
  solicitudInput: SolicitudVerificacionTransition,
  targetState: EstadoSolicitudVerificacion,
): Promise<SolicitudVerificacionMutationOutcome> {
  const solicitudChanges = getSolicitudCustodiaChanges(solicitudInput.cambios, targetState);
  const storedSolicitud = await updateSolicitudWithVersionAndExpiry(transaction, solicitudInput, targetState, solicitudChanges);
  if (storedSolicitud) return { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: storedSolicitud };
  return classifySolicitudUpdateFailure(transaction, solicitudInput);
}

async function runSolicitudTransition(
  dependencies: SolicitudVerificacionStoreDependencies,
  solicitudInput: SolicitudVerificacionTransition,
): Promise<SolicitudVerificacionMutationOutcome> {
  const targetState = getSolicitudStateAfterEvent(solicitudInput.estado, solicitudInput.evento);
  if (targetState === undefined) return { tipo: VerificacionSolicitudOutcome.NOT_ALLOWED };
  assertOptionalEncryptedEnvelope(solicitudInput.cambios?.documentoCifrado);
  assertOptionalEncryptedEnvelope(solicitudInput.cambios?.bearerCifrado);
  assertOptionalEncryptedEnvelope(solicitudInput.cambios?.nonceVinculoCifrado);
  return dependencies.client.$transaction(async (transaction) => {
    await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
    return applySolicitudTransitionInTransaction(transaction, solicitudInput, targetState);
  });
}

function assertOptionalEncryptedEnvelope(encryptedEnvelope: string | null | undefined): void {
  if (encryptedEnvelope !== undefined && encryptedEnvelope !== null && !isValidEncryptedVerificacionEnvelope(encryptedEnvelope))
    throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.ENVELOPE_FORMAT);
}

async function closePreviousActiveSolicitud(
  transaction: Prisma.TransactionClient,
  storedSolicitud: ActiveSolicitudVerificacion,
): Promise<SolicitudVerificacionMutationOutcome> {
  const requestedEvent = storedSolicitud.vencida ? SolicitudVerificacionEvent.EXPIRE : SolicitudVerificacionEvent.REPLACE;
  const targetState = getSolicitudStateAfterEvent(storedSolicitud.estado, requestedEvent);
  if (!targetState) throw new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.CLOSURE_FAILED);
  const solicitudMutation = await applySolicitudTransitionInTransaction(
    transaction,
    { ...storedSolicitud, evento: requestedEvent },
    targetState,
  );
  if (solicitudMutation.tipo !== VerificacionSolicitudOutcome.EXPIRED || requestedEvent !== SolicitudVerificacionEvent.REPLACE)
    return solicitudMutation;
  const expiredState = getSolicitudStateAfterEvent(storedSolicitud.estado, SolicitudVerificacionEvent.EXPIRE);
  if (!expiredState) throw new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.CLOSURE_FAILED);
  return applySolicitudTransitionInTransaction(
    transaction,
    { ...storedSolicitud, evento: SolicitudVerificacionEvent.EXPIRE },
    expiredState,
  );
}

async function closePreviousActiveSolicitudes(
  transaction: Prisma.TransactionClient,
  solicitudInput: NewSolicitudVerificacion,
): Promise<void> {
  const [previousActiveSolicitud] = await transaction.$queryRaw<ActiveSolicitudVerificacion[]>`
    SELECT ${SOLICITUD_VERIFICACION_SQL_COLUMNS}, vence_en <= clock_timestamp()::timestamptz(3) AS vencida FROM chatbot.solicitud_verificacion
    WHERE wa_id = ${solicitudInput.waId} AND proposito = ${solicitudInput.proposito}
      AND estado IN (${Prisma.join([...SOLICITUD_ACTIVE_STATES])}) FOR UPDATE`;
  if (!previousActiveSolicitud) return;
  const solicitudMutation = await closePreviousActiveSolicitud(transaction, previousActiveSolicitud);
  if (solicitudMutation.tipo !== VerificacionSolicitudOutcome.APPLIED)
    throw new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.CLOSURE_FAILED);
}

async function insertSolicitudWithNextGeneracion(
  dependencies: SolicitudVerificacionStoreDependencies,
  solicitudInput: NewSolicitudVerificacion,
): Promise<SolicitudVerificacion> {
  return dependencies.client.$transaction(async (transaction) => {
    await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
    await transaction.$executeRaw(buildSolicitudEmisorLockSql(solicitudInput.waId, solicitudInput.proposito));
    await closePreviousActiveSolicitudes(transaction, solicitudInput);
    const [{ generacion }] = await transaction.$queryRaw<
      Array<{
        generacion: number;
      }>
    >`
      INSERT INTO chatbot.secuencia_verificacion (hash_emisor, proposito, ultima_generacion)
      SELECT ${dependencies.hashEmisor(solicitudInput.waId)}, ${solicitudInput.proposito}, coalesce(max(generacion), 0) + 1
        FROM chatbot.solicitud_verificacion WHERE wa_id = ${solicitudInput.waId} AND proposito = ${solicitudInput.proposito}
      ON CONFLICT (hash_emisor, proposito) DO UPDATE SET ultima_generacion = greatest(secuencia_verificacion.ultima_generacion,
        (SELECT coalesce(max(generacion), 0) FROM chatbot.solicitud_verificacion
          WHERE wa_id = ${solicitudInput.waId} AND proposito = ${solicitudInput.proposito})) + 1
      RETURNING ultima_generacion AS generacion`;
    const [storedSolicitud] = await transaction.$queryRaw<SolicitudVerificacion[]>`
      WITH instante AS MATERIALIZED (${VERIFICACION_CURRENT_TIME_SQL})
      INSERT INTO chatbot.solicitud_verificacion
        (id, wa_id, proposito, operacion_id, generacion, estado_reanudacion, hash_token_inicio, vence_en, usuario_creacion, usuario_modificacion)
      SELECT ${solicitudInput.id}::uuid, ${solicitudInput.waId}, ${solicitudInput.proposito}, ${solicitudInput.operacionId}::uuid, ${generacion},
        ${solicitudInput.estadoReanudacion}, ${solicitudInput.hashTokenInicio}, ${solicitudInput.venceEn}, ${ACTOR_SISTEMA_BOT}, ${ACTOR_SISTEMA_BOT}
      FROM instante WHERE ${solicitudInput.venceEn} > instante.actual
      RETURNING ${SOLICITUD_VERIFICACION_SQL_COLUMNS}`;
    if (!storedSolicitud) throw new InvalidSolicitudVerificacionError(SolicitudVerificacionErrorCode.EXPIRED);
    return storedSolicitud;
  });
}

async function purgeSolicitudCustodiaInTransaction(
  dependencies: SolicitudVerificacionStoreDependencies,
  solicitudInput: SolicitudVerificacionCustodiaPurge,
): Promise<SolicitudVerificacionMutationOutcome> {
  return dependencies.client.$transaction(async (transaction) => {
    await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
    const [storedSolicitud] = await transaction.$queryRaw<SolicitudVerificacion[]>`
      WITH objetivo AS MATERIALIZED (
        SELECT id AS solicitud_id FROM chatbot.solicitud_verificacion
        WHERE ${buildSolicitudIdentityGuardSql(solicitudInput)} AND estado = ${EstadoSolicitudVerificacion.COMPLETADA} AND custodia_purgada_en IS NULL FOR UPDATE
      ), instante AS MATERIALIZED (
        ${SOLICITUD_LOCKED_TIME_SQL}
      )
      UPDATE chatbot.solicitud_verificacion
      SET ${Prisma.join(buildSolicitudAssignmentsSql(SOLICITUD_EMPTY_CUSTODY))}, custodia_purgada_en = instante.actual,
        hash_sesion_web = NULL, sesion_web_creada_en = NULL,
        version_fila = version_fila + 1, fecha_modificacion = instante.actual, usuario_modificacion = ${ACTOR_SISTEMA_BOT}
      FROM instante WHERE id = instante.solicitud_id
      RETURNING ${SOLICITUD_VERIFICACION_SQL_COLUMNS}`;
    if (storedSolicitud) return { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: storedSolicitud };
    return classifySolicitudUpdateFailure(transaction, solicitudInput);
  });
}

export function createPrismaSolicitudVerificacionStore(dependencies: SolicitudVerificacionStoreDependencies): SolicitudVerificacionStore {
  return {
    createSolicitudVerificacion: (newSolicitud) => createSolicitudVerificacion(dependencies, newSolicitud),
    findSolicitudById: (solicitudId) => findSolicitudById(dependencies, solicitudId),
    applySolicitudTransition: (requestedTransition) => applySolicitudTransition(dependencies, requestedTransition),
    purgeSolicitudCustodia: (requestedCustody) => purgeSolicitudCustodia(dependencies, requestedCustody),
  };
}
