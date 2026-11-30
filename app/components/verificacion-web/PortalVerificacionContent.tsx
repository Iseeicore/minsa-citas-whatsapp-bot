import { Banner } from "@/app/components/ui/Banner";
import { PortalCodigoForm } from "@/app/components/verificacion-web/PortalCodigoForm";
import { PortalDocumentoForm } from "@/app/components/verificacion-web/PortalDocumentoForm";
import { PortalMessage } from "@/app/components/verificacion-web/PortalMessage";
import { PortalVinculoConfirmation } from "@/app/components/verificacion-web/PortalVinculoConfirmation";
import { PORTAL_FINISHED_TEXT } from "@/lib/constants/textos/portal-servicio";
import { PORTAL_PROCESSING_TEXT, PORTAL_TITLE_TEXT, PORTAL_UNAVAILABLE_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { PORTAL_STEP_FOCUS_ATTRIBUTES, PORTAL_STEP_FOCUS_SELECTOR } from "@/lib/constants/verificacion/portal-navigation";
import { BannerTone } from "@/lib/enums/banner-tone";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { PortalVerificacionViewActions } from "@/lib/types/verificacion/portal-verificacion-browser-state.types";
import { useEffect, useRef } from "react";

function PortalStateNotice({ message, fallbackMessage, error = false }: { message?: string; fallbackMessage: string; error?: boolean }) {
  const displayText = message ?? fallbackMessage;
  if (error)
    return (
      <div role="alert" tabIndex={-1} {...PORTAL_STEP_FOCUS_ATTRIBUTES}>
        <Banner tone={BannerTone.ERROR}>{displayText}</Banner>
      </div>
    );
  return <PortalMessage focusable>{displayText}</PortalMessage>;
}

function PortalVerificacionStepContent({ portal }: { portal: PortalVerificacionViewActions }) {
  const view = portal.view;
  if (!view) return <PortalStateNotice fallbackMessage={PORTAL_PROCESSING_TEXT} />;
  switch (view.paso) {
    case PortalVerificacionStep.DOCUMENTO:
      return (
        <PortalDocumentoForm
          loading={portal.loading}
          message={view.mensaje}
          registroUrl={view.urlRegistro}
          onSubmit={portal.submitDocumento}
        />
      );
    case PortalVerificacionStep.CODIGO:
      return (
        <PortalCodigoForm
          loading={portal.loading}
          message={view.mensaje}
          onSubmit={portal.submitCodigo}
          onResend={portal.requestCodigoResend}
          canResend={view.puedeReenviar}
        />
      );
    case PortalVerificacionStep.VINCULO:
      return (
        <PortalVinculoConfirmation
          loading={portal.loading}
          message={view.mensaje}
          maskedWhatsappNumber={view.numeroWhatsappEnmascarado}
          whatsappUrl={view.urlWhatsapp}
        />
      );
    case PortalVerificacionStep.FINISHED:
      return <PortalStateNotice message={view.mensaje} fallbackMessage={PORTAL_FINISHED_TEXT} />;
    case PortalVerificacionStep.UNAVAILABLE:
      return <PortalStateNotice message={portal.error ?? view.mensaje} fallbackMessage={PORTAL_UNAVAILABLE_TEXT} error />;
  }
}

export function PortalVerificacionContent({ portal }: { portal: PortalVerificacionViewActions }) {
  const stepRegion = useRef<HTMLDivElement>(null);
  const currentStep = portal.view?.paso;
  useEffect(() => {
    if (
      currentStep === PortalVerificacionStep.VINCULO ||
      currentStep === PortalVerificacionStep.FINISHED ||
      currentStep === PortalVerificacionStep.UNAVAILABLE
    )
      stepRegion.current?.querySelector<HTMLElement>(PORTAL_STEP_FOCUS_SELECTOR)?.focus();
  }, [currentStep]);
  return (
    <div ref={stepRegion} tabIndex={-1} aria-label={PORTAL_TITLE_TEXT} className="outline-none">
      <PortalVerificacionStepContent portal={portal} />
    </div>
  );
}
