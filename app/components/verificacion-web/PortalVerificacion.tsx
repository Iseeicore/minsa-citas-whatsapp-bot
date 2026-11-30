"use client";

import { Banner } from "@/app/components/ui/Banner";
import { Button } from "@/app/components/ui/Button";
import { LogoPeru } from "@/app/components/ui/LogoPeru";
import { Modal } from "@/app/components/ui/Modal";
import { PortalVerificacionContent } from "@/app/components/verificacion-web/PortalVerificacionContent";
import { useVerificacionWeb } from "@/app/hooks/use-verificacion-web";
import { PORTAL_CANCEL_TEXT, PORTAL_CLOSE_TEXT, PORTAL_RETRY_TEXT, PORTAL_TITLE_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { BannerTone } from "@/lib/enums/banner-tone";
import { ButtonVariant } from "@/lib/enums/button-variant";
import { ButtonWidth } from "@/lib/enums/button-width";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { PortalVerificacionViewActions } from "@/lib/types/verificacion/portal-verificacion-browser-state.types";

function PortalActions({ portal }: { portal: PortalVerificacionViewActions }) {
  const step = portal.view?.paso;
  const isFinished = step === PortalVerificacionStep.FINISHED || step === PortalVerificacionStep.UNAVAILABLE;
  return (
    <>
      {step === PortalVerificacionStep.UNAVAILABLE && (
        <Button width={ButtonWidth.FULL} onClick={() => void portal.getSesion()} disabled={portal.loading}>
          {PORTAL_RETRY_TEXT}
        </Button>
      )}
      <Button
        variant={ButtonVariant.OUTLINE}
        width={ButtonWidth.FULL}
        disabled={portal.loading}
        onClick={isFinished ? portal.closePortal : () => void portal.cancelVerificacion()}
      >
        {isFinished ? PORTAL_CLOSE_TEXT : PORTAL_CANCEL_TEXT}
      </Button>
    </>
  );
}

export function PortalVerificacion() {
  const portal = useVerificacionWeb();
  if (!portal.open) return null;
  return (
    <Modal
      title={PORTAL_TITLE_TEXT}
      onClose={() => {
        if (!portal.loading) portal.closePortal();
      }}
      footer={<PortalActions portal={portal} />}
    >
      <LogoPeru />
      {portal.error && portal.error !== portal.view?.mensaje && portal.view?.paso !== PortalVerificacionStep.UNAVAILABLE && (
        <div role="alert">
          <Banner tone={BannerTone.ERROR}>{portal.error}</Banner>
        </div>
      )}
      <PortalVerificacionContent portal={portal} />
    </Modal>
  );
}
