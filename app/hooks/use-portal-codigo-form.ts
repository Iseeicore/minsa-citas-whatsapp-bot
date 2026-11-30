"use client";
import { OTP_MAX_LENGTH } from "@/lib/constants/limits/identity";
import { OTP_DIGITS } from "@/lib/constants/regex/identity";
import { PORTAL_CODIGO_INVALID_FORMAT_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { useState } from "react";

export function usePortalCodigoForm(loading: boolean, onSubmit: (codigoInput: string) => Promise<void>, onResend: () => Promise<void>) {
  const [codigoInput, changeCodigo] = useState("");
  const isCodigoValid = OTP_DIGITS.test(codigoInput.trim());
  let invalidReason: string | undefined;
  if (codigoInput && !isCodigoValid) invalidReason = PORTAL_CODIGO_INVALID_FORMAT_TEXT;
  return {
    maxLength: OTP_MAX_LENGTH,
    codigoInput,
    changeCodigo,
    isCodigoValid,
    invalidReason,
    submitCodigoIdentidad: () => {
      if (!isCodigoValid || loading) return;
      void onSubmit(codigoInput.trim());
      changeCodigo("");
    },
    requestCodigoResend: () => {
      changeCodigo("");
      void onResend();
    },
  };
}
