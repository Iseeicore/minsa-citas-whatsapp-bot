import { VERIFICACION_CANONICAL_TOKEN_PATTERN } from "@/lib/constants/regex/verificacion";
import { z } from "zod";

export const verificacionTokenSchema = z.string().regex(VERIFICACION_CANONICAL_TOKEN_PATTERN);
