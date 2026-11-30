import { isFiniteNumber } from "@/lib/utils/type-guards";

export function isValidVerificacionGeneracion(candidateGeneracion: unknown): candidateGeneracion is number {
  return isFiniteNumber(candidateGeneracion) && Number.isSafeInteger(candidateGeneracion) && candidateGeneracion > 0;
}
