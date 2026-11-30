import type { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import type { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { VerificacionLimitStore } from "@/lib/types/verificacion/limites-verificacion.types";
import type {
  NewSolicitudVerificacion,
  SolicitudVerificacion,
  SolicitudVerificacionStore,
} from "@/lib/types/verificacion/solicitud-verificacion.types";

export type VerificacionEmissionConfig = { urlPublica: string };

export type VerificacionEmissionRequest = Pick<NewSolicitudVerificacion, "waId" | "proposito" | "estadoReanudacion"> & {
  operacionId?: string;
};

export type SolicitudVerificacionReference = Pick<SolicitudVerificacion, "waId" | "proposito" | "operacionId" | "generacion"> & {
  solicitudId: string;
};

export type VerificacionEmissionResult =
  | ({
      tipo: VerificacionEmissionOutcome.ISSUED;
      venceEn: Date;
      url: string;
    } & Omit<SolicitudVerificacionReference, "waId">)
  | { tipo: VerificacionEmissionOutcome.UNAVAILABLE };

export type VerificacionWebServiceDependencies = {
  solicitudStore: SolicitudVerificacionStore;
  limitStore: Pick<VerificacionLimitStore, "reserveVerificacionAttempt">;
  getConfig(): VerificacionEmissionConfig | undefined;
  now(): Date;
  createId(): string;
  createToken(): { token: string; hash: string };
};

export type VerificacionWebService = {
  issueVerificacionLink(emissionRequest: VerificacionEmissionRequest): Promise<VerificacionEmissionResult>;
  cancelVerificacionRequest(solicitudReference: SolicitudVerificacionReference): Promise<VerificacionSolicitudOutcome>;
  purgeCompletedVerificacionCustody(solicitudReference: SolicitudVerificacionReference): Promise<VerificacionSolicitudOutcome>;
};
