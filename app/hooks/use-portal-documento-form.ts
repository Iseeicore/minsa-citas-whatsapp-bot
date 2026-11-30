"use client";
import { CARNET_EXTRANJERIA_LENGTH, DNI_LENGTH } from "@/lib/constants/limits/identity";
import { DNI_DIGITS, DNI_OR_CARNET_DIGITS } from "@/lib/constants/regex/identity";
import { PORTAL_DOCUMENTO_INVALID_FORMAT_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import type { PortalDocumentoInput } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";
import { useState } from "react";

export function usePortalDocumentoForm(loading: boolean, onSubmit: (documentoInput: PortalDocumentoInput) => Promise<void>) {
  const [documentoType, setDocumentoType] = useState(TipoDocumento.DNI);
  const [documentoNumber, setDocumentoNumber] = useState("");
  const maxLength = documentoType === TipoDocumento.DNI ? DNI_LENGTH : CARNET_EXTRANJERIA_LENGTH;
  const documentoPattern = documentoType === TipoDocumento.DNI ? DNI_DIGITS : DNI_OR_CARNET_DIGITS;
  const isDocumentoValid = documentoNumber.trim().length === maxLength && documentoPattern.test(documentoNumber.trim());
  let invalidReason: string | undefined;
  if (documentoNumber && !isDocumentoValid) invalidReason = PORTAL_DOCUMENTO_INVALID_FORMAT_TEXT;
  return {
    documentoType,
    documentoNumber,
    maxLength,
    isDocumentoValid,
    invalidReason,
    changeDocumentoType: (selectedDocumentoType: TipoDocumento) => {
      setDocumentoType(selectedDocumentoType);
      setDocumentoNumber("");
    },
    changeDocumentoNumber: setDocumentoNumber,
    submitDocumento: () => {
      if (isDocumentoValid && !loading) void onSubmit({ tipoDocumento: documentoType, numeroDocumento: documentoNumber.trim() });
    },
  };
}
