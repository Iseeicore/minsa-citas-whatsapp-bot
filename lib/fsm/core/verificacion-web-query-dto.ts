import { QueryKind } from "@/lib/enums/query-kind";
import { SessionState } from "@/lib/enums/session-state";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionDiscriminator } from "@/lib/enums/verificacion/verificacion-discriminator";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import { isValidVerificacionGeneracion } from "@/lib/verificacion/solicitud-generacion-dto";
import { verificacionIdSchema } from "@/lib/verificacion/solicitud-id-dto";
import { z } from "zod";

const verificacionEmissionSchema = z.discriminatedUnion(VerificacionDiscriminator.RESULT_KIND, [
  z.object({
    tipo: z.literal(VerificacionEmissionOutcome.ISSUED),
    solicitudId: verificacionIdSchema,
    operacionId: verificacionIdSchema,
    proposito: z.nativeEnum(PropositoVerificacion),
    generacion: z.number().int().positive().safe(),
    venceEn: z.date(),
    url: z.string().url(),
  }),
  z.object({ tipo: z.literal(VerificacionEmissionOutcome.UNAVAILABLE) }),
]);
const verificacionVinculoSchema = z.discriminatedUnion(VerificacionDiscriminator.RESULT_KIND, [
  z.object({ tipo: z.literal(VerificacionVinculoOutcome.BOUND), documento: z.string().min(1), bearer: z.string().min(1) }),
  z.object({ tipo: z.literal(VerificacionVinculoOutcome.REJECTED) }),
  z.object({ tipo: z.literal(VerificacionVinculoOutcome.UNAVAILABLE) }),
]);

export const verificacionQueryResultSchema = z.discriminatedUnion(VerificacionDiscriminator.QUERY_KIND, [
  z.object({ consulta: z.literal(QueryKind.ISSUE_VERIFICACION_WEB), resultado: verificacionEmissionSchema }),
  z.object({ consulta: z.literal(QueryKind.CANCEL_VERIFICACION_WEB), resultado: z.nativeEnum(VerificacionSolicitudOutcome) }),
  z.object({ consulta: z.literal(QueryKind.CONFIRM_VERIFICACION_VINCULO), resultado: verificacionVinculoSchema }),
]);

export const verificacionPurposeSchema = z.nativeEnum(PropositoVerificacion);
export const verificacionResumeStateSchema = z.nativeEnum(SessionState);
export const verificacionQueryTextSchema = z.string().trim().min(1);
export const verificacionGeneracionSchema = z.custom<number>(isValidVerificacionGeneracion);
