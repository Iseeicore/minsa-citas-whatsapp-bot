import { VERIFICACION_MAX_MAINTENANCE_BATCH_SIZE } from "@/lib/constants/limits/verificacion";
import { z } from "zod";

export const maintenanceInputSchema = z
  .object({
    limite: z.number().int().positive().max(VERIFICACION_MAX_MAINTENANCE_BATCH_SIZE).optional(),
    enmascararHistorico: z.boolean().optional(),
  })
  .strict();
