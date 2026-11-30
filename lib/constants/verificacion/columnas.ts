import { Prisma } from "@prisma/client";

export const SOLICITUD_VERIFICACION_SQL_COLUMNS = Prisma.sql`
  id, wa_id AS "waId", proposito, operacion_id AS "operacionId", generacion, version_fila AS "versionFila",
  estado, estado_reanudacion AS "estadoReanudacion", hash_token_inicio AS "hashTokenInicio",
  hash_sesion_web AS "hashSesionWeb", sesion_web_creada_en AS "sesionWebCreadaEn", nonce_vinculo_cifrado AS "nonceVinculoCifrado",
  hash_nonce_vinculo AS "hashNonceVinculo", vence_vinculo_en AS "venceVinculoEn", twofa_id AS "twofaId",
  tipo_documento AS "tipoDocumento", documento_cifrado AS "documentoCifrado", bearer_cifrado AS "bearerCifrado",
  credencial_vence_en AS "credencialVenceEn", intentos_documento AS "intentosDocumento",
  intentos_codigo AS "intentosCodigo", reenvios_codigo AS "reenviosCodigo", intentos_vinculo AS "intentosVinculo",
  vence_en AS "venceEn", completada_en AS "completadaEn", custodia_purgada_en AS "custodiaPurgadaEn",
  fecha_creacion AS "fechaCreacion", fecha_modificacion AS "fechaModificacion",
  usuario_creacion AS "usuarioCreacion", usuario_modificacion AS "usuarioModificacion"`;
