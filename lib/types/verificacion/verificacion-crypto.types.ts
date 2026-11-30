import type { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";

export type DatoProtegidoContext = { solicitudId: string; tipo: VerificacionProtectedDatoKind };

export type VerificacionCustody = {
  encryptDatoProtegido(valor: string, contexto: DatoProtegidoContext): string;
  decryptDatoProtegido(valor: string, contexto: DatoProtegidoContext): string;
};
