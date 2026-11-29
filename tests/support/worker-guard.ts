import { createWorkerVerificacionGuard } from "@/lib/security/worker-verificacion-guard";
import type { WorkerVerificacionGuardDeps } from "@/lib/types/verificacion/worker-verificacion.types";
import { vi } from "vitest";

export function createWorkerGuardFixture() {
  const secret = "worker-secreto-servidor-0123456789abcdef";
  const reserveAuthAttempt = vi
    .fn<WorkerVerificacionGuardDeps["reserveAuthAttempt"]>()
    .mockResolvedValue({ permitido: true, reintentarEn: new Date("2026-11-27T12:00:00Z") });
  const guard = createWorkerVerificacionGuard({
    secret,
    crypto: { areSecretsEqual: (expected, presented) => expected === presented },
    reserveAuthAttempt,
  });
  return { guard, reserveAuthAttempt, secret };
}
