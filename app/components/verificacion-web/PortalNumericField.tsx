import { Banner } from "@/app/components/ui/Banner";
import { InputField } from "@/app/components/ui/InputField";
import { BannerTone } from "@/lib/enums/banner-tone";
import { TextInputVariant } from "@/lib/enums/text-input-variant";
import { PORTAL_FIELD_LABEL_CLASS_NAME } from "@/lib/constants/verificacion/portal-styles";
import { useId } from "react";

export function PortalNumericField({
  label,
  value,
  maxLength,
  loading,
  onChange,
  onEnter,
  autoComplete = "off",
  invalidReason,
}: {
  label: string;
  value: string;
  maxLength: number;
  loading: boolean;
  onChange: (value: string) => void;
  onEnter: () => void;
  autoComplete?: string;
  invalidReason?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <InputField
        id={id}
        label={label}
        labelClassName={PORTAL_FIELD_LABEL_CLASS_NAME}
        variant={TextInputVariant.BOXED}
        value={value}
        onValueChange={onChange}
        onEnter={onEnter}
        inputMode="numeric"
        autoComplete={autoComplete}
        maxLength={maxLength}
        readOnly={loading}
        aria-busy={loading}
        aria-invalid={Boolean(invalidReason)}
        aria-describedby={invalidReason ? `${id}-motivo` : undefined}
        autoFocus
      />
      {invalidReason && (
        <div id={`${id}-motivo`} role="status">
          <Banner tone={BannerTone.ERROR}>{invalidReason}</Banner>
        </div>
      )}
    </div>
  );
}
