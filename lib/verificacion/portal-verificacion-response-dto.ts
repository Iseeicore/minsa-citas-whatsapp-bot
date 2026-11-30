import { PORTAL_SECURE_PROTOCOL } from "@/lib/constants/verificacion/configuration";
import { PORTAL_WHATSAPP_URL } from "@/lib/constants/verificacion/portal";
import { ApiErrorCode } from "@/lib/enums/api-error-code";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import { verificacionTokenSchema } from "@/lib/verificacion/token-verificacion-dto";
import { z } from "zod";

function isHttpsUrlWithoutCredentials(candidateUrl: string): boolean {
  try {
    const parsedUrl = new URL(candidateUrl);
    return parsedUrl.protocol === PORTAL_SECURE_PROTOCOL && !parsedUrl.username && !parsedUrl.password;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return false;
  }
}

export const portalVerificacionViewSchema = z
  .object({
    paso: z.enum(PortalVerificacionStep),
    csrf: verificacionTokenSchema.optional(),
    mensaje: z.string().optional(),
    numeroWhatsappEnmascarado: z.string().optional(),
    urlWhatsapp: z
      .string()
      .refine(
        (whatsappUrl) =>
          isHttpsUrlWithoutCredentials(whatsappUrl) && new URL(whatsappUrl).hostname === new URL(PORTAL_WHATSAPP_URL).hostname,
      )
      .optional(),
    urlRegistro: z.string().refine(isHttpsUrlWithoutCredentials).optional(),
    puedeReenviar: z.boolean().optional(),
  })
  .strict();

export const portalVerificacionErrorSchema = z.object({ error: z.enum(ApiErrorCode), message: z.string().min(1) }).strict();
