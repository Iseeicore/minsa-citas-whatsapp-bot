import { isFlagOn, isInvalidBooleanFlag } from "@/lib/config/features";
import { findWebVerificacionEncryptionKey, getVerificacionRetentionConfigCodes } from "@/lib/config/verificacion-web";
import { VERIFICACION_ENVIRONMENT_VARIABLES as EnvName } from "@/lib/constants/verificacion/environment-variables";
import { isDatabaseEnabled } from "@/lib/db/persistence";
import { ConfigErrorCode } from "@/lib/enums/config-error-code";
import type { EntradaDurableStartupState } from "@/lib/types/whatsapp/entrada-durable-config.types";

let startupState: EntradaDurableStartupState | undefined;

export function initializeEntradaDurableConfig(env: Record<string, string | undefined> = process.env): void {
  const configCodes = validateEntradaDurableConfig(env);
  startupState = { enabled: isFlagOn(env[EnvName.DURABLE_INBOX_ENABLED]) && configCodes.length === 0, configCodes };
}

export function getEntradaDurableStartupState(): EntradaDurableStartupState | undefined {
  return startupState;
}

export function getEntradaDurableConfigCodes(env: Record<string, string | undefined> = process.env): ConfigErrorCode[] {
  if (env === process.env && startupState) return [...startupState.configCodes];
  return validateEntradaDurableConfig(env);
}

function validateEntradaDurableConfig(env: Record<string, string | undefined>): ConfigErrorCode[] {
  if (isInvalidBooleanFlag(env[EnvName.DURABLE_INBOX_ENABLED])) return [ConfigErrorCode.DURABLE_INBOX_ENABLED_INVALID];
  if (!isFlagOn(env[EnvName.DURABLE_INBOX_ENABLED])) return [];
  const configCodes: ConfigErrorCode[] = [];
  if (!isDatabaseEnabled(env) || !env[EnvName.DATABASE_URL]?.trim()) configCodes.push(ConfigErrorCode.DURABLE_INBOX_DATABASE_REQUIRED);
  if (!findWebVerificacionEncryptionKey(env)) configCodes.push(ConfigErrorCode.DURABLE_INBOX_KEY_INVALID);
  return [...configCodes, ...getVerificacionRetentionConfigCodes(env)];
}
