import { z } from "zod";

export const verificacionIdSchema = z.string().uuid();
