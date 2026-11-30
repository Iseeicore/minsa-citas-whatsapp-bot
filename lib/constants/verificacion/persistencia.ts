import type { SolicitudVerificacionChanges } from "@/lib/types/verificacion/solicitud-verificacion.types";

export const SOLICITUD_CHANGE_COLUMNS: ReadonlyArray<{ propertyKey: keyof SolicitudVerificacionChanges; columnName: string }> = [
  { propertyKey: "twofaId", columnName: "twofa_id" },
  { propertyKey: "tipoDocumento", columnName: "tipo_documento" },
  { propertyKey: "documentoCifrado", columnName: "documento_cifrado" },
  { propertyKey: "bearerCifrado", columnName: "bearer_cifrado" },
  { propertyKey: "credencialVenceEn", columnName: "credencial_vence_en" },
  { propertyKey: "hashNonceVinculo", columnName: "hash_nonce_vinculo" },
  { propertyKey: "nonceVinculoCifrado", columnName: "nonce_vinculo_cifrado" },
  { propertyKey: "venceVinculoEn", columnName: "vence_vinculo_en" },
  { propertyKey: "intentosDocumento", columnName: "intentos_documento" },
  { propertyKey: "intentosCodigo", columnName: "intentos_codigo" },
  { propertyKey: "reenviosCodigo", columnName: "reenvios_codigo" },
  { propertyKey: "intentosVinculo", columnName: "intentos_vinculo" },
];

export const SOLICITUD_COUNTER_KEYS: ReadonlySet<keyof SolicitudVerificacionChanges> = new Set([
  "intentosDocumento",
  "intentosCodigo",
  "reenviosCodigo",
  "intentosVinculo",
]);
