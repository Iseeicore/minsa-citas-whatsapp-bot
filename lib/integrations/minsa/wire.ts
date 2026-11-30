import { timedFetch } from "@/lib/observability/http";
import { logger } from "@/lib/observability/logger";
import { signMinsaRequest } from "@/lib/integrations/minsa/signature";
import { nowInLima, todayInLima } from "@/lib/time/lima-clock";
import { TRAILING_SLASHES } from "@/lib/constants/regex/integrations";
import { findMinsaApiHost } from "@/lib/config/integrations";
import { ConfigErrorCode } from "@/lib/enums/config-error-code";
import { MinsaSignatureStatus } from "@/lib/enums/minsa-signature-status";
import { HttpStatus } from "@/lib/enums/http-status";
import { isFlagEnabled } from "@/lib/utils/env-flags";

function toBlockedResponse(path: string, reason: ConfigErrorCode): Response {
  logger.error("minsa.request_blocked", { path, reason });
  return new Response(null, { status: HttpStatus.SERVICE_UNAVAILABLE });
}

export const MINSA_DIGITAL_LOGIN_PATH = "/login";

export function minsaDigitalAppUrl(): string {
  return (process.env.MINSA_DIGITAL_APP_URL ?? "").trim().replace(TRAILING_SLASHES, "");
}

export function minsaDigitalUrl(path = ""): string | null {
  const base = minsaDigitalAppUrl();
  return base ? `${base}${path}` : null;
}

export function getLoginUrl(): string | undefined {
  return minsaDigitalUrl(MINSA_DIGITAL_LOGIN_PATH) ?? undefined;
}

export function minsaDigitalOrigin(): string | null {
  const base = minsaDigitalAppUrl();
  if (!base) return null;
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

function minsaDigitalBrowserHeaders(): Record<string, string> {
  const origin = minsaDigitalOrigin();
  return origin ? { Origin: origin, Referer: `${origin}/` } : {};
}

export function isRealMinsaEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return isFlagEnabled(env.SANDBOX_USE_REAL_MINSA);
}

export async function postSigned(path: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const host = findMinsaApiHost();
  if (host === undefined) return toBlockedResponse(path, ConfigErrorCode.MINSA_API_HOST_MISSING);
  const bodyJson = JSON.stringify(body);
  const signature = signMinsaRequest(bodyJson);
  if (signature.status === MinsaSignatureStatus.SECRET_MISSING)
    return toBlockedResponse(path, ConfigErrorCode.MINSA_INTEGRATION_SECRET_MISSING);

  return timedFetch("minsa", path, `${host}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...signature.headers,
    },
    body: bodyJson,
    ...(signal ? { signal } : {}),
  });
}

export async function getPublic(path: string, query: URLSearchParams): Promise<Response> {
  const host = findMinsaApiHost();
  if (host === undefined) return toBlockedResponse(path, ConfigErrorCode.MINSA_API_HOST_MISSING);

  return timedFetch("minsa", path, `${host}${path}?${query}`, { headers: { Accept: "application/json" }, cache: "no-store" });
}

export async function postWithBearer(path: string, body: Record<string, unknown>, bearer: string): Promise<Response> {
  if (isRealMinsaEnabled() && minsaDigitalOrigin() === null) return toBlockedResponse(path, ConfigErrorCode.MINSA_DIGITAL_APP_URL_MISSING);
  const host = findMinsaApiHost();
  if (host === undefined) return toBlockedResponse(path, ConfigErrorCode.MINSA_API_HOST_MISSING);

  return timedFetch("minsa", path, `${host}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearer}`,
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      ...minsaDigitalBrowserHeaders(),
    },
    body: JSON.stringify(body),
  });
}

export function todayYYYYMMDD(): string {
  return nowInLima().fecha;
}

export function endOfMonthYYYYMMDD(): string {
  const { year, month } = todayInLima();
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}${String(month).padStart(2, "0")}${String(lastDay).padStart(2, "0")}`;
}
