import { createVerificacionWorkerHttp } from "@/lib/http/verificacion-worker";
import { createWorkerVerificacionGuard } from "@/lib/security/worker-verificacion-guard";
import type { VerificacionLimitOutcome } from "@/lib/types/verificacion/limites-verificacion.types";
import type { VerificacionMaintenanceSummary } from "@/lib/types/verificacion/verificacion-maintenance.types";
import type { VerificacionMaintenanceInput, VerificacionWorkerConfig } from "@/lib/types/verificacion/worker-verificacion.types";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";

type WorkerHttpFixtureDeps = {
  config: VerificacionWorkerConfig | undefined;
  runMaintenance(input: VerificacionMaintenanceInput): Promise<VerificacionMaintenanceSummary>;
  reserveAuthAttempt(): Promise<VerificacionLimitOutcome>;
  getMonotonicTimeMs(): number;
};

export function createWorkerHttpFixture(dependencies: WorkerHttpFixtureDeps) {
  const crypto = createVerificacionCryptoFixture();
  const http = createVerificacionWorkerHttp({
    ...dependencies,
    now: () => new Date("2026-11-26T20:00:00Z"),
    security: createWorkerVerificacionGuard({
      secret: dependencies.config?.secret ?? "",
      crypto,
      reserveAuthAttempt: dependencies.reserveAuthAttempt,
    }),
  });
  return http.postMaintenance;
}

export function createVerificacionWorkerRequest(
  body = "{}",
  authorization = "Bearer worker-secreto-servidor-0123456789abcdef",
  headers: Record<string, string> = {},
) {
  return new Request("https://example.test/api/interno/verificacion/mantenimiento", {
    method: "POST",
    headers: { Authorization: authorization, "Content-Type": "application/json", ...headers },
    body,
  });
}
