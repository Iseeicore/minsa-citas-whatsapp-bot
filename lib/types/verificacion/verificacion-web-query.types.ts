import type { QueryKind } from "@/lib/enums/query-kind";
import type { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import type { VerificacionServiceDirectory } from "@/lib/types/verificacion/verificacion-services.types";
import type { VerificacionEmissionResult, VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";
import type { VerificacionVinculoResult, VinculoVerificacionService } from "@/lib/types/verificacion/vinculo-verificacion-service.types";

export type VerificacionQueryResult =
  | { consulta: QueryKind.ISSUE_VERIFICACION_WEB; resultado: VerificacionEmissionResult }
  | { consulta: QueryKind.CANCEL_VERIFICACION_WEB; resultado: VerificacionSolicitudOutcome }
  | { consulta: QueryKind.CONFIRM_VERIFICACION_VINCULO; resultado: VerificacionVinculoResult };

export type VerificacionWebQueryDependencies = {
  verificacionService: VerificacionWebService;
  vinculoService?: VinculoVerificacionService;
  services: VerificacionServiceDirectory;
  isVerificacionEnabled(): boolean;
  isPersistenceEnabled(): boolean;
};
