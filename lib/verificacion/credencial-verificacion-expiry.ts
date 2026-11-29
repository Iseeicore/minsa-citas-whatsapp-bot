import { SECOND_MS } from "@/lib/constants/limits/time-units";
import { JwtExpiryStatus } from "@/lib/enums/jwt-expiry-status";
import { decodeJwtExp } from "@/lib/utils/jwt-expiry";

export function getCredencialExpiryWithinSolicitud(token: string, solicitudExpiry: Date): Date {
  const expiry = decodeJwtExp(token);
  return expiry.status === JwtExpiryStatus.FOUND ? new Date(Math.min(expiry.exp * SECOND_MS, solicitudExpiry.getTime())) : solicitudExpiry;
}
