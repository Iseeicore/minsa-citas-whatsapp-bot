import type { Session } from "@/lib/fsm/core/types";
import type { SolicitudVerificacionReference, VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";

interface WhatsappVerificacionCustody {
  captureSolicitudBeforeVinculo(sender: string, state: string, text?: string): Promise<SolicitudVerificacionReference | undefined>;
  purgeCustodiaAfterCheckpoint(reference: SolicitudVerificacionReference | undefined): Promise<void>;
}

export type WhatsappVerificationOptions = {
  now(): number;
  custody?: WhatsappVerificacionCustody;
};

export type WhatsappAnswerOptions = {
  mediaIds?: string[];
  custody?: WhatsappVerificacionCustody;
};

export type CustodiaVerificacionWhatsappDependencies = {
  getSession(sender: string): Promise<Session>;
  assertDurableEntry(): Promise<void>;
  purgeCompletedVerificacionCustody: VerificacionWebService["purgeCompletedVerificacionCustody"];
};
