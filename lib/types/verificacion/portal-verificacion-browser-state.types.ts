import type { PortalVerificacionClient } from "@/lib/types/verificacion/portal/portal-verificacion-client.types";
import type { PortalDocumentoInput, PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";

export type PortalVerificacionViewState = {
  open: boolean;
  loading: boolean;
  view?: PortalVerificacionView;
  error?: string;
};

export type PortalVerificacionBrowserStateDependencies = {
  client: PortalVerificacionClient;
  readUrl(): string;
  replaceUrl(portalPath: string): void;
  notifyViewState(viewState: PortalVerificacionViewState): void;
};

export type PortalVerificacionViewActions = PortalVerificacionViewState & {
  submitDocumento(documentoInput: PortalDocumentoInput): Promise<void>;
  submitCodigo(codigoInput: string): Promise<void>;
  requestCodigoResend(): Promise<void>;
  cancelVerificacion(): Promise<void>;
  getSesion(): Promise<void>;
  closePortal(): void;
};

export type PortalVerificacionBrowserStatePort = {
  start(): () => void;
  refreshPortalSesion(): Promise<void>;
  submitDocumentoIdentidad(documentoInput: PortalDocumentoInput): Promise<void>;
  submitCodigoIdentidad(codigoInput: string): Promise<void>;
  requestCodigoResend(): Promise<void>;
  cancelVerificacion(): Promise<void>;
  closePortal(): void;
};
