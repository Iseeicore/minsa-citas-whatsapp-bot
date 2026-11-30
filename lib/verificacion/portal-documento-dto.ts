import { CARNET_EXTRANJERIA_LENGTH } from "@/lib/constants/limits/identity";
import { DNI_DIGITS, DNI_OR_CARNET_DIGITS } from "@/lib/constants/regex/identity";
import { TipoDocumento } from "@/lib/enums/tipo-documento";
import { VerificacionDiscriminator } from "@/lib/enums/verificacion/verificacion-discriminator";
import { z } from "zod";

export const portalDocumentoInputSchema = z.discriminatedUnion(VerificacionDiscriminator.DOCUMENTO_TYPE, [
  z.object({ tipoDocumento: z.literal(TipoDocumento.DNI), numeroDocumento: z.string().regex(DNI_DIGITS) }).strict(),
  z
    .object({
      tipoDocumento: z.literal(TipoDocumento.CARNET_EXTRANJERIA),
      numeroDocumento: z.string().length(CARNET_EXTRANJERIA_LENGTH).regex(DNI_OR_CARNET_DIGITS),
    })
    .strict(),
]);
