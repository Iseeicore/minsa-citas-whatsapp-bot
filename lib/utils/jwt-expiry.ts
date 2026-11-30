import { JWT_BASE64_BLOCK_SIZE, JWT_PAYLOAD_SEGMENT_INDEX, JWT_SEGMENT_COUNT } from "@/lib/constants/limits/jwt";
import { BASE64URL_MINUS, BASE64URL_UNDERSCORE } from "@/lib/constants/regex/integrations";
import { JwtExpiryStatus } from "@/lib/enums/jwt-expiry-status";
import type { JwtExpiry } from "@/lib/types/jwt-expiry.types";
import { isFiniteNumber, isRecord } from "@/lib/utils/type-guards";

const MALFORMED: JwtExpiry = { status: JwtExpiryStatus.MALFORMED };

function readJwtPayload(encodedPayload: string): unknown {
  const base64 = encodedPayload.replace(BASE64URL_MINUS, "+").replace(BASE64URL_UNDERSCORE, "/");
  const padded = base64 + "=".repeat((JWT_BASE64_BLOCK_SIZE - (base64.length % JWT_BASE64_BLOCK_SIZE)) % JWT_BASE64_BLOCK_SIZE);
  try {
    return JSON.parse(atob(padded));
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof DOMException && error.name === "InvalidCharacterError")) return undefined;
    throw error;
  }
}

export function decodeJwtExp(token: string): JwtExpiry {
  const parts = token.split(".");
  if (parts.length !== JWT_SEGMENT_COUNT) return MALFORMED;
  const payload = readJwtPayload(parts[JWT_PAYLOAD_SEGMENT_INDEX]);
  if (!isRecord(payload)) return MALFORMED;
  if (payload.exp === undefined) return { status: JwtExpiryStatus.ABSENT };
  return isFiniteNumber(payload.exp) ? { status: JwtExpiryStatus.FOUND, exp: payload.exp } : MALFORMED;
}
