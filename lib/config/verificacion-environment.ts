import { PORTAL_SECURE_PROTOCOL, VERIFICACION_LOCAL_PROTOCOL } from "@/lib/constants/verificacion/configuration";
import { VERIFICACION_ENVIRONMENT_VARIABLES } from "@/lib/constants/verificacion/environment-variables";
import { VERIFICACION_ENVIRONMENTS } from "@/lib/constants/verificacion/environment";
import type { VerificacionEnvironmentPolicy } from "@/lib/types/verificacion/environment-policy.types";

const CLOSED_POLICY: VerificacionEnvironmentPolicy = {
  publicProtocols: new Set([PORTAL_SECURE_PROTOCOL]),
  allowDevelopmentCsp: false,
  requireRetention: true,
  requireRealMinsa: true,
  requireWorker: true,
};
const ENVIRONMENT_POLICIES: ReadonlyMap<string, VerificacionEnvironmentPolicy> = new Map([
  [VERIFICACION_ENVIRONMENTS.PRODUCTION, CLOSED_POLICY],
  [
    VERIFICACION_ENVIRONMENTS.DEVELOPMENT,
    {
      publicProtocols: new Set([PORTAL_SECURE_PROTOCOL, VERIFICACION_LOCAL_PROTOCOL]),
      allowDevelopmentCsp: true,
      requireRetention: false,
      requireRealMinsa: false,
      requireWorker: false,
    },
  ],
  [
    VERIFICACION_ENVIRONMENTS.TEST,
    {
      publicProtocols: new Set([PORTAL_SECURE_PROTOCOL, VERIFICACION_LOCAL_PROTOCOL]),
      allowDevelopmentCsp: false,
      requireRetention: false,
      requireRealMinsa: false,
      requireWorker: false,
    },
  ],
]);

export function getVerificacionEnvironmentPolicy(env: Record<string, string | undefined> = process.env): VerificacionEnvironmentPolicy {
  return ENVIRONMENT_POLICIES.get(env[VERIFICACION_ENVIRONMENT_VARIABLES.ENVIRONMENT] ?? "") ?? CLOSED_POLICY;
}
