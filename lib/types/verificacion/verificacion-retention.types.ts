import type { VerificacionConfigErrorCode } from "@/lib/enums/verificacion/verificacion-config-error-code";
import type { VerificacionRetentionStatus } from "@/lib/enums/verificacion/verificacion-retention-status";

export type VerificacionRetentionResult =
  | { status: VerificacionRetentionStatus.VALID; milliseconds: number }
  | { status: VerificacionRetentionStatus.ABSENT }
  | { status: VerificacionRetentionStatus.INVALID; code: VerificacionConfigErrorCode.RETENTION };
