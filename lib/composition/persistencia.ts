import { mapErrorCause } from "@/lib/db/error-cause";
import { createPersistenciaExecutor } from "@/lib/db/operacion-persistencia";
import { logger } from "@/lib/observability/logger";
import type { PersistenciaExecutor } from "@/lib/types/operacion-persistencia.types";
const executor = createPersistenciaExecutor({
  mapErrorCause,
  reportFailure: ({ operation, diagnostico }) => logger.error("verificacion.persistence_failed", { operacion: operation, diagnostico }),
});
export function getPersistenciaExecutor(): PersistenciaExecutor {
  return executor;
}
