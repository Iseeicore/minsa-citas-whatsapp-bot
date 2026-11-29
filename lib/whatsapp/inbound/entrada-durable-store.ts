import {
  ENTRADA_DURABLE_LEASE_MS,
  ENTRADA_DURABLE_MAX_ATTEMPTS,
  ENTRADA_DURABLE_MAX_EXPONENT,
  ENTRADA_DURABLE_RETRY_BASE_MS,
  ENTRADA_DURABLE_RETRY_MAX_MS,
} from "@/lib/constants/limits/entrada-durable";
import { ACTOR_SISTEMA_BOT, declararActorEn } from "@/lib/db/actor";
import { EstadoEntradaDurable } from "@/lib/enums/verificacion/catalogos/estado-entrada-durable";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { VerificacionPersistenceOperation } from "@/lib/enums/verificacion/verificacion-persistence-operation";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import type { EntradaDurableLease, EntradaDurableStore, EntradaDurableStoreDependencies } from "@/lib/types/whatsapp/entrada-durable.types";
import { Prisma } from "@prisma/client";
function hasPendingEntradas(dependencies: EntradaDurableStoreDependencies): Promise<boolean> {
  return dependencies.executor.executePersistenciaOperation({
    operation: VerificacionPersistenceOperation.HAS_PENDING_ENTRADAS,
    run: async () =>
      (await dependencies.client.entradaDurableWhatsapp.count({
        where: { estado: { in: [EstadoEntradaDurable.PENDIENTE, EstadoEntradaDurable.PROCESANDO] } },
      })) > 0,
  });
}

function runEntradaDurableTransaction<T>(
  dependencies: EntradaDurableStoreDependencies,
  operation: VerificacionPersistenceOperation,
  runTransaction: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return dependencies.executor.executePersistenciaOperation({
    operation,
    run: () =>
      dependencies.client.$transaction(async (transaction) => {
        await declararActorEn(transaction, ACTOR_SISTEMA_BOT);
        return runTransaction(transaction);
      }),
  });
}

function buildEntradaLeaseGuardSql(claimedEntrada: EntradaDurableLease): Prisma.Sql {
  return Prisma.sql`id = ${claimedEntrada.id}::uuid AND token_reclamo = ${claimedEntrada.tokenReclamo}::uuid
    AND version_reclamo = ${claimedEntrada.versionReclamo} AND estado = ${EstadoEntradaDurable.PROCESANDO} AND reclamo_vence_en > clock_timestamp()`;
}

function buildEntradaRetryDelaySql(): Prisma.Sql {
  return Prisma.sql`least(${ENTRADA_DURABLE_RETRY_MAX_MS}, ${ENTRADA_DURABLE_RETRY_BASE_MS}
    * power(2, least(intentos, ${ENTRADA_DURABLE_MAX_EXPONENT}))) * interval '1 millisecond'`;
}

function saveEntradaDurable(
  dependencies: EntradaDurableStoreDependencies,
  claimedEntrada: Parameters<EntradaDurableStore["saveEntradaDurable"]>[0],
): ReturnType<EntradaDurableStore["saveEntradaDurable"]> {
  return runEntradaDurableTransaction(dependencies, VerificacionPersistenceOperation.SAVE_ENTRADA_DURABLE, async (transaction) => {
    await transaction.$executeRaw`INSERT INTO chatbot.entrada_durable_whatsapp (id, clave_deduplicacion, clave_orden, contenido_cifrado, mensaje_meta_id)
        VALUES (${claimedEntrada.id}::uuid, ${claimedEntrada.claveDeduplicacion}, ${claimedEntrada.claveOrden}, ${claimedEntrada.contenidoCifrado}, ${claimedEntrada.mensajeMetaId})
        ON CONFLICT (clave_deduplicacion) DO NOTHING`;
  });
}

