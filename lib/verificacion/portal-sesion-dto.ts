import { verificacionTokenSchema } from "@/lib/verificacion/token-verificacion-dto";
import { z } from "zod";

export const portalSesionInputSchema = z.object({ token: verificacionTokenSchema }).strict();
