import {
  VERIFICACION_IV_BYTES,
  VERIFICACION_ENVELOPE_SIZE_FACTOR,
  VERIFICACION_MAX_PROTECTED_BYTES,
  VERIFICACION_MAX_WHATSAPP_ENTRADA_BYTES,
  VERIFICACION_TAG_BYTES,
} from "@/lib/constants/limits/verificacion";
import { VERIFICACION_BASE64URL_PATTERN } from "@/lib/constants/regex/verificacion";
import {
  VERIFICACION_ENVELOPE_SEPARATOR,
  VERIFICACION_ENVELOPE_VERSION,
  VERIFICACION_TOKEN_ENCODING,
} from "@/lib/constants/verificacion/crypto";
import { z } from "zod";

const canonicalBase64UrlPartSchema = z
  .string()
  .regex(VERIFICACION_BASE64URL_PATTERN)
  .transform((parteCodificada) => ({ parteCodificada, bytes: Buffer.from(parteCodificada, VERIFICACION_TOKEN_ENCODING) }))
  .refine(({ parteCodificada, bytes }) => bytes.toString(VERIFICACION_TOKEN_ENCODING) === parteCodificada)
  .transform(({ bytes }) => bytes);

function createEncryptedVerificacionEnvelopeSchema(limiteContenidoBytes: number) {
  return z
    .string()
    .max(limiteContenidoBytes * VERIFICACION_ENVELOPE_SIZE_FACTOR)
    .transform((sobreCifrado) => sobreCifrado.split(VERIFICACION_ENVELOPE_SEPARATOR))
    .pipe(
      z.tuple([
        z.literal(VERIFICACION_ENVELOPE_VERSION),
        canonicalBase64UrlPartSchema.refine((vector) => vector.length === VERIFICACION_IV_BYTES),
        canonicalBase64UrlPartSchema.refine((contenido) => contenido.length <= limiteContenidoBytes),
        canonicalBase64UrlPartSchema.refine((etiqueta) => etiqueta.length === VERIFICACION_TAG_BYTES),
      ]),
    )
    .transform(([, vector, contenido, etiqueta]) => ({ vector, contenido, etiqueta }));
}

export const verificacionEncryptedEnvelopeSchema = createEncryptedVerificacionEnvelopeSchema(VERIFICACION_MAX_PROTECTED_BYTES);
export const whatsappEncryptedEntradaSchema = createEncryptedVerificacionEnvelopeSchema(VERIFICACION_MAX_WHATSAPP_ENTRADA_BYTES);

export function isValidEncryptedVerificacionEnvelope(sobreCifrado: unknown): sobreCifrado is string {
  return verificacionEncryptedEnvelopeSchema.safeParse(sobreCifrado).success;
}
