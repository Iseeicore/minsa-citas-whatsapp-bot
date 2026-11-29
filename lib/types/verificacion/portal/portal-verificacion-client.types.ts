import type { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";
import type { ApiResult } from "@/lib/types/api-client.types";
import type { PortalVerificacionView } from "@/lib/types/verificacion/portal/portal-verificacion-view.types";

export type PortalVerificacionClient = {
  getSesion(signal?: AbortSignal): Promise<ApiResult<PortalVerificacionView>>;
  submitOperation(
    operation: PortalVerificacionOperation,
    operationBody: Record<string, unknown>,
    csrf?: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<PortalVerificacionView>>;
};
