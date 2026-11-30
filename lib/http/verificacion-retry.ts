import { SECOND_MS } from "@/lib/constants/limits/time-units";
import { PORTAL_RETRY_HEADER } from "@/lib/constants/verificacion/http";
export function setVerificacionRetryAfter(response: Response, retryAt: Date | undefined, nowMs: number): void {
  if (!retryAt) return;
  const retryInSeconds = Math.max(0, Math.ceil((retryAt.getTime() - nowMs) / SECOND_MS));
  response.headers.set(PORTAL_RETRY_HEADER, String(retryInSeconds));
}
