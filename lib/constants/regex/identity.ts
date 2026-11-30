import { OTP_MIN_LENGTH, OTP_MAX_LENGTH } from "@/lib/constants/limits/identity";
export const DNI_DIGITS = /^\d{8}$/;
export const DNI_OR_CARNET_DIGITS = /^\d{8,9}$/;
export const OTP_DIGITS = new RegExp(`^\\d{${OTP_MIN_LENGTH},${OTP_MAX_LENGTH}}$`);
