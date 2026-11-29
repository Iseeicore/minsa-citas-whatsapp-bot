import {
  ENTRADA_DURABLE_MAX_ATTEMPTS,
  ENTRADA_DURABLE_PROCESSING_MS,
  ENTRADA_DURABLE_RENEWAL_MS,
} from "@/lib/constants/limits/entrada-durable";
import { mapErrorCause } from "@/lib/db/error-cause";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import { getHttpSignal, withHttpSignal } from "@/lib/http/request-context";
import type {
  EntradaDurableLease,
  EntradaDurableService,
  EntradaDurableServiceDependencies,
} from "@/lib/types/whatsapp/entrada-durable.types";
import { withEntradaDurableContext } from "@/lib/whatsapp/inbound/entrada-durable-context";
import { entradaDurableValueSchema } from "@/lib/whatsapp/inbound/entrada-durable-dto";
import type { WhatsAppValue } from "@/lib/whatsapp/webhook/payload";

function findEntradaOrderingKey(whatsappValue: WhatsAppValue, deduplicationKey: string): string {
  const messageSender = whatsappValue.messages?.[0]?.from_user_id;
  const updatedSender = whatsappValue.user_id_update?.[0]?.user_id?.current;
  return messageSender ?? updatedSender ?? deduplicationKey;
}

async function saveEntradaDurable(
  dependencies: EntradaDurableServiceDependencies,
  whatsappValue: WhatsAppValue,
  deduplicationKey: string,
): Promise<void> {
  const entradaId = dependencies.createId();
  await dependencies.store.saveEntradaDurable({
    id: entradaId,
    claveDeduplicacion: dependencies.hashEmisor(deduplicationKey),
    claveOrden: dependencies.hashEmisor(findEntradaOrderingKey(whatsappValue, deduplicationKey)),
    mensajeMetaId: whatsappValue.messages?.[0]?.id ?? null,
    contenidoCifrado: dependencies.custodia.encryptDatoProtegido(JSON.stringify(whatsappValue), {
      solicitudId: entradaId,
      tipo: VerificacionProtectedDatoKind.WHATSAPP_ENTRADA,
    }),
  });
}

async function processNextEntradaDurable(dependencies: EntradaDurableServiceDependencies): Promise<boolean> {
  getHttpSignal()?.throwIfAborted();
  let claimedEntrada: EntradaDurableLease | undefined;
  try {
    claimedEntrada = await dependencies.store.claimNextEntradaDurable(dependencies.createId());
  } catch (claimError) {
    throw new InvalidEntradaDurableError(EntradaDurableErrorCode.CLAIM_FAILED, mapErrorCause(claimError));
  }
  if (!claimedEntrada) return false;
  const processingDeadline = dependencies.createDeadlineSignal(ENTRADA_DURABLE_PROCESSING_MS);
  const parentSignal = getHttpSignal();
  const processingSignal = parentSignal ? AbortSignal.any([parentSignal, processingDeadline]) : processingDeadline;
  const stopRenewal = startEntradaLeaseRenewal(dependencies, claimedEntrada, processingSignal);
  let whatsappValue: WhatsAppValue | undefined;
  try {
    const currentLease = claimedEntrada;
    await awaitOperationBeforeDeadline(processingSignal, () => dependencies.store.assertEntradaLeaseActive(currentLease));
    whatsappValue = decodeEntradaWhatsappValue(dependencies, claimedEntrada);
    if (claimedEntrada.agotada) throw new InvalidEntradaDurableError(EntradaDurableErrorCode.PROCESSING_FAILED);
    await processAndCompleteEntradaDurable(dependencies, claimedEntrada, whatsappValue, processingSignal);
    return true;
  } catch (processingError) {
    try {
      await recordEntradaProcessingFailure(dependencies, claimedEntrada, whatsappValue, processingError);
    } catch (closeError) {
      dependencies.logger.error("entrada_durable.closure_failed", {
        entradaId: claimedEntrada.id,
        diagnostico: mapErrorCause(closeError).getDiagnostic(),
      });
    }
    throw processingError;
  } finally {
    stopRenewal();
  }
}

async function processAndCompleteEntradaDurable(
  dependencies: EntradaDurableServiceDependencies,
  claimedEntrada: EntradaDurableLease,
  whatsappValue: WhatsAppValue,
  processingSignal: AbortSignal,
): Promise<void> {
  processingSignal.throwIfAborted();
  const assertLeaseActive = () => {
    processingSignal.throwIfAborted();
    return dependencies.store.assertEntradaLeaseActive(claimedEntrada);
  };
  const processWhatsappValue = () => dependencies.processWhatsappValue(whatsappValue);
  const processWithLease = () => withEntradaDurableContext(assertLeaseActive, processWhatsappValue, claimedEntrada.fechaRecepcion);
  await withHttpSignal(processingSignal, () => awaitOperationBeforeDeadline(processingSignal, processWithLease));
  processingSignal.throwIfAborted();
  const isCompleted = await awaitOperationBeforeDeadline(processingSignal, () => dependencies.store.completeEntradaDurable(claimedEntrada));
  if (!isCompleted) throw new InvalidEntradaDurableError(EntradaDurableErrorCode.LEASE_EXPIRED);
  dependencies.logger.info("entrada_durable.completada", { entradaId: claimedEntrada.id, intentos: claimedEntrada.intentos });
}

