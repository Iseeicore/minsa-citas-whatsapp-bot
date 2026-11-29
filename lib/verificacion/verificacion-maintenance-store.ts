import { SOLICITUD_ACTIVE_STATES } from "@/lib/constants/verificacion/solicitud";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { mapErrorCause } from "@/lib/db/error-cause";
import { EstadoEntradaDurable } from "@/lib/enums/verificacion/catalogos/estado-entrada-durable";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { InvalidVerificacionQueryResultError } from "@/lib/errors/invalid-verificacion-query-result-error";
import type {
  VerificacionMaintenanceStore,
  VerificacionMaintenanceStoreDependencies,
  VerificacionCleanupCounts,
  VerificacionCleanupOptions,
  VerificacionCleanupSummary,
} from "@/lib/types/verificacion/verificacion-maintenance.types";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { mergeVerificacionMaintenanceCounts } from "@/lib/verificacion/verificacion-maintenance-counts";
import { toSolicitudVerificacion } from "@/lib/verificacion/solicitud-verificacion-dto";
import { Prisma } from "@prisma/client";
function cleanVerificacionSolicitudes(
  dependencies: VerificacionMaintenanceStoreDependencies,
  cleanupOptions: VerificacionCleanupOptions,
): Promise<VerificacionCleanupSummary> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.CLEAN_VERIFICACIONES,
    run: async () => {
      let cleanupSummary: VerificacionCleanupSummary = {
        [VerificacionMaintenanceCountKey.EXPIRED_SOLICITUDES]: 0,
        [VerificacionMaintenanceCountKey.PURGED_CUSTODIAS]: 0,
        [VerificacionMaintenanceCountKey.DELETED_SOLICITUDES]: 0,
        [VerificacionMaintenanceCountKey.DELETED_ENTRADAS]: 0,
        [VerificacionMaintenanceCountKey.UNHANDLED_EXPIRED_ENTRADAS]: 0,
        [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: 0,
        [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: 0,
        retencionConfigurada: cleanupOptions.retencionMs !== undefined,
      };
      const [{ actual: databaseTime } = {}] = await dependencies.client.$queryRaw<Array<{ actual: Date }>>`
        SELECT clock_timestamp()::timestamptz(3) AS actual`;
      if (!(databaseTime instanceof Date)) throw new InvalidVerificacionQueryResultError();
      for (const storedSolicitud of await findExpiredSolicitudCustodias(dependencies, cleanupOptions, databaseTime))
        cleanupSummary = mergeVerificacionMaintenanceCounts(
          cleanupSummary,
          await closeExpiredSolicitudCustodia(dependencies, storedSolicitud),
        );
      if (cleanupOptions.retencionMs !== undefined)
        cleanupSummary = mergeVerificacionMaintenanceCounts(
          cleanupSummary,
          await applyVerificacionRetentionBatch(dependencies, cleanupOptions.retencionMs, cleanupOptions.limiteExpiracion, databaseTime),
        );
      return mergeVerificacionMaintenanceCounts(cleanupSummary, await deleteExpiredVerificacionLimits(dependencies, databaseTime));
    },
  });
}

async function findExpiredSolicitudCustodias(
  dependencies: VerificacionMaintenanceStoreDependencies,
  cleanupOptions: VerificacionCleanupOptions,
  databaseTime: Date,
): Promise<SolicitudVerificacion[]> {
  const [expiredSolicitudes, expiredCustodias] = await Promise.all([
    dependencies.client.solicitudVerificacion.findMany({
      where: { estado: { in: [...SOLICITUD_ACTIVE_STATES] }, venceEn: { lte: databaseTime } },
      orderBy: { venceEn: "asc" },
      take: cleanupOptions.limiteExpiracion,
    }),
    dependencies.client.solicitudVerificacion.findMany({
      where: {
        estado: EstadoSolicitudVerificacion.COMPLETADA,
        custodiaPurgadaEn: null,
        OR: [{ venceEn: { lte: databaseTime } }, { venceVinculoEn: { lte: databaseTime } }, { credencialVenceEn: { lte: databaseTime } }],
      },
      orderBy: { venceEn: "asc" },
      take: cleanupOptions.limitePurga,
    }),
  ]);
  return [...expiredSolicitudes, ...expiredCustodias].map(toSolicitudVerificacion);
}

