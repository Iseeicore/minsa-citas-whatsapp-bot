import { AnchorLink } from "@/app/components/ui/AnchorLink";
import { Button } from "@/app/components/ui/Button";
import { PortalMessage } from "@/app/components/verificacion-web/PortalMessage";
import { PortalNumericField } from "@/app/components/verificacion-web/PortalNumericField";
import { usePortalDocumentoForm } from "@/app/hooks/use-portal-documento-form";
import { PORTAL_DOCUMENTO_TEXT } from "@/lib/constants/textos/portal-servicio";
import {
  PORTAL_CONTINUE_TEXT,
  PORTAL_DOCUMENTO_LABEL_TEXT,
  PORTAL_DOCUMENTO_TYPE_LABEL_TEXT,
  PORTAL_DOCUMENTO_TYPES,
  PORTAL_PROCESSING_TEXT,
  PORTAL_REGISTRO_TEXT,
} from "@/lib/constants/textos/portal-verificacion";
import { ButtonWidth } from "@/lib/enums/button-width";
import { PORTAL_FIELD_LABEL_CLASS_NAME } from "@/lib/constants/verificacion/portal-styles";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import type { PortalDocumentoInput } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { useId } from "react";

function PortalDocumentoSelector({
  documentoType,
  onChange,
  disabled,
}: {
  documentoType: TipoDocumento;
  onChange: (documentoType: TipoDocumento) => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <label htmlFor={id} className={`block ${PORTAL_FIELD_LABEL_CLASS_NAME}`}>
        {PORTAL_DOCUMENTO_TYPE_LABEL_TEXT}
      </label>
      <select
        id={id}
        value={documentoType}
        disabled={disabled}
        aria-disabled={disabled}
        aria-busy={disabled}
        className="w-full rounded-lg border border-sb-bubble-border bg-sb-panel px-3 py-2 text-sm outline-none focus:border-sb-accent"
        onChange={(event) => {
          if (disabled) return;
          const selectedDocumentoType = PORTAL_DOCUMENTO_TYPES.find((documentoOption) => documentoOption.value === event.target.value);
          if (selectedDocumentoType) onChange(selectedDocumentoType.value);
        }}
      >
        {PORTAL_DOCUMENTO_TYPES.map((documentoOption) => (
          <option key={documentoOption.value} value={documentoOption.value}>
            {documentoOption.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PortalDocumentoForm({
  loading,
  message,
  registroUrl,
  onSubmit,
}: {
  loading: boolean;
  message?: string;
  registroUrl?: string;
  onSubmit: (documentoInput: PortalDocumentoInput) => Promise<void>;
}) {
  const formState = usePortalDocumentoForm(loading, onSubmit);
  return (
    <div className="space-y-4">
      <PortalMessage>{message ?? PORTAL_DOCUMENTO_TEXT}</PortalMessage>
      <PortalDocumentoSelector documentoType={formState.documentoType} onChange={formState.changeDocumentoType} disabled={loading} />
      <PortalNumericField
        label={PORTAL_DOCUMENTO_LABEL_TEXT}
        value={formState.documentoNumber}
        onChange={formState.changeDocumentoNumber}
        onEnter={formState.submitDocumento}
        maxLength={formState.maxLength}
        loading={loading}
        invalidReason={formState.invalidReason}
      />
      <Button
        width={ButtonWidth.FULL}
        onClick={formState.submitDocumento}
        disabled={!formState.isDocumentoValid}
        loading={loading}
        loadingLabel={PORTAL_PROCESSING_TEXT}
      >
        {PORTAL_CONTINUE_TEXT}
      </Button>
      {registroUrl && (
        <AnchorLink href={registroUrl} target="_blank" rel="noopener noreferrer" className="block text-sm text-sb-accent underline">
          {PORTAL_REGISTRO_TEXT}
        </AnchorLink>
      )}
    </div>
  );
}
