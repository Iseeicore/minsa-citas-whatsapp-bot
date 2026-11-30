import { SOLICITUD_VERIFICACION_SQL_COLUMNS } from "@/lib/constants/verificacion/columnas";
import { SOLICITUD_LOCKED_TIME_SQL } from "@/lib/constants/verificacion/reloj-solicitud";
import { SOLICITUD_ACTIVE_STATES } from "@/lib/constants/verificacion/solicitud";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type {
  PortalVerificacionStore,
  PortalVerificacionStoreDependencies,
  VerificacionInicioExchange,
} from "@/lib/types/verificacion/portal-verificacion-store.types";
import type { SolicitudVerificacion, SolicitudVerificacionMutationOutcome } from "@/lib/types/verificacion/solicitud-verificacion.types";
import { toSolicitudVerificacion } from "@/lib/verificacion/solicitud-verificacion-dto";
import { Prisma } from "@prisma/client";
function findSolicitudByInicioHash(
  dependencies: PortalVerificacionStoreDependencies,
  inicioHash: string,
): Promise<SolicitudVerificacion | undefined> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.FIND_SOLICITUD_BY_INICIO_HASH,
    run: async () => {
      const solicitudRow = await dependencies.client.solicitudVerificacion.findUnique({ where: { hashTokenInicio: inicioHash } });
      return solicitudRow ? toSolicitudVerificacion(solicitudRow) : undefined;
    },
  });
}

function findSolicitudBySesionHash(
  dependencies: PortalVerificacionStoreDependencies,
  sesionHash: string,
): Promise<SolicitudVerificacion | undefined> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.FIND_SOLICITUD_BY_SESION_HASH,
    run: async () => {
      const solicitudRow = await dependencies.client.solicitudVerificacion.findUnique({ where: { hashSesionWeb: sesionHash } });
      return solicitudRow ? toSolicitudVerificacion(solicitudRow) : undefined;
    },
  });
}

function exchangeInicioTokenForSesionWeb(
  dependencies: PortalVerificacionStoreDependencies,
  exchangeInput: VerificacionInicioExchange,
): Promise<SolicitudVerificacionMutationOutcome> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.EXCHANGE_INICIO_TOKEN,
    run: () =>
      dependencies.client.$transaction(async (transaction) => {
        await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
        const [exchangedSolicitud] = await transaction.$queryRaw<SolicitudVerificacion[]>`
          WITH objetivo AS MATERIALIZED (SELECT id AS solicitud_id FROM chatbot.solicitud_verificacion
            WHERE hash_token_inicio = ${exchangeInput.hashTokenInicio} FOR UPDATE),
          instante AS MATERIALIZED (${SOLICITUD_LOCKED_TIME_SQL})
          UPDATE chatbot.solicitud_verificacion SET hash_sesion_web = ${exchangeInput.hashSesionWeb}, sesion_web_creada_en = instante.actual
          FROM instante WHERE id = instante.solicitud_id AND hash_sesion_web IS NULL AND vence_en > instante.actual
            AND estado IN (${Prisma.join([...SOLICITUD_ACTIVE_STATES])}) RETURNING ${SOLICITUD_VERIFICACION_SQL_COLUMNS}`;
        if (exchangedSolicitud) return { tipo: VerificacionSolicitudOutcome.APPLIED, solicitud: exchangedSolicitud };
        const [currentSnapshot] = await transaction.$queryRaw<
          Array<{
            estado: SolicitudVerificacion["estado"];
            estaVencida: boolean;
          }>
        >`
          SELECT estado, vence_en <= clock_timestamp()::timestamptz(3) AS "estaVencida"
          FROM chatbot.solicitud_verificacion WHERE hash_token_inicio = ${exchangeInput.hashTokenInicio}`;
        if (!currentSnapshot) return { tipo: VerificacionSolicitudOutcome.NOT_FOUND };
        if (!SOLICITUD_ACTIVE_STATES.has(currentSnapshot.estado)) return { tipo: VerificacionSolicitudOutcome.NOT_ALLOWED };
        return { tipo: currentSnapshot.estaVencida ? VerificacionSolicitudOutcome.EXPIRED : VerificacionSolicitudOutcome.CONFLICT };
      }),
  });
}

export function createPrismaPortalVerificacionStore(dependencies: PortalVerificacionStoreDependencies): PortalVerificacionStore {
  return {
    findSolicitudByInicioHash: (inicioHash) => findSolicitudByInicioHash(dependencies, inicioHash),
    findSolicitudBySesionHash: (sesionHash) => findSolicitudBySesionHash(dependencies, sesionHash),
    exchangeInicioTokenForSesionWeb: (exchangeInput) => exchangeInicioTokenForSesionWeb(dependencies, exchangeInput),
  };
}
