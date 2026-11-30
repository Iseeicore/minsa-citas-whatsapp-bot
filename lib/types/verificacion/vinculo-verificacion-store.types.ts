import type { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { SolicitudVerificacionMutationOutcome } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type { PrismaClient } from "@prisma/client";

export type VerificacionVinculoConfirmation = {
  solicitudId: string;
  waId: string;
  proposito: PropositoVerificacion;
  operacionId: string;
  generacion: number;
  hashNonceVinculo: string;
};

export type VinculoVerificacionStore = {
  confirmVinculo(vinculoRequest: VerificacionVinculoConfirmation): Promise<SolicitudVerificacionMutationOutcome>;
};

export type VinculoVerificacionStoreDependencies = {
  client: PrismaClient;
  hashEmisor: VerificacionHashGenerator;
  executor: PersistenciaExecutor;
};
