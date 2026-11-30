import type { TipoDocumento } from "@/lib/enums/tipo-documento";
import type { portalVerificacionViewSchema } from "@/lib/verificacion/portal-verificacion-response-dto";
import type { z } from "zod";

export type PortalVerificacionView = z.infer<typeof portalVerificacionViewSchema>;
export type PortalDocumentoInput = { tipoDocumento: TipoDocumento; numeroDocumento: string };