function claimNextEntradaDurable(
  dependencies: EntradaDurableStoreDependencies,
  leaseToken: Parameters<EntradaDurableStore["claimNextEntradaDurable"]>[0],
): ReturnType<EntradaDurableStore["claimNextEntradaDurable"]> {
  return runEntradaDurableTransaction(dependencies, VerificacionPersistenceOperation.CLAIM_NEXT_ENTRADA_DURABLE, async (transaction) => {
    await transaction.$executeRaw`WITH vencida AS (SELECT id FROM chatbot.entrada_durable_whatsapp
      WHERE estado = ${EstadoEntradaDurable.PROCESANDO} AND reclamo_vence_en <= clock_timestamp()
      ORDER BY reclamo_vence_en LIMIT 1 FOR UPDATE SKIP LOCKED)
      UPDATE chatbot.entrada_durable_whatsapp SET estado = ${EstadoEntradaDurable.PENDIENTE}, token_reclamo = NULL,
        disponible_en = reclamo_vence_en + ${buildEntradaRetryDelaySql()}, reclamo_vence_en = NULL
      WHERE id IN (SELECT id FROM vencida)`;
    const [claimedEntrada] = await transaction.$queryRaw<EntradaDurableLease[]>`
        WITH candidata AS (SELECT id, intentos >= ${ENTRADA_DURABLE_MAX_ATTEMPTS} AS agotada FROM chatbot.entrada_durable_whatsapp actual
          WHERE disponible_en <= clock_timestamp() AND estado = ${EstadoEntradaDurable.PENDIENTE}
            AND NOT EXISTS (SELECT 1 FROM chatbot.entrada_durable_whatsapp anterior WHERE anterior.clave_orden = actual.clave_orden
              AND anterior.estado IN (${EstadoEntradaDurable.PENDIENTE}, ${EstadoEntradaDurable.PROCESANDO})
              AND anterior.orden_recepcion < actual.orden_recepcion)
          ORDER BY orden_recepcion LIMIT 1 FOR UPDATE SKIP LOCKED)
        UPDATE chatbot.entrada_durable_whatsapp AS entrada SET estado = ${EstadoEntradaDurable.PROCESANDO}, token_reclamo = ${leaseToken}::uuid,
          version_reclamo = version_reclamo + 1, intentos = CASE WHEN candidata.agotada THEN intentos ELSE intentos + 1 END,
          reclamo_vence_en = clock_timestamp() + ${ENTRADA_DURABLE_LEASE_MS} * interval '1 millisecond'
        FROM candidata WHERE entrada.id = candidata.id RETURNING entrada.id, contenido_cifrado AS "contenidoCifrado", token_reclamo AS "tokenReclamo",
          version_reclamo AS "versionReclamo", intentos, candidata.agotada, fecha_creacion AS "fechaRecepcion"`;
    return claimedEntrada;
  });
}

function renewEntradaLease(
  dependencies: EntradaDurableStoreDependencies,
  claimedEntrada: Parameters<EntradaDurableStore["renewEntradaLease"]>[0],
): ReturnType<EntradaDurableStore["renewEntradaLease"]> {
  return runEntradaDurableTransaction(
    dependencies,
    VerificacionPersistenceOperation.RENEW_ENTRADA_LEASE,
    async (transaction) =>
      (await transaction.$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET reclamo_vence_en = clock_timestamp()
        + ${ENTRADA_DURABLE_LEASE_MS} * interval '1 millisecond' WHERE ${buildEntradaLeaseGuardSql(claimedEntrada)}`) === 1,
  );
}

function assertEntradaLeaseActive(
  dependencies: EntradaDurableStoreDependencies,
  claimedEntrada: Parameters<EntradaDurableStore["assertEntradaLeaseActive"]>[0],
): ReturnType<EntradaDurableStore["assertEntradaLeaseActive"]> {
  return runEntradaDurableTransaction(dependencies, VerificacionPersistenceOperation.ASSERT_ENTRADA_LEASE_ACTIVE, async (transaction) => {
    const activeLeases = await transaction.$queryRaw<
      Array<{
        id: string;
      }>
    >`SELECT id FROM chatbot.entrada_durable_whatsapp WHERE ${buildEntradaLeaseGuardSql(claimedEntrada)}`;
    if (activeLeases.length !== 1) throw new InvalidEntradaDurableError(EntradaDurableErrorCode.LEASE_EXPIRED);
  });
}

function completeEntradaDurable(
  dependencies: EntradaDurableStoreDependencies,
  claimedEntrada: Parameters<EntradaDurableStore["completeEntradaDurable"]>[0],
): ReturnType<EntradaDurableStore["completeEntradaDurable"]> {
  return runEntradaDurableTransaction(
    dependencies,
    VerificacionPersistenceOperation.COMPLETE_ENTRADA_DURABLE,
    async (transaction) =>
      (await transaction.$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET estado = ${EstadoEntradaDurable.COMPLETADA}, contenido_cifrado = NULL,
        completada_en = clock_timestamp(), token_reclamo = NULL, reclamo_vence_en = NULL WHERE ${buildEntradaLeaseGuardSql(claimedEntrada)}`) ===
      1,
  );
}

