import { isVerificacionWebEnabled } from "@/lib/config/features";
import { isDatabaseEnabled } from "@/lib/db/persistence";
import { createVerificacionWebQuery } from "@/lib/fsm/core/verificacion-web-query";
import { serviceCatalog } from "@/lib/services/service-catalog";
import type { VerificacionWebService } from "@/lib/types/verificacion/verificacion-web-service.types";
import type { VinculoVerificacionService } from "@/lib/types/verificacion/vinculo-verificacion-service.types";

export function createVerificacionQueryFixture(verificacionService: VerificacionWebService, vinculoService?: VinculoVerificacionService) {
  return createVerificacionWebQuery({
    verificacionService,
    vinculoService,
    services: serviceCatalog,
    isVerificacionEnabled: isVerificacionWebEnabled,
    isPersistenceEnabled: isDatabaseEnabled,
  });
}
