import { AnchorLink } from "@/app/components/ui/AnchorLink";
import { Heading } from "@/app/components/ui/Heading";
import { PortalMessage } from "@/app/components/verificacion-web/PortalMessage";
import { PORTAL_VINCULO_TEXT } from "@/lib/constants/textos/portal-servicio";
import {
  PORTAL_RETURN_WHATSAPP_TEXT,
  PORTAL_SOURCE_PHONE_TEXT,
  PORTAL_SOURCE_PHONE_UNAVAILABLE_TEXT,
  PORTAL_VINCULO_NOTICE_TEXT,
  PORTAL_VINCULO_PHONE_UNAVAILABLE_NOTICE_TEXT,
  PORTAL_VINCULO_TITLE_TEXT,
} from "@/lib/constants/textos/portal-verificacion";
import { ButtonVariant } from "@/lib/enums/button-variant";
import { ButtonWidth } from "@/lib/enums/button-width";
import { HeadingVariant } from "@/lib/enums/ui/heading-variant";

export function PortalVinculoConfirmation({
  maskedWhatsappNumber,
  whatsappUrl,
  message,
  loading,
}: {
  maskedWhatsappNumber?: string;
  whatsappUrl?: string;
  message?: string;
  loading: boolean;
}) {
  return (
    <div className="space-y-4">
      <Heading level={3} variant={HeadingVariant.SECTION}>
        {PORTAL_VINCULO_TITLE_TEXT}
      </Heading>
      <PortalMessage focusable>{message ?? PORTAL_VINCULO_TEXT}</PortalMessage>
      <div className="rounded-xl border border-sb-bubble-border bg-sb-panel p-3 text-sm text-sb-navy">
        <p>{maskedWhatsappNumber ? PORTAL_SOURCE_PHONE_TEXT : PORTAL_SOURCE_PHONE_UNAVAILABLE_TEXT}</p>
        {maskedWhatsappNumber && <p className="mt-1 text-lg font-semibold">{maskedWhatsappNumber}</p>}
      </div>
      <PortalMessage>{maskedWhatsappNumber ? PORTAL_VINCULO_NOTICE_TEXT : PORTAL_VINCULO_PHONE_UNAVAILABLE_NOTICE_TEXT}</PortalMessage>
      {whatsappUrl && (
        <AnchorLink
          href={loading ? undefined : whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          variant={ButtonVariant.PRIMARY}
          width={ButtonWidth.FULL}
          aria-disabled={loading}
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        >
          {PORTAL_RETURN_WHATSAPP_TEXT}
        </AnchorLink>
      )}
    </div>
  );
}