function retryEntradaDurable(
  dependencies: EntradaDurableStoreDependencies,
  claimedEntrada: Parameters<EntradaDurableStore["retryEntradaDurable"]>[0],
): ReturnType<EntradaDurableStore["retryEntradaDurable"]> {
  return runEntradaDurableTransaction(dependencies, VerificacionPersistenceOperation.RETRY_ENTRADA_DURABLE, async (transaction) => {
    return (
      (await transaction.$executeRaw`UPDATE chatbot.entrada_durable_whatsapp SET estado = ${EstadoEntradaDurable.PENDIENTE}, token_reclamo = NULL,
        reclamo_vence_en = NULL, disponible_en = clock_timestamp() + ${buildEntradaRetryDelaySql()} WHERE ${buildEntradaLeaseGuardSql(claimedEntrada)}
        AND intentos < ${ENTRADA_DURABLE_MAX_ATTEMPTS}`) === 1
    );
  });
}

function failEntradaDurable(dependencies: EntradaDurableStoreDependencies, claimedEntrada: EntradaDurableLease): Promise<boolean> {
  return runEntradaDurableTransaction(dependencies, VerificacionPersistenceOperation.FAIL_ENTRADA_DURABLE, async (transaction) => {
    const [appliedClose] = await transaction.$queryRaw<
      Array<{
        aplicada: boolean;
      }>
    >`WITH fallida AS (
      UPDATE chatbot.entrada_durable_whatsapp SET estado = ${EstadoEntradaDurable.FALLIDA}, contenido_cifrado = NULL,
        fallida_en = clock_timestamp(), token_reclamo = NULL, reclamo_vence_en = NULL WHERE ${buildEntradaLeaseGuardSql(claimedEntrada)}
        AND intentos >= ${ENTRADA_DURABLE_MAX_ATTEMPTS} RETURNING mensaje_meta_id
      ), mensaje_atendido AS (
        UPDATE chatbot.mensaje SET procesado_en = clock_timestamp() WHERE entrada_durable AND procesado_en IS NULL
          AND wa_message_id IN (SELECT mensaje_meta_id FROM fallida WHERE mensaje_meta_id IS NOT NULL)
      ) SELECT EXISTS(SELECT 1 FROM fallida) AS aplicada`;
    return appliedClose.aplicada;
  });
}

export function createPrismaEntradaDurableStore(dependencies: EntradaDurableStoreDependencies): EntradaDurableStore {
  return {
    hasPendingEntradas: () => hasPendingEntradas(dependencies),
    saveEntradaDurable: (claimedEntrada) => saveEntradaDurable(dependencies, claimedEntrada),
    claimNextEntradaDurable: (leaseToken) => claimNextEntradaDurable(dependencies, leaseToken),
    renewEntradaLease: (claimedEntrada) => renewEntradaLease(dependencies, claimedEntrada),
    assertEntradaLeaseActive: (claimedEntrada) => assertEntradaLeaseActive(dependencies, claimedEntrada),
    completeEntradaDurable: (claimedEntrada) => completeEntradaDurable(dependencies, claimedEntrada),
    retryEntradaDurable: (claimedEntrada) => retryEntradaDurable(dependencies, claimedEntrada),
    failEntradaDurable: (claimedEntrada) => failEntradaDurable(dependencies, claimedEntrada),
  };
}