async function closeExpiredSolicitudCustodia(
  dependencies: VerificacionMaintenanceStoreDependencies,
  storedSolicitud: SolicitudVerificacion,
): Promise<VerificacionCleanupCounts> {
  try {
    const isCompleted = storedSolicitud.estado === EstadoSolicitudVerificacion.COMPLETADA;
    const solicitudMutation = isCompleted
      ? await dependencies.solicitudesStore.purgeSolicitudCustodia(storedSolicitud)
      : await dependencies.solicitudesStore.applySolicitudTransition({ ...storedSolicitud, evento: SolicitudVerificacionEvent.EXPIRE });
    if (solicitudMutation.tipo !== VerificacionSolicitudOutcome.APPLIED) return {};
    return { [isCompleted ? VerificacionMaintenanceCountKey.PURGED_CUSTODIAS : VerificacionMaintenanceCountKey.EXPIRED_SOLICITUDES]: 1 };
  } catch (cleanupError) {
    return countCleanupFailure(dependencies, cleanupError);
  }
}

async function applyVerificacionRetentionBatch(
  dependencies: VerificacionMaintenanceStoreDependencies,
  retentionMs: number,
  readLimit: number,
  databaseTime: Date,
): Promise<VerificacionCleanupCounts> {
  const retentionCutoff = new Date(databaseTime.getTime() - retentionMs);
  const solicitudesSelection = await runCleanupQuery(
    dependencies,
    async () =>
      (
        await dependencies.client.solicitudVerificacion.findMany({
          where: { venceEn: { lt: retentionCutoff }, estado: { notIn: [...SOLICITUD_ACTIVE_STATES] } },
          orderBy: { venceEn: "asc" },
          take: readLimit,
        })
      ).map(toSolicitudVerificacion),
    [],
  );
  const solicitudesDeletion = await runCleanupQuery(
    dependencies,
    () => deleteRetainedSolicitudesBatch(dependencies, solicitudesSelection.queryResult, retentionMs),
    0,
  );
  const unhandledEntradasSelection = await runCleanupQuery(
    dependencies,
    () =>
      dependencies.client.entradaDurableWhatsapp.count({
        where: {
          fechaCreacion: { lt: retentionCutoff },
          estado: { in: [EstadoEntradaDurable.PENDIENTE, EstadoEntradaDurable.PROCESANDO] },
        },
      }),
    0,
  );
  const entradasDeletion = await runCleanupQuery(
    dependencies,
    () => dependencies.client.$executeRaw`
      DELETE FROM chatbot.entrada_durable_whatsapp WHERE id IN (
        SELECT id FROM chatbot.entrada_durable_whatsapp WHERE fecha_creacion < ${retentionCutoff}
          AND estado IN (${EstadoEntradaDurable.COMPLETADA}, ${EstadoEntradaDurable.FALLIDA}) ORDER BY fecha_creacion LIMIT ${readLimit} FOR UPDATE SKIP LOCKED)`,
    0,
  );
  return {
    [VerificacionMaintenanceCountKey.DELETED_SOLICITUDES]: solicitudesDeletion.queryResult,
    [VerificacionMaintenanceCountKey.DELETED_ENTRADAS]: entradasDeletion.queryResult,
    [VerificacionMaintenanceCountKey.UNHANDLED_EXPIRED_ENTRADAS]: unhandledEntradasSelection.queryResult,
    [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]:
      solicitudesSelection[VerificacionMaintenanceCountKey.CLEANUP_ERRORS] +
      solicitudesDeletion[VerificacionMaintenanceCountKey.CLEANUP_ERRORS] +
      unhandledEntradasSelection[VerificacionMaintenanceCountKey.CLEANUP_ERRORS] +
      entradasDeletion[VerificacionMaintenanceCountKey.CLEANUP_ERRORS],
  };
}