function decodeEntradaWhatsappValue(dependencies: EntradaDurableServiceDependencies, claimedEntrada: EntradaDurableLease): WhatsAppValue {
  const decryptedContent = dependencies.custodia.decryptDatoProtegido(claimedEntrada.contenidoCifrado, {
    solicitudId: claimedEntrada.id,
    tipo: VerificacionProtectedDatoKind.WHATSAPP_ENTRADA,
  });
  let parsedContent: unknown;
  try {
    parsedContent = JSON.parse(decryptedContent);
  } catch (formatError) {
    if (!(formatError instanceof SyntaxError)) throw formatError;
    throw new InvalidEntradaDurableError(EntradaDurableErrorCode.INVALID_VALUE, mapErrorCause(formatError));
  }
  const contentValidation = entradaDurableValueSchema.safeParse(parsedContent);
  if (!contentValidation.success) throw new InvalidEntradaDurableError(EntradaDurableErrorCode.INVALID_VALUE);
  return contentValidation.data;
}

function startEntradaLeaseRenewal(
  dependencies: EntradaDurableServiceDependencies,
  claimedEntrada: EntradaDurableLease,
  processingSignal: AbortSignal,
): () => void {
  const renewalInterval = setInterval(() => {
    void dependencies.store.renewEntradaLease(claimedEntrada).catch((renewalError) => {
      dependencies.logger.error("entrada_durable.renewal_failed", {
        entradaId: claimedEntrada.id,
        version: claimedEntrada.versionReclamo,
        diagnostico: mapErrorCause(renewalError).getDiagnostic(),
      });
    });
  }, ENTRADA_DURABLE_RENEWAL_MS);
  renewalInterval.unref?.();
  const stopInterval = () => clearInterval(renewalInterval);
  processingSignal.addEventListener("abort", stopInterval, { once: true });
  if (processingSignal.aborted) stopInterval();
  return () => {
    stopInterval();
    processingSignal.removeEventListener("abort", stopInterval);
  };
}

function awaitOperationBeforeDeadline<T>(processingSignal: AbortSignal, runOperation: () => Promise<T>): Promise<T> {
  processingSignal.throwIfAborted();
  return new Promise<T>((resolveOperation, rejectOperation) => {
    const abortWait = () => rejectOperation(processingSignal.reason);
    processingSignal.addEventListener("abort", abortWait, { once: true });
    void Promise.resolve()
      .then(() => {
        processingSignal.throwIfAborted();
        return runOperation();
      })
      .then(resolveOperation, rejectOperation)
      .finally(() => processingSignal.removeEventListener("abort", abortWait));
  });
}

async function recordEntradaProcessingFailure(
  dependencies: EntradaDurableServiceDependencies,
  claimedEntrada: EntradaDurableLease,
  whatsappValue: WhatsAppValue | undefined,
  processingError: unknown,
): Promise<void> {
  const isFinalFailure = claimedEntrada.intentos >= ENTRADA_DURABLE_MAX_ATTEMPTS;
  dependencies.logger.error("entrada_durable.processing_failed", {
    entradaId: claimedEntrada.id,
    intento: claimedEntrada.intentos,
    diagnostico: mapErrorCause(processingError).getDiagnostic(),
  });
  const isApplied = isFinalFailure
    ? await dependencies.store.failEntradaDurable(claimedEntrada)
    : await dependencies.store.retryEntradaDurable(claimedEntrada);
  if (!isFinalFailure || !isApplied) return;
  dependencies.logger.error("entrada_durable.entry_failed", { entradaId: claimedEntrada.id, intento: claimedEntrada.intentos });
  if (whatsappValue)
    await dependencies.notifyFailure(whatsappValue, new InvalidEntradaDurableError(EntradaDurableErrorCode.PROCESSING_FAILED));
}

export function createEntradaDurableService(dependencies: EntradaDurableServiceDependencies): EntradaDurableService {
  return {
    saveEntradaDurable: (whatsappValue, deduplicationKey) => saveEntradaDurable(dependencies, whatsappValue, deduplicationKey),
    processNextEntradaDurable: () => processNextEntradaDurable(dependencies),
  };
}
