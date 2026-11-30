import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { DireccionMensajeId } from "@/lib/enums/direccion-mensaje-id";
import { VerificacionMaintenanceCountKey } from "@/lib/enums/verificacion/verificacion-maintenance-count-key";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { InvalidVerificacionQueryResultError } from "@/lib/errors/invalid-verificacion-query-result-error";
import { redactString } from "@/lib/observability/mask";
import type {
  EnmascaradoMensajesStore,
  EnmascaradoMensajesStoreDependencies,
  HistoricalVerificacionMensaje,
  VerificacionMaskProgress,
  VerificacionMaskSummary,
} from "@/lib/types/verificacion/verificacion-maintenance.types";
import { redactVerificacionTokens, redactWrittenCodigo } from "@/lib/utils/privacidad-verificacion";
import { Prisma } from "@prisma/client";
function maskHistoricalMensajes(dependencies: EnmascaradoMensajesStoreDependencies, readLimit: number): Promise<VerificacionMaskSummary> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.MASK_HISTORICAL_MENSAJES,
    run: () => dependencies.client.$transaction((transaction) => maskMensajesInTransaction(dependencies, transaction, readLimit)),
  });
}

async function maskMensajesInTransaction(
  dependencies: EnmascaradoMensajesStoreDependencies,
  transaction: Prisma.TransactionClient,
  readLimit: number,
): Promise<VerificacionMaskSummary> {
  await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
  await transaction.$executeRaw`INSERT INTO chatbot.progreso_enmascarado_mensaje (id, corte_en)
          VALUES (${dependencies.processId}, clock_timestamp()) ON CONFLICT (id) DO NOTHING`;
  const [currentProgress] = await transaction.$queryRaw<VerificacionMaskProgress[]>`
          SELECT corte_en AS "corteEn", ultima_fecha AS "ultimaFecha", ultimo_id AS "ultimoId", completado_en AS "completadoEn"
          FROM chatbot.progreso_enmascarado_mensaje WHERE id = ${dependencies.processId} FOR UPDATE`;
  if (!currentProgress) throw new InvalidVerificacionQueryResultError();
  if (currentProgress.completadoEn) return { [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: 0, historicoCompletado: true };
  const historicalMensajes = await transaction.mensaje.findMany({
    where: createHistoricalMensajesFilter(currentProgress),
    orderBy: [{ fechaCreacion: "asc" }, { id: "asc" }],
    take: readLimit,
    select: { id: true, contenido: true, fechaCreacion: true },
  });
  const maskedMensajesCount = await maskMensajeBatch(transaction, historicalMensajes);
  const lastMensaje = historicalMensajes.at(-1);
  await transaction.$executeRaw`UPDATE chatbot.progreso_enmascarado_mensaje
          SET ultima_fecha = ${lastMensaje?.fechaCreacion ?? currentProgress.ultimaFecha}, ultimo_id = ${lastMensaje?.id ?? currentProgress.ultimoId}::uuid,
            completado_en = CASE WHEN ${historicalMensajes.length < readLimit} THEN clock_timestamp() ELSE NULL END
          WHERE id = ${dependencies.processId}`;
  return {
    [VerificacionMaintenanceCountKey.MASKED_MENSAJES]: maskedMensajesCount,
    historicoCompletado: historicalMensajes.length < readLimit,
  };
}

function createHistoricalMensajesFilter(progress: VerificacionMaskProgress): Prisma.MensajeWhereInput {
  const where: Prisma.MensajeWhereInput = {
    direccionMensajeId: DireccionMensajeId.ENTRANTE,
    procesadoEn: { not: null },
    fechaCreacion: { lte: progress.corteEn },
  };
  if (progress.ultimaFecha !== null && progress.ultimoId !== null)
    where.OR = [{ fechaCreacion: { gt: progress.ultimaFecha } }, { fechaCreacion: progress.ultimaFecha, id: { gt: progress.ultimoId } }];
  return where;
}

function maskMensajeBatch(transaction: Prisma.TransactionClient, historicalMensajes: HistoricalVerificacionMensaje[]): Promise<number> {
  const contentChanges = historicalMensajes.flatMap((historicalMensaje) => {
    if (historicalMensaje.contenido === null) return [];
    const maskedContent = redactWrittenCodigo(redactVerificacionTokens(redactString(historicalMensaje.contenido)), undefined);
    if (maskedContent === historicalMensaje.contenido) return [];
    return [Prisma.sql`(${historicalMensaje.id}::uuid, ${historicalMensaje.contenido}, ${maskedContent})`];
  });
  if (contentChanges.length === 0) return Promise.resolve(0);
  return transaction.$executeRaw`UPDATE chatbot.mensaje AS mensaje SET contenido = cambios.contenido_nuevo
      FROM (VALUES ${Prisma.join(contentChanges)}) AS cambios(id, contenido_anterior, contenido_nuevo)
      WHERE mensaje.id = cambios.id AND mensaje.contenido = cambios.contenido_anterior`;
}

export function createPrismaEnmascaradoMensajesStore(dependencies: EnmascaradoMensajesStoreDependencies): EnmascaradoMensajesStore {
  return {
    maskHistoricalMensajes: (readLimit) => maskHistoricalMensajes(dependencies, readLimit),
  };
}
