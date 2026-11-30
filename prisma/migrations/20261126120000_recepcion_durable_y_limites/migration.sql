BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS chatbot.limite_verificacion (
  ambito TEXT NOT NULL, clave_hash VARCHAR(64) NOT NULL, utilizados INTEGER NOT NULL DEFAULT 0,
  vence_en TIMESTAMPTZ(3) NOT NULL,
  fecha_creacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_creacion TEXT NOT NULL DEFAULT CURRENT_USER,
  fecha_modificacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_modificacion TEXT NOT NULL DEFAULT CURRENT_USER,
  version_fila INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT pk_limite_verificacion PRIMARY KEY (ambito, clave_hash),
  CONSTRAINT ck_limite_verificacion_valores CHECK (utilizados >= 0 AND clave_hash ~ '^[0-9a-f]{64}$'
    AND ambito IN ('EMISION', 'VINCULACION', 'CANJE', 'CONSULTA_SESION', 'AUTENTICACION_WORKER', 'DOCUMENTO', 'CODIGO', 'REENVIO'))
);
CREATE INDEX IF NOT EXISTS ix_limite_verificacion_vence ON chatbot.limite_verificacion(vence_en);

CREATE TABLE IF NOT EXISTS chatbot.secuencia_verificacion (
  hash_emisor VARCHAR(64) NOT NULL, proposito TEXT NOT NULL, ultima_generacion INTEGER NOT NULL,
  fecha_creacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_creacion TEXT NOT NULL DEFAULT CURRENT_USER,
  fecha_modificacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_modificacion TEXT NOT NULL DEFAULT CURRENT_USER,
  version_fila INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT pk_secuencia_verificacion PRIMARY KEY (hash_emisor, proposito),
  CONSTRAINT ck_secuencia_verificacion_valores CHECK (ultima_generacion > 0 AND hash_emisor ~ '^[0-9a-f]{64}$' AND proposito IN ('CITA', 'REFERENCIAS'))
);

