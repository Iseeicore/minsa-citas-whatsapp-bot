import type { TipoDocumento } from "@/lib/enums/tipo-documento";
import type { ValidateUserResult, VerifyCodeResult } from "@/lib/integrations/minsa/types";
import type { VerificacionCustody } from "@/lib/types/verificacion/verificacion-crypto.types";
import type { NumeroWhatsappStore } from "@/lib/types/verificacion/numero-whatsapp.types";
import type { PortalVerificacionStore } from "@/lib/types/verificacion/portal-verificacion-store.types";
import type { PortalDocumentoInput, PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import type { SolicitudVerificacion, SolicitudVerificacionStore } from "@/lib/types/verificacion/solicitud-verificacion.types";

export type { PortalDocumentoInput, PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";

export type PortalVerificacionConfig = {
  origen: string;
  clave: Buffer;
  telefonoWhatsapp: string;
  cookieSegura: boolean;
  urlRegistro?: string;
};

export type PortalSesionExchange = { vista: PortalVerificacionView; tokenSesion: string; venceEn: Date };

export interface PortalVerificacionService {
  exchangeInicioTokenForSesion(tokenInicio: string, tokenSesion?: string): Promise<PortalSesionExchange>;
  getSesionVista(tokenSesion: string): Promise<PortalVerificacionView>;
  submitDocumentoForCodigo(tokenSesion: string, documento: PortalDocumentoInput): Promise<PortalVerificacionView>;
  verifyCodigoIdentidad(tokenSesion: string, codigo: string): Promise<PortalVerificacionView>;
  resendCodigoIdentidad(tokenSesion: string): Promise<PortalVerificacionView>;
  cancelSolicitudBySesion(tokenSesion: string): Promise<PortalVerificacionView>;
}

export interface RetornoPortalService {
  createRetornoForChatBinding(
    solicitud: SolicitudVerificacion,
  ): Promise<Pick<PortalVerificacionView, "urlWhatsapp" | "numeroWhatsappEnmascarado">>;
}

export type PortalVerificacionServiceDeps = {
  solicitudStore: SolicitudVerificacionStore;
  portalStore: PortalVerificacionStore;
  custody: VerificacionCustody;
  config: PortalVerificacionConfig;
  isEnabled(): boolean;
  now(): Date;
  generateSecureToken(): { token: string; hash: string };
  validateDocumento(numeroDocumento: string, tipoDocumento: TipoDocumento): Promise<ValidateUserResult>;
  verifyCodigo(twofaId: string, codigo: string): Promise<VerifyCodeResult>;
  retornoService: RetornoPortalService;
  crypto: Pick<VerificacionCryptoProvider, "hashVerificacionToken" | "createSesionCsrf">;
};

export type RetornoPortalServiceDeps = {
  custody: Pick<VerificacionCustody, "decryptDatoProtegido">;
  crypto: Pick<VerificacionCryptoProvider, "hashVerificacionToken">;
  numeroWhatsappStore: NumeroWhatsappStore;
  config: Pick<PortalVerificacionConfig, "telefonoWhatsapp">;
  now(): Date;
};

export type PortalVistaContext = {
  solicitud: SolicitudVerificacion;
  puedeReenviar: boolean;
  csrf: string;
  retorno?: Pick<PortalVerificacionView, "urlWhatsapp" | "numeroWhatsappEnmascarado">;
};
