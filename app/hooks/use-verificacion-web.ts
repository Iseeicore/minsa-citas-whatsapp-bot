"use client";

import { PORTAL_INITIAL_STATE } from "@/lib/constants/verificacion/portal-navigation";
import { createPortalVerificacionClient } from "@/lib/http/portal-verificacion-client";
import type {
  PortalVerificacionViewActions,
  PortalVerificacionViewState,
} from "@/lib/types/verificacion/portal-verificacion-browser-state.types";
import type { PortalDocumentoInput } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { PortalVerificacionBrowserState } from "@/lib/verificacion/portal-verificacion-browser-state";
import { useEffect, useState } from "react";

export function useVerificacionWeb(): PortalVerificacionViewActions {
  const [viewState, setViewState] = useState<PortalVerificacionViewState>({ ...PORTAL_INITIAL_STATE });
  const [clientState] = useState(
    () =>
      new PortalVerificacionBrowserState({
        client: createPortalVerificacionClient({ transport: fetch }),
        readUrl: () => window.location.href,
        replaceUrl: (portalPath) => window.history.replaceState(null, "", portalPath),
        notifyViewState: setViewState,
      }),
  );
  useEffect(() => clientState.start(), [clientState]);
  return {
    ...viewState,
    submitDocumento: (documentoInput: PortalDocumentoInput) => clientState.submitDocumentoIdentidad(documentoInput),
    submitCodigo: (codigoInput: string) => clientState.submitCodigoIdentidad(codigoInput),
    requestCodigoResend: () => clientState.requestCodigoResend(),
    cancelVerificacion: () => clientState.cancelVerificacion(),
    getSesion: () => clientState.refreshPortalSesion(),
    closePortal: () => clientState.closePortal(),
  };
}
