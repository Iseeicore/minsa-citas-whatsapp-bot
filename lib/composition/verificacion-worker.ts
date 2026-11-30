import { findVerificacionCryptoProvider } from "@/lib/composition/verificacion-crypto";
import { runVerificacionMaintenance } from "@/lib/composition/verificacion-maintenance";
import { createVerificacionStoreDependencies, getVerificacionNow } from "@/lib/composition/verificacion-dependencies";
import { findVerificacionWorkerConfig } from "@/lib/config/verificacion-worker";
import { WORKER_AUTHORIZATION_ATTEMPT_LIMIT, WORKER_AUTHORIZATION_WINDOW_MS } from "@/lib/constants/limits/worker-authorization";
import { WORKER_AUTHORIZATION_ATTEMPTS_KEY } from "@/lib/constants/verificacion/worker-authorization";
import { AmbitoLimiteVerificacion } from "@/lib/enums/verificacion/catalogos/ambito-limite-verificacion";
import { createVerificacionMaintenanceResponder, createVerificacionWorkerHttp } from "@/lib/http/verificacion-worker";
import { createWorkerVerificacionGuard } from "@/lib/security/worker-verificacion-guard";
import type { VerificacionWorkerHttp } from "@/lib/types/verificacion/worker-verificacion.types";
import { createPrismaLimiteVerificacionStore } from "@/lib/verificacion/limite-verificacion-store";

const config = findVerificacionWorkerConfig();

function getVerificacionWorkerHttp(): VerificacionWorkerHttp | undefined {
  const crypto = findVerificacionCryptoProvider();
  if (!config || !crypto) return undefined;
  const limitStore = createPrismaLimiteVerificacionStore(createVerificacionStoreDependencies(crypto));
  const security = createWorkerVerificacionGuard({
    secret: config.secret,
    crypto,
    reserveAuthAttempt: () =>
      limitStore.reserveVerificacionAttempt({
        ambito: AmbitoLimiteVerificacion.AUTENTICACION_WORKER,
        clave: WORKER_AUTHORIZATION_ATTEMPTS_KEY,
        limite: WORKER_AUTHORIZATION_ATTEMPT_LIMIT,
        ventanaMs: WORKER_AUTHORIZATION_WINDOW_MS,
      }),
  });
  return createVerificacionWorkerHttp({
    config,
    runMaintenance: runVerificacionMaintenance,
    getMonotonicTimeMs: () => performance.now(),
    now: getVerificacionNow,
    security,
  });
}

const responder = createVerificacionMaintenanceResponder({ findHttp: getVerificacionWorkerHttp, now: getVerificacionNow });
export const postVerificacionMaintenance = responder.postMaintenance;
