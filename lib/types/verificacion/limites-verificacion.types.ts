import type { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { PrismaClient } from "@prisma/client";

export type VerificacionLimitRequest = {
  ambito: AmbitoLimiteVerificacion;
  clave: string;
  limite: number;
  ventanaMs: number;
};

export type VerificacionLimitOutcome = { permitido: boolean; reintentarEn: Date };

export type VerificacionLimitStore = {
  reserveVerificacionAttempt(reservaSolicitada: VerificacionLimitRequest): Promise<VerificacionLimitOutcome>;
};

export type VerificacionLimitStoreDependencies = {
  client: PrismaClient;
  hashEmisor: VerificacionHashGenerator;
  executor: PersistenciaExecutor;
};
