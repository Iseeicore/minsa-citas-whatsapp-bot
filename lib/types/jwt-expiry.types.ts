import type { JwtExpiryStatus } from "@/lib/enums/jwt-expiry-status";

export type JwtExpiry =
  { status: JwtExpiryStatus.FOUND; exp: number } | { status: JwtExpiryStatus.ABSENT } | { status: JwtExpiryStatus.MALFORMED };
