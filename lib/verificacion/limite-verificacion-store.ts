import { VERIFICACION_CURRENT_TIME_SQL } from "@/lib/constants/verificacion/reloj-solicitud";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { VerificacionLimitErrorCode } from "@/lib/enums/verificacion/verificacion-limit-error-code";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { InvalidVerificacionLimitError } from "@/lib/errors/invalid-verificacion-limit-error";
import type {
  VerificacionLimitOutcome,
  VerificacionLimitRequest,
  VerificacionLimitStore,
  VerificacionLimitStoreDependencies,
} from "@/lib/types/verificacion/limites-verificacion.types";
import type { Prisma } from "@prisma/client";
async function reserveVerificacionAttempt(
  dependencies: VerificacionLimitStoreDependencies,
  limitInput: VerificacionLimitRequest,
): Promise<VerificacionLimitOutcome> {
  if (!Number.isSafeInteger(limitInput.limite) || limitInput.limite <= 0)
    throw new InvalidVerificacionLimitError(VerificacionLimitErrorCode.INVALID_POLICY);
  if (!Number.isSafeInteger(limitInput.ventanaMs) || limitInput.ventanaMs <= 0)
    throw new InvalidVerificacionLimitError(VerificacionLimitErrorCode.INVALID_POLICY);
  if (!limitInput.clave) throw new InvalidVerificacionLimitError(VerificacionLimitErrorCode.MISSING_KEY);
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.RESERVE_VERIFICACION_ATTEMPT,
    run: () => dependencies.client.$transaction((transaction) => reserveAttemptInTransaction(dependencies, transaction, limitInput)),
  });
}

async function reserveAttemptInTransaction(
  dependencies: VerificacionLimitStoreDependencies,
  transaction: Prisma.TransactionClient,
  limitInput: VerificacionLimitRequest,
): Promise<VerificacionLimitOutcome> {
  await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
  const keyHash = dependencies.hashEmisor(limitInput.clave);
  const [storedReservation] = await transaction.$queryRaw<
    Array<{
      venceEn: Date;
    }>
  >`
          WITH instante AS MATERIALIZED (${VERIFICACION_CURRENT_TIME_SQL})
          INSERT INTO chatbot.limite_verificacion (ambito, clave_hash, utilizados, vence_en)
          SELECT ${limitInput.ambito}, ${keyHash}, 1, actual + ${limitInput.ventanaMs} * interval '1 millisecond' FROM instante
          ON CONFLICT (ambito, clave_hash) DO UPDATE SET
            utilizados = CASE WHEN limite_verificacion.vence_en <= (SELECT actual FROM instante) THEN 1 ELSE limite_verificacion.utilizados + 1 END,
            vence_en = CASE WHEN limite_verificacion.vence_en <= (SELECT actual FROM instante)
              THEN (SELECT actual FROM instante) + ${limitInput.ventanaMs} * interval '1 millisecond' ELSE limite_verificacion.vence_en END
          WHERE limite_verificacion.vence_en <= (SELECT actual FROM instante) OR limite_verificacion.utilizados < ${limitInput.limite}
          RETURNING vence_en AS "venceEn"`;
  if (storedReservation) return { permitido: true, reintentarEn: storedReservation.venceEn };
  const exhaustedReservation = await transaction.limiteVerificacion.findUnique({
    where: { ambito_claveHash: { ambito: limitInput.ambito, claveHash: keyHash } },
    select: { venceEn: true },
  });
  if (!exhaustedReservation) throw new InvalidVerificacionLimitError(VerificacionLimitErrorCode.MISSING_RESERVATION);
  return { permitido: false, reintentarEn: exhaustedReservation.venceEn };
}

export function createPrismaLimiteVerificacionStore(dependencies: VerificacionLimitStoreDependencies): VerificacionLimitStore {
  return {
    reserveVerificacionAttempt: (limitInput) => reserveVerificacionAttempt(dependencies, limitInput),
  };
}
