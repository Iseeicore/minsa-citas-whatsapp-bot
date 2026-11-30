import type { VerificacionLimitOutcome } from "@/lib/types/verificacion/limites-verificacion.types";
import type { VerificacionMaintenanceSummary } from "@/lib/types/verificacion/verificacion-maintenance.types";
import type { VerificacionCryptoProvider } from "@/lib/types/verificacion/verificacion-crypto-provider.types";
import type { NextResponse } from "next/server";

export type VerificacionMaintenanceInput = { limite: number; enmascararHistorico?: boolean };
export type VerificacionWorkerConfig = { secret: string; jobTimeoutMs: number };

export interface WorkerVerificacionGuard {
  assertWorkerCredential(request: Request): Promise<void>;
  parseMaintenanceInput(request: Request): Promise<VerificacionMaintenanceInput>;
}

export type WorkerVerificacionGuardDeps = {
  secret: string;
  crypto: Pick<VerificacionCryptoProvider, "areSecretsEqual">;
  reserveAuthAttempt(): Promise<VerificacionLimitOutcome>;
};

export interface VerificacionWorkerHttp {
  postMaintenance(request: Request): Promise<NextResponse>;
}

export type VerificacionWorkerHttpDeps = {
  config: VerificacionWorkerConfig | undefined;
  runMaintenance(input: VerificacionMaintenanceInput): Promise<VerificacionMaintenanceSummary>;
  getMonotonicTimeMs(): number;
  now(): Date;
  security: WorkerVerificacionGuard;
};