function deleteRetainedSolicitudesBatch(
  dependencies: VerificacionMaintenanceStoreDependencies,
  retainedSolicitudes: SolicitudVerificacion[],
  retentionMs: number,
): Promise<number> {
  if (retainedSolicitudes.length === 0) return Promise.resolve(0);
  const retainedRowsSql = Prisma.join(
    retainedSolicitudes.map(
      (storedSolicitud) => Prisma.sql`(${storedSolicitud.id}::uuid,
      ${storedSolicitud.waId}, ${storedSolicitud.proposito}, ${storedSolicitud.generacion}, ${storedSolicitud.versionFila}, ${dependencies.hashEmisor(storedSolicitud.waId)})`,
    ),
  );
  return dependencies.client.$transaction(async (transaction) => {
    await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
    await transaction.$executeRaw`WITH retenidas(id, wa_id, proposito, generacion, version_fila, hash_emisor) AS (VALUES ${retainedRowsSql}),
        emisores AS MATERIALIZED (SELECT DISTINCT wa_id, proposito FROM retenidas ORDER BY wa_id, proposito)
        SELECT pg_advisory_xact_lock(hashtext(wa_id), hashtext(proposito)) FROM emisores`;
    await transaction.$executeRaw`WITH retenidas(id, wa_id, proposito, generacion, version_fila, hash_emisor) AS (VALUES ${retainedRowsSql})
        INSERT INTO chatbot.secuencia_verificacion(hash_emisor, proposito, ultima_generacion)
        SELECT hash_emisor, proposito, max(generacion) FROM retenidas GROUP BY hash_emisor, proposito
        ON CONFLICT (hash_emisor, proposito) DO UPDATE SET ultima_generacion = greatest(secuencia_verificacion.ultima_generacion, excluded.ultima_generacion)`;
    return transaction.$executeRaw`WITH retenidas(id, wa_id, proposito, generacion, version_fila, hash_emisor) AS (VALUES ${retainedRowsSql})
        DELETE FROM chatbot.solicitud_verificacion solicitud USING retenidas
        WHERE solicitud.id = retenidas.id AND solicitud.version_fila = retenidas.version_fila
          AND solicitud.vence_en < clock_timestamp() - ${retentionMs} * interval '1 millisecond'
          AND solicitud.estado NOT IN (${Prisma.join([...SOLICITUD_ACTIVE_STATES])})`;
  });
}

async function deleteExpiredVerificacionLimits(
  dependencies: VerificacionMaintenanceStoreDependencies,
  databaseTime: Date,
): Promise<VerificacionCleanupCounts> {
  try {
    await dependencies.client.limiteVerificacion.deleteMany({ where: { venceEn: { lt: databaseTime } } });
    return {};
  } catch (cleanupError) {
    return countCleanupFailure(dependencies, cleanupError);
  }
}

async function runCleanupQuery<TQuery>(
  dependencies: VerificacionMaintenanceStoreDependencies,
  runCleanup: () => Promise<TQuery>,
  fallbackResult: TQuery,
): Promise<{
  queryResult: TQuery;
  [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: number;
}> {
  try {
    return { queryResult: await runCleanup(), [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: 0 };
  } catch (cleanupError) {
    return { queryResult: fallbackResult, ...countCleanupFailure(dependencies, cleanupError) };
  }
}

function countCleanupFailure(
  dependencies: VerificacionMaintenanceStoreDependencies,
  cleanupError: unknown,
): {
  [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: number;
} {
  dependencies.logger.error("verificacion.cleanup_failed", {
    diagnostico: mapErrorCause(cleanupError).getDiagnostic(),
  });
  return { [VerificacionMaintenanceCountKey.CLEANUP_ERRORS]: 1 };
}

export function createPrismaVerificacionMaintenanceStore(
  dependencies: VerificacionMaintenanceStoreDependencies,
): VerificacionMaintenanceStore {
  return {
    cleanVerificacionSolicitudes: (cleanupOptions) => cleanVerificacionSolicitudes(dependencies, cleanupOptions),
  };
}
