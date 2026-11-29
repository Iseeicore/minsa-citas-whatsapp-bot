import { getVerificacionWebService } from "@/lib/composition/verificacion-web";
import { getVinculoVerificacionService } from "@/lib/composition/vinculo-verificacion-web";
import { isVerificacionWebEnabled } from "@/lib/config/features";
import { isDatabaseEnabled } from "@/lib/db/persistence";
import { createVerificacionWebQuery } from "@/lib/fsm/core/verificacion-web-query";
import { serviceCatalog } from "@/lib/services/service-catalog";

export function getVerificacionWebQuery(): ReturnType<typeof createVerificacionWebQuery> {
  return createVerificacionWebQuery({
    verificacionService: getVerificacionWebService(),
    vinculoService: getVinculoVerificacionService(),
    services: serviceCatalog,
    isVerificacionEnabled: isVerificacionWebEnabled,
    isPersistenceEnabled: isDatabaseEnabled,
  });
}
