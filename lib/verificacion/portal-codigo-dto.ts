import { OTP_DIGITS } from "@/lib/constants/regex/identity";
import { z } from "zod";

export const portalCodigoInputSchema = z.object({ codigo: z.string().regex(OTP_DIGITS) }).strict();
