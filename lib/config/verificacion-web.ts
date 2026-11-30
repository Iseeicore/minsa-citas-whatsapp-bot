import { getVerificacionEnvironmentPolicy } from "@/lib/config/verificacion-environment";
import { isFlagOn, isInvalidBooleanFlag } from "@/lib/config/features";
import { findVerificacionRetention } from "@/lib/config/verificacion-retention";
import { findVerificacionWorkerConfig } from "@/lib/config/verificacion-worker";
import { VERIFICACION_KEY_BYTES } from "@/lib/constants/limits/verificacion";
import { PORTAL_WHATSAPP_PHONE_PATTERN } from "@/lib/constants/regex/verificacion";
import {
  PORTAL_SECURE_PROTOCOL,
  VERIFICACION_LOCAL_PROTOCOL,
  VERIFICACION_LOOPBACK_HOSTS,
} from "@/lib/constants/verificacion/configuration";
import { VERIFICACION_KEY_ENCODING } from "@/lib/constants/verificacion/crypto";
import { VERIFICACION_DIGITAL_LOGIN_PATH } from "@/lib/constants/verificacion/enlace";
import { VERIFICACION_ENVIRONMENT_VARIABLES as EnvName } from "@/lib/constants/verificacion/environment-variables";
import { isDatabaseEnabled } from "@/lib/db/persistence";
import { ConfigErrorCode } from "@/lib/enums/config-error-code";
import { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";
import { isRealMinsaEnabled } from "@/lib/integrations/minsa/wire";
import type { VerificacionEnvironmentPolicy } from "@/lib/types/verificacion/environment-policy.types";
import type { PortalVerificacionConfig } from "@/lib/types/verificacion/portal/portal-verificacion.types";
import type { VerificacionEmissionConfig } from "@/lib/types/verificacion/verificacion-web-service.types";

type VerificacionEnv = Record<string, string | undefined>;

function findWhatsappPublicPhoneNumber(env: VerificacionEnv): string | undefined {
  const whatsappPhoneNumber = env[EnvName.WHATSAPP_PHONE]?.trim() ?? "";
  if (!PORTAL_WHATSAPP_PHONE_PATTERN.test(whatsappPhoneNumber)) return undefined;
  return whatsappPhoneNumber;
}

function findMinsaDigitalRegistroUrl(env: VerificacionEnv): string | undefined {
  try {
    const registroUrl = new URL(env[EnvName.DIGITAL_URL] ?? "");
    if (registroUrl.protocol !== PORTAL_SECURE_PROTOCOL || registroUrl.username || registroUrl.password) return undefined;
    return new URL(VERIFICACION_DIGITAL_LOGIN_PATH, registroUrl.origin).toString();
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return undefined;
  }
}

export function getPortalVerificacionConfig(env: VerificacionEnv = process.env): PortalVerificacionConfig | undefined {
  const emissionConfig = getWebVerificacionEmissionConfig(env);
  const encryptionKey = findWebVerificacionEncryptionKey(env);
  const whatsappPhoneNumber = findWhatsappPublicPhoneNumber(env);
  if (!emissionConfig || !encryptionKey || !whatsappPhoneNumber) return undefined;
  return {
    origen: emissionConfig.urlPublica,
    clave: encryptionKey,
    telefonoWhatsapp: whatsappPhoneNumber,
    cookieSegura: new URL(emissionConfig.urlPublica).protocol === PORTAL_SECURE_PROTOCOL,
    urlRegistro: findMinsaDigitalRegistroUrl(env),
  };
}

export function getWebVerificacionEmissionConfig(env: VerificacionEnv = process.env): VerificacionEmissionConfig | undefined {
  if (!isFlagOn(env[EnvName.ENABLED])) return undefined;
  const publicUrl = findMinsaRespondePublicUrl(env);
  if (!publicUrl || getWebVerificacionConfigCodes(env).length > 0) return undefined;
  return { urlPublica: publicUrl };
}

function parseMinsaRespondePublicOrigin(configuredUrl: string, policy: VerificacionEnvironmentPolicy): string | undefined {
  try {
    const publicUrl = new URL(configuredUrl);
    if (!policy.publicProtocols.has(publicUrl.protocol)) return undefined;
    if (publicUrl.protocol === VERIFICACION_LOCAL_PROTOCOL && !VERIFICACION_LOOPBACK_HOSTS.has(publicUrl.hostname)) return undefined;
    if (publicUrl.href !== `${publicUrl.origin}/`) return undefined;
    return publicUrl.origin;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return undefined;
  }
}

export function findMinsaRespondePublicUrl(env: VerificacionEnv = process.env): string | undefined {
  const configuredUrl = (env[EnvName.PUBLIC_URL] || "").trim();
  if (!configuredUrl) return undefined;
  return parseMinsaRespondePublicOrigin(configuredUrl, getVerificacionEnvironmentPolicy(env));
}
export function findWebVerificacionEncryptionKey(env: VerificacionEnv = process.env): Buffer | undefined {
  const encodedKey = env[EnvName.ENCRYPTION_KEY];
  if (!encodedKey) return undefined;
  const decodedKey = Buffer.from(encodedKey, VERIFICACION_KEY_ENCODING);
  if (decodedKey.length !== VERIFICACION_KEY_BYTES) return undefined;
  if (decodedKey.toString(VERIFICACION_KEY_ENCODING) !== encodedKey) return undefined;
  return decodedKey;
}

function getVerificacionProductionConfigCodes(env: VerificacionEnv): ConfigErrorCode[] {
  const policy = getVerificacionEnvironmentPolicy(env);
  const configCodes: ConfigErrorCode[] = [];
  if (policy.requireRealMinsa && !isRealMinsaEnabled(env)) configCodes.push(ConfigErrorCode.WEB_VERIFICATION_REAL_MINSA_REQUIRED);
  if (policy.requireWorker && !findVerificacionWorkerConfig(env)) {
    const workerSecret = env[EnvName.WORKER_SECRET]?.trim();
    if (workerSecret) configCodes.push(ConfigErrorCode.WEB_VERIFICATION_WORKER_CONFIG_INVALID);
    else configCodes.push(ConfigErrorCode.WEB_VERIFICATION_WORKER_SECRET_MISSING);
  }
  return configCodes;
}

export function getVerificacionRetentionConfigCodes(env: VerificacionEnv): ConfigErrorCode[] {
  const retention = findVerificacionRetention(env);
  if (retention.status === VerificacionRetentionStatus.INVALID) return [ConfigErrorCode.WEB_VERIFICATION_RETENTION_INVALID];
  return [];
}

export function getWebVerificacionConfigCodes(env: VerificacionEnv = process.env): ConfigErrorCode[] {
  if (isInvalidBooleanFlag(env[EnvName.ENABLED])) return [ConfigErrorCode.WEB_VERIFICATION_ENABLED_INVALID];
  if (!isFlagOn(env[EnvName.ENABLED])) return [];
  const checks = [
    {
      variable: EnvName.PUBLIC_URL,
      missing: ConfigErrorCode.MINSA_RESPONDE_PUBLIC_URL_MISSING,
      invalid: ConfigErrorCode.MINSA_RESPONDE_PUBLIC_URL_INVALID,
      find: findMinsaRespondePublicUrl,
    },
    {
      variable: EnvName.ENCRYPTION_KEY,
      missing: ConfigErrorCode.WEB_VERIFICATION_ENCRYPTION_KEY_MISSING,
      invalid: ConfigErrorCode.WEB_VERIFICATION_ENCRYPTION_KEY_INVALID,
      find: findWebVerificacionEncryptionKey,
    },
    {
      variable: EnvName.WHATSAPP_PHONE,
      missing: ConfigErrorCode.WHATSAPP_PUBLIC_PHONE_NUMBER_MISSING,
      invalid: ConfigErrorCode.WHATSAPP_PUBLIC_PHONE_NUMBER_INVALID,
      find: findWhatsappPublicPhoneNumber,
    },
  ];
  const configCodes = checks.flatMap((check) => {
    if (!env[check.variable]?.trim()) return [check.missing];
    if (check.find(env) === undefined) return [check.invalid];
    return [];
  });
  if (!isDatabaseEnabled(env) || !env[EnvName.DATABASE_URL]?.trim()) configCodes.push(ConfigErrorCode.WEB_VERIFICATION_DATABASE_REQUIRED);
  return [...configCodes, ...getVerificacionProductionConfigCodes(env), ...getVerificacionRetentionConfigCodes(env)];
}
