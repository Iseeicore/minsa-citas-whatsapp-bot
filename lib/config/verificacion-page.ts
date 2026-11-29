import { getVerificacionEnvironmentPolicy } from "@/lib/config/verificacion-environment";
import { findMinsaRespondePublicUrl } from "@/lib/config/verificacion-web";
import { PORTAL_SECURE_PROTOCOL } from "@/lib/constants/verificacion/configuration";
import type { VerificacionPageConfig } from "@/lib/types/verificacion/verificacion-page-config.types";

export function getVerificacionPageConfig(
  requestOrigin: string,
  env: Record<string, string | undefined> = process.env,
): VerificacionPageConfig {
  const policy = getVerificacionEnvironmentPolicy(env);
  const configuredOrigin = findMinsaRespondePublicUrl(env);
  const isSecureOrigin = configuredOrigin !== undefined && new URL(configuredOrigin).protocol === PORTAL_SECURE_PROTOCOL;
  return {
    desarrollo: policy.allowDevelopmentCsp,
    forzarHttps: !policy.allowDevelopmentCsp && isSecureOrigin && configuredOrigin === requestOrigin,
  };
}
