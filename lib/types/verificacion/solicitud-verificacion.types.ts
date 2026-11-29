import type { SessionState } from "@/lib/enums/session-state";
import type { TipoDocumento } from "@/lib/enums/tipo-documento";
import type { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import type { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import type { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import type { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
import type { VerificacionHashGenerator } from "@/lib/types/verificacion/huella-verificacion.types";
import type { PrismaClient } from "@prisma/client";

export type SolicitudVerificacion = {
  id: string;
  waId: string;
  proposito: PropositoVerificacion;
  operacionId: string;
  generacion: number;
  versionFila: number;
  estado: EstadoSolicitudVerificacion;
  estadoReanudacion: SessionState;
  hashTokenInicio: string;
  hashSesionWeb: string | null;
  sesionWebCreadaEn: Date | null;
  nonceVinculoCifrado: string | null;
  hashNonceVinculo: string | null;
  venceVinculoEn: Date | null;
  twofaId: string | null;
  tipoDocumento: TipoDocumento | null;
  documentoCifrado: string | null;
  bearerCifrado: string | null;
  credencialVenceEn: Date | null;
  intentosDocumento: number;
  intentosCodigo: number;
  reenviosCodigo: number;
  intentosVinculo: number;
  venceEn: Date;
  completadaEn: Date | null;
  custodiaPurgadaEn: Date | null;
  fechaCreacion: Date;
  fechaModificacion: Date;
  usuarioCreacion: string;
  usuarioModificacion: string;
};

export type NewSolicitudVerificacion = Pick<
  SolicitudVerificacion,
  "id" | "waId" | "proposito" | "operacionId" | "estadoReanudacion" | "hashTokenInicio" | "venceEn"
>;

export type SolicitudVerificacionChanges = Partial<
  Pick<
    SolicitudVerificacion,
    | "hashNonceVinculo"
    | "nonceVinculoCifrado"
    | "venceVinculoEn"
    | "twofaId"
    | "tipoDocumento"
    | "documentoCifrado"
    | "bearerCifrado"
    | "credencialVenceEn"
    | "intentosDocumento"
    | "intentosCodigo"
    | "reenviosCodigo"
    | "intentosVinculo"
  >
>;

export type SolicitudVerificacionTransition = Pick<
  SolicitudVerificacion,
  "id" | "waId" | "proposito" | "operacionId" | "generacion" | "versionFila" | "estado"
> & {
  evento: SolicitudVerificacionEvent;
  cambios?: SolicitudVerificacionChanges;
};

export type SolicitudVerificacionCustodiaPurge = Pick<
  SolicitudVerificacion,
  "id" | "waId" | "proposito" | "operacionId" | "generacion" | "versionFila"
>;

export type SolicitudVerificacionMutationOutcome =
  | { tipo: VerificacionSolicitudOutcome.APPLIED; solicitud: SolicitudVerificacion }
  | { tipo: Exclude<VerificacionSolicitudOutcome, VerificacionSolicitudOutcome.APPLIED> };

export type SolicitudVerificacionStore = {
  createSolicitudVerificacion(newSolicitud: NewSolicitudVerificacion): Promise<SolicitudVerificacion>;
  findSolicitudById(solicitudId: string): Promise<SolicitudVerificacion | undefined>;
  applySolicitudTransition(requestedTransition: SolicitudVerificacionTransition): Promise<SolicitudVerificacionMutationOutcome>;
  purgeSolicitudCustodia(requestedCustody: SolicitudVerificacionCustodiaPurge): Promise<SolicitudVerificacionMutationOutcome>;
};

export type SolicitudVerificacionStoreDependencies = {
  client: PrismaClient;
  hashEmisor: VerificacionHashGenerator;
  executor: PersistenciaExecutor;
};
