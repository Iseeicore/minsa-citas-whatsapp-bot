import { mapErrorCause } from "@/lib/db/error-cause";
import { createPersistenciaExecutor } from "@/lib/db/operacion-persistencia";
import { logger } from "@/lib/observability/logger";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";

export function createVerificacionHashFixture(masterKey: Buffer) {
  const cryptoProvider = createVerificacionCryptoFixture(masterKey);
  return (emisorId: string) => cryptoProvider.hashEmisor(emisorId);
}

export function createPersistenciaExecutorFixture() {
  return createPersistenciaExecutor({
    mapErrorCause,
    reportFailure: ({ operation, diagnostico }) => {
      logger.error("verificacion.persistence_failed", { operacion: operation, diagnostico });
    },
  });
}
