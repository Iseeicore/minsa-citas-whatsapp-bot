import { VERIFICACION_LINK_TTL_MS, VERIFICACION_VINCULO_MAX_ATTEMPTS } from "@/lib/constants/limits/verificacion";
import { VERIFICACION_VINCULO_REJECTION_CODES } from "@/lib/constants/verificacion/vinculo";
import { DniVerificadoStatus } from "@/lib/enums/cita/dni-verificado-status";
import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { PersistenciaOperationError } from "@/lib/errors/persistencia-operation-error";
import type { VerificacionCustody } from "@/lib/types/verificacion/verificacion-crypto.types";
import type { SolicitudVerificacion } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type {
  VerificacionVinculoRequest,
  VerificacionVinculoResult,
  VinculoVerificacionService,
  VinculoVerificacionServiceDependencies,
} from "@/lib/types/verificacion/vinculo-verificacion-service.types";
import { saveDniVerificado } from "@/lib/usuario/dni-verificado";

async function recoverCompletedSolicitudIdentidad(
  dependencies: VinculoVerificacionServiceDependencies,
  solicitud: SolicitudVerificacion,
  custody: Pick<VerificacionCustody, "decryptDatoProtegido">,
  waId: string,
): Promise<VerificacionVinculoResult> {
  if (
    solicitud.estado !== EstadoSolicitudVerificacion.COMPLETADA ||
    solicitud.custodiaPurgadaEn ||
    !solicitud.documentoCifrado ||
    !solicitud.bearerCifrado
  )
    return { tipo: VerificacionVinculoOutcome.REJECTED };
  const documento = custody.decryptDatoProtegido(solicitud.documentoCifrado, {
    solicitudId: solicitud.id,
    tipo: VerificacionProtectedDatoKind.DOCUMENTO,
  });
  const bearer = custody.decryptDatoProtegido(solicitud.bearerCifrado, {
    solicitudId: solicitud.id,
    tipo: VerificacionProtectedDatoKind.BEARER,
  });
  const dniSaveStatus = await saveDniVerificado(waId, documento, dependencies.dniStore);
  if (dniSaveStatus === DniVerificadoStatus.FAILED) return { tipo: VerificacionVinculoOutcome.UNAVAILABLE };
  return { tipo: VerificacionVinculoOutcome.BOUND, documento, bearer };
}

async function consumeVinculoAndRecoverIdentidad(
  dependencies: VinculoVerificacionServiceDependencies,
  vinculoRequest: VerificacionVinculoRequest,
): Promise<VerificacionVinculoResult> {
  const custody = dependencies.getCustody();
  if (!custody) return { tipo: VerificacionVinculoOutcome.UNAVAILABLE };
  const { nonce, ...solicitudReference } = vinculoRequest;
  const hashNonceVinculo = dependencies.hashToken(nonce);
  const reservation = await dependencies.limitStore.reserveVerificacionAttempt({
    ambito: AmbitoLimiteVerificacion.VINCULACION,
    clave: vinculoRequest.waId,
    limite: VERIFICACION_VINCULO_MAX_ATTEMPTS,
    ventanaMs: VERIFICACION_LINK_TTL_MS,
  });
  if (!reservation.permitido) return { tipo: VerificacionVinculoOutcome.UNAVAILABLE };
  const vinculoOutcome = await dependencies.vinculoStore.confirmVinculo({ ...solicitudReference, hashNonceVinculo });
  if (vinculoOutcome.tipo !== VerificacionSolicitudOutcome.APPLIED) return { tipo: VerificacionVinculoOutcome.REJECTED };
  return recoverCompletedSolicitudIdentidad(dependencies, vinculoOutcome.solicitud, custody, vinculoRequest.waId);
}

async function confirmVinculoVerificacion(
  dependencies: VinculoVerificacionServiceDependencies,
  vinculoRequest: VerificacionVinculoRequest,
): Promise<VerificacionVinculoResult> {
  try {
    return await consumeVinculoAndRecoverIdentidad(dependencies, vinculoRequest);
  } catch (error) {
    if (error instanceof InvalidVerificacionCryptoError && VERIFICACION_VINCULO_REJECTION_CODES.has(error.code))
      return { tipo: VerificacionVinculoOutcome.REJECTED };
    if (error instanceof PersistenciaOperationError) return { tipo: VerificacionVinculoOutcome.UNAVAILABLE };
    throw error;
  }
}

export function createVinculoVerificacionService(dependencies: VinculoVerificacionServiceDependencies): VinculoVerificacionService {
  return {
    confirmVinculoVerificacion: (vinculoRequest: VerificacionVinculoRequest) => confirmVinculoVerificacion(dependencies, vinculoRequest),
  };
}
