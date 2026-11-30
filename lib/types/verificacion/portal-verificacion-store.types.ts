import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { SolicitudVerificacion, SolicitudVerificacionMutationOutcome } from "@/lib/types/verificacion/solicitud-verificacion.types";
import type { PrismaClient } from "@prisma/client";

export type VerificacionInicioExchange = { hashTokenInicio: string; hashSesionWeb: string };

export type PortalVerificacionStore = {
  findSolicitudByInicioHash(hashTokenInicio: string): Promise<SolicitudVerificacion | undefined>;
  findSolicitudBySesionHash(hashSesionWeb: string): Promise<SolicitudVerificacion | undefined>;
  exchangeInicioTokenForSesionWeb(exchangeRequest: VerificacionInicioExchange): Promise<SolicitudVerificacionMutationOutcome>;
};

export type PortalVerificacionStoreDependencies = { client: PrismaClient; executor: PersistenciaExecutor };
