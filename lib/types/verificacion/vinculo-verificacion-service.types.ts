import type { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import type { DniVerificadoStore } from "@/lib/types/dni-verificado.types";
import type { VerificacionCustody } from "@/lib/types/verificacion/verificacion-crypto.types";
import type { VerificacionLimitStore } from "@/lib/types/verificacion/limites-verificacion.types";
import type { VerificacionVinculoConfirmation, VinculoVerificacionStore } from "@/lib/types/verificacion/vinculo-verificacion-store.types";

export type VerificacionVinculoRequest = Omit<VerificacionVinculoConfirmation, "hashNonceVinculo"> & { nonce: string };

export type VerificacionVinculoResult =
  | { tipo: VerificacionVinculoOutcome.BOUND; documento: string; bearer: string }
  | { tipo: VerificacionVinculoOutcome.REJECTED | VerificacionVinculoOutcome.UNAVAILABLE };

export type VinculoVerificacionServiceDependencies = {
  vinculoStore: VinculoVerificacionStore;
  dniStore: DniVerificadoStore;
  limitStore: Pick<VerificacionLimitStore, "reserveVerificacionAttempt">;
  getCustody(): Pick<VerificacionCustody, "decryptDatoProtegido"> | undefined;
  hashToken(tokenSeguro: string): string;
};

export type VinculoVerificacionService = {
  confirmVinculoVerificacion(vinculoRequest: VerificacionVinculoRequest): Promise<VerificacionVinculoResult>;
};
