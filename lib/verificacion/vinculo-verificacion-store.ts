import { SOLICITUD_VERIFICACION_SQL_COLUMNS } from "@/lib/constants/verificacion/columnas";
import { VERIFICACION_CURRENT_TIME_SQL } from "@/lib/constants/verificacion/reloj-solicitud";
import { SOLICITUD_BINDABLE_STATES } from "@/lib/constants/verificacion/solicitud";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { VinculoVerificacionSnapshot } from "@/lib/types/verificacion/situacion-solicitud-verificacion.types";
import type { SolicitudVerificacion, SolicitudVerificacionMutationOutcome } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type {
  VerificacionVinculoConfirmation,
  VinculoVerificacionStore,
  VinculoVerificacionStoreDependencies,
} from "@/lib/types/verificacion/vinculo-verificacion-store.types";
import { buildSolicitudEmisorLockSql } from "@/lib/verificacion/solicitud-verificacion-sql";
function confirmVinculo(
  dependencies: VinculoVerificacionStoreDependencies,
  vinculoInput: VerificacionVinculoConfirmation,
): Promise<SolicitudVerificacionMutationOutcome> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.CONFIRM_VINCULO,
    run: () => confirmVinculoWithLock(dependencies, vinculoInput),
  });
}

function classifyVinculoFailure(
  currentSolicitud: VinculoVerificacionSnapshot,
  vinculoInput: VerificacionVinculoConfirmation,
): VerificacionSolicitudOutcome {
  if (
    currentSolicitud.operacionId !== vinculoInput.operacionId ||
    currentSolicitud.generacion !== vinculoInput.generacion ||
    !currentSolicitud.nonceCoincide ||
    !currentSolicitud.esUltimaGeneracion
  )
    return VerificacionSolicitudOutcome.CONFLICT;
  if (currentSolicitud.custodiaPurgadaEn !== null) return VerificacionSolicitudOutcome.NOT_ALLOWED;
  if (!SOLICITUD_BINDABLE_STATES.has(currentSolicitud.estado)) return VerificacionSolicitudOutcome.NOT_ALLOWED;
  if (currentSolicitud.vencida) return VerificacionSolicitudOutcome.EXPIRED;
  return VerificacionSolicitudOutcome.APPLIED;
}

function confirmVinculoWithLock(
  dependencies: VinculoVerificacionStoreDependencies,
  vinculoInput: VerificacionVinculoConfirmation,
): Promise<SolicitudVerificacionMutationOutcome> {
  return dependencies.client.$transaction(async (transaction) => {
    await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
    await transaction.$executeRaw(buildSolicitudEmisorLockSql(vinculoInput.waId, vinculoInput.proposito));
    const [currentSolicitud] = await transaction.$queryRaw<VinculoVerificacionSnapshot[]>`
        WITH objetivo AS MATERIALIZED (SELECT * FROM chatbot.solicitud_verificacion
          WHERE id = ${vinculoInput.solicitudId}::uuid AND wa_id = ${vinculoInput.waId} AND proposito = ${vinculoInput.proposito} FOR UPDATE),
        instante AS MATERIALIZED (SELECT clock_timestamp()::timestamptz(3) AS actual FROM objetivo)
        SELECT ${SOLICITUD_VERIFICACION_SQL_COLUMNS}, coalesce(vence_en <= instante.actual OR vence_vinculo_en <= instante.actual
          OR credencial_vence_en <= instante.actual, true) AS vencida,
          coalesce(hash_nonce_vinculo = ${vinculoInput.hashNonceVinculo}, false) AS "nonceCoincide",
          NOT EXISTS (SELECT 1 FROM chatbot.solicitud_verificacion posterior
            WHERE posterior.wa_id = objetivo.wa_id AND posterior.proposito = objetivo.proposito AND posterior.generacion > objetivo.generacion)
            AND objetivo.generacion >= coalesce((SELECT ultima_generacion FROM chatbot.secuencia_verificacion
              WHERE hash_emisor = ${dependencies.hashEmisor(vinculoInput.waId)} AND proposito = ${vinculoInput.proposito}), objetivo.generacion)
            AS "esUltimaGeneracion"
        FROM objetivo CROSS JOIN instante`;
    if (!currentSolicitud) return { tipo: VerificacionSolicitudOutcome.NOT_FOUND };
    const outcomeType = classifyVinculoFailure(currentSolicitud, vinculoInput);
    if (outcomeType !== VerificacionSolicitudOutcome.APPLIED) return { tipo: outcomeType };
    if (currentSolicitud.estado === EstadoSolicitudVerificacion.COMPLETADA)
      return { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: currentSolicitud };
    const [completedSolicitud] = await transaction.$queryRaw<SolicitudVerificacion[]>`
        WITH instante AS MATERIALIZED (${VERIFICACION_CURRENT_TIME_SQL})
        UPDATE chatbot.solicitud_verificacion SET estado = ${EstadoSolicitudVerificacion.COMPLETADA}, completada_en = instante.actual
        FROM instante WHERE id = ${currentSolicitud.id}::uuid AND version_fila = ${currentSolicitud.versionFila}
          AND vence_en > instante.actual AND vence_vinculo_en > instante.actual AND credencial_vence_en > instante.actual
        RETURNING ${SOLICITUD_VERIFICACION_SQL_COLUMNS}`;
    return completedSolicitud
      ? { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: completedSolicitud }
      : { tipo: VerificacionSolicitudOutcome.EXPIRED };
  });
}

export function createPrismaVinculoVerificacionStore(dependencies: VinculoVerificacionStoreDependencies): VinculoVerificacionStore {
  return {
    confirmVinculo: (vinculoInput) => confirmVinculo(dependencies, vinculoInput),
  };
}
