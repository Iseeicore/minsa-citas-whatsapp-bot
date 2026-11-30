import { Button } from "@/app/components/ui/Button";
import { PortalMessage } from "@/app/components/verificacion-web/PortalMessage";
import { PortalNumericField } from "@/app/components/verificacion-web/PortalNumericField";
import { usePortalCodigoForm } from "@/app/hooks/use-portal-codigo-form";
import { PORTAL_CODIGO_TEXT } from "@/lib/constants/textos/portal-servicio";
import {
  PORTAL_CODIGO_LABEL_TEXT,
  PORTAL_CONFIRM_CODIGO_TEXT,
  PORTAL_PROCESSING_TEXT,
  PORTAL_RESEND_CODIGO_TEXT,
} from "@/lib/constants/textos/portal-verificacion";
import { ButtonVariant } from "@/lib/enums/button-variant";
import { ButtonWidth } from "@/lib/enums/button-width";

export function PortalCodigoForm({
  loading,
  message,
  onSubmit,
  onResend,
  canResend = true,
}: {
  loading: boolean;
  message?: string;
  onSubmit: (codigoInput: string) => Promise<void>;
  onResend: () => Promise<void>;
  canResend?: boolean;
}) {
  const formState = usePortalCodigoForm(loading, onSubmit, onResend);
  return (
    <div className="space-y-4">
      <PortalMessage>{message ?? PORTAL_CODIGO_TEXT}</PortalMessage>
      <PortalNumericField
        label={PORTAL_CODIGO_LABEL_TEXT}
        value={formState.codigoInput}
        onChange={formState.changeCodigo}
        onEnter={formState.submitCodigoIdentidad}
        maxLength={formState.maxLength}
        loading={loading}
        autoComplete="one-time-code"
        invalidReason={formState.invalidReason}
      />
      <Button
        width={ButtonWidth.FULL}
        onClick={formState.submitCodigoIdentidad}
        disabled={!formState.isCodigoValid}
        loading={loading}
        loadingLabel={PORTAL_PROCESSING_TEXT}
      >
        {PORTAL_CONFIRM_CODIGO_TEXT}
      </Button>
      <Button
        variant={ButtonVariant.OUTLINE}
        width={ButtonWidth.FULL}
        onClick={formState.requestCodigoResend}
        disabled={loading || !canResend}
      >
        {PORTAL_RESEND_CODIGO_TEXT}
      </Button>
    </div>
  );
}