CREATE TABLE IF NOT EXISTS chatbot.entrada_durable_whatsapp (
  id UUID NOT NULL DEFAULT gen_random_uuid(), orden_recepcion BIGINT GENERATED ALWAYS AS IDENTITY,
  clave_deduplicacion VARCHAR(64) NOT NULL, clave_orden VARCHAR(64) NOT NULL, contenido_cifrado TEXT, mensaje_meta_id TEXT,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE', intentos INTEGER NOT NULL DEFAULT 0, version_reclamo INTEGER NOT NULL DEFAULT 0,
  token_reclamo UUID, reclamo_vence_en TIMESTAMPTZ(3), disponible_en TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completada_en TIMESTAMPTZ(3), fallida_en TIMESTAMPTZ(3), fecha_creacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_creacion TEXT NOT NULL DEFAULT CURRENT_USER, fecha_modificacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_modificacion TEXT NOT NULL DEFAULT CURRENT_USER,
  version_fila INTEGER NOT NULL DEFAULT 1,

  CONSTRAINT pk_entrada_durable_whatsapp PRIMARY KEY (id),
  CONSTRAINT ck_entrada_durable_whatsapp_valores CHECK (clave_deduplicacion ~ '^[0-9a-f]{64}$' AND clave_orden ~ '^[0-9a-f]{64}$' AND intentos >= 0 AND version_reclamo >= 0
    AND estado IN ('PENDIENTE', 'PROCESANDO', 'COMPLETADA', 'FALLIDA')),
  CONSTRAINT ck_entrada_durable_whatsapp_custodia CHECK ((estado = 'COMPLETADA' AND contenido_cifrado IS NULL AND completada_en IS NOT NULL AND fallida_en IS NULL)
    OR (estado = 'FALLIDA' AND contenido_cifrado IS NULL AND fallida_en IS NOT NULL AND completada_en IS NULL)
    OR (estado IN ('PENDIENTE', 'PROCESANDO') AND contenido_cifrado IS NOT NULL AND completada_en IS NULL AND fallida_en IS NULL
      AND contenido_cifrado ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{21}[AQgw]$')),
  CONSTRAINT ck_entrada_durable_whatsapp_reclamo CHECK ((estado = 'PROCESANDO' AND token_reclamo IS NOT NULL AND reclamo_vence_en IS NOT NULL)
    OR (estado <> 'PROCESANDO' AND token_reclamo IS NULL AND reclamo_vence_en IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_entrada_durable_whatsapp_clave ON chatbot.entrada_durable_whatsapp(clave_deduplicacion);
CREATE UNIQUE INDEX IF NOT EXISTS uq_entrada_durable_whatsapp_orden ON chatbot.entrada_durable_whatsapp(orden_recepcion);
CREATE INDEX IF NOT EXISTS ix_entrada_durable_whatsapp_pendiente ON chatbot.entrada_durable_whatsapp(estado, disponible_en);
CREATE INDEX IF NOT EXISTS ix_entrada_durable_whatsapp_reclamo ON chatbot.entrada_durable_whatsapp(reclamo_vence_en);

ALTER TABLE chatbot.mensaje ADD COLUMN IF NOT EXISTS entrada_durable BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE chatbot.limite_verificacion DROP CONSTRAINT IF EXISTS ck_limite_verificacion_version;
ALTER TABLE chatbot.limite_verificacion ADD CONSTRAINT ck_limite_verificacion_version CHECK (version_fila > 0);
ALTER TABLE chatbot.secuencia_verificacion DROP CONSTRAINT IF EXISTS ck_secuencia_verificacion_version;
ALTER TABLE chatbot.secuencia_verificacion ADD CONSTRAINT ck_secuencia_verificacion_version CHECK (version_fila > 0);
ALTER TABLE chatbot.entrada_durable_whatsapp DROP CONSTRAINT IF EXISTS ck_entrada_durable_whatsapp_version;
ALTER TABLE chatbot.entrada_durable_whatsapp ADD CONSTRAINT ck_entrada_durable_whatsapp_version CHECK (version_fila > 0);

ALTER TABLE chatbot.entrada_durable_whatsapp DROP CONSTRAINT IF EXISTS ck_entrada_durable_whatsapp_tamano;
ALTER TABLE chatbot.entrada_durable_whatsapp ADD CONSTRAINT ck_entrada_durable_whatsapp_tamano
  CHECK (contenido_cifrado IS NULL OR length(split_part(contenido_cifrado, '.', 3)) BETWEEN 2 AND 43691);

CREATE INDEX IF NOT EXISTS ix_entrada_durable_whatsapp_fecha ON chatbot.entrada_durable_whatsapp(fecha_creacion);
CREATE INDEX IF NOT EXISTS ix_entrada_durable_whatsapp_orden ON chatbot.entrada_durable_whatsapp(clave_orden, orden_recepcion) WHERE estado IN ('PENDIENTE', 'PROCESANDO');

CREATE TABLE IF NOT EXISTS chatbot.progreso_enmascarado_mensaje (
  id TEXT NOT NULL, corte_en TIMESTAMPTZ(3) NOT NULL, ultima_fecha TIMESTAMPTZ(3), ultimo_id UUID, completado_en TIMESTAMPTZ(3),
  version_fila INTEGER NOT NULL DEFAULT 1, fecha_creacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_creacion TEXT NOT NULL DEFAULT CURRENT_USER, fecha_modificacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usuario_modificacion TEXT NOT NULL DEFAULT CURRENT_USER,
  CONSTRAINT pk_progreso_enmascarado_mensaje PRIMARY KEY (id),
  CONSTRAINT ck_progreso_enmascarado_mensaje_valores CHECK (length(btrim(id)) > 0 AND version_fila > 0
    AND ((ultima_fecha IS NULL AND ultimo_id IS NULL) OR (ultima_fecha IS NOT NULL AND ultimo_id IS NOT NULL)))
);

COMMIT;
