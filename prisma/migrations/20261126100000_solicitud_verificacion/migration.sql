BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS chatbot.solicitud_verificacion (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    wa_id TEXT NOT NULL,
    proposito TEXT NOT NULL,
    operacion_id UUID NOT NULL,
    generacion INTEGER NOT NULL,
    version_fila INTEGER NOT NULL DEFAULT 1,
    estado TEXT NOT NULL DEFAULT 'PENDIENTE_DOCUMENTO',
    estado_reanudacion TEXT NOT NULL,
    hash_token_inicio VARCHAR(64) NOT NULL,
    hash_nonce_vinculo VARCHAR(64),
    hash_sesion_web VARCHAR(64),
    sesion_web_creada_en TIMESTAMPTZ(3),
    nonce_vinculo_cifrado TEXT,
    vence_vinculo_en TIMESTAMPTZ(3),
    twofa_id TEXT,
    tipo_documento TEXT,
    documento_cifrado TEXT,
    bearer_cifrado TEXT,
    credencial_vence_en TIMESTAMPTZ(3),
    intentos_documento INTEGER NOT NULL DEFAULT 0,
    intentos_codigo INTEGER NOT NULL DEFAULT 0,
    reenvios_codigo INTEGER NOT NULL DEFAULT 0,
    intentos_vinculo INTEGER NOT NULL DEFAULT 0,
    vence_en TIMESTAMPTZ(3) NOT NULL,
    completada_en TIMESTAMPTZ(3),
    custodia_purgada_en TIMESTAMPTZ(3),
    fecha_creacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    usuario_creacion TEXT NOT NULL DEFAULT CURRENT_USER,
    fecha_modificacion TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    usuario_modificacion TEXT NOT NULL DEFAULT CURRENT_USER,
    CONSTRAINT pk_solicitud_verificacion PRIMARY KEY (id)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_proposito;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_proposito
    CHECK (proposito IN ('CITA', 'REFERENCIAS'));

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_estado;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_estado CHECK (estado IN (
    'PENDIENTE_DOCUMENTO', 'ESPERANDO_CODIGO', 'VERIFICADA_PENDIENTE_VINCULO',
    'COMPLETADA', 'CANCELADA', 'VENCIDA', 'REEMPLAZADA', 'BLOQUEADA'
));

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_identificadores;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_identificadores
    CHECK (length(btrim(wa_id)) > 0 AND length(btrim(estado_reanudacion)) > 0);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_version;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_version
    CHECK (generacion > 0 AND version_fila > 0);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_contadores;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_contadores
    CHECK (intentos_documento >= 0 AND intentos_codigo >= 0 AND reenvios_codigo >= 0 AND intentos_vinculo >= 0);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_hashes;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_hashes CHECK (
    hash_token_inicio ~ '^[0-9a-f]{64}$' AND (hash_nonce_vinculo IS NULL OR hash_nonce_vinculo ~ '^[0-9a-f]{64}$')
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_documento;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_documento CHECK (
    (tipo_documento IS NULL OR tipo_documento IN ('01', '03'))
    AND (documento_cifrado IS NULL OR length(btrim(documento_cifrado)) > 0)
    AND (bearer_cifrado IS NULL OR length(btrim(bearer_cifrado)) > 0)
    AND (twofa_id IS NULL OR length(btrim(twofa_id)) > 0)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_documento_cifrado;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_documento_cifrado CHECK (
    documento_cifrado IS NULL OR (
        documento_cifrado ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{21}[AQgw]$'
        AND length(split_part(documento_cifrado, '.', 3)) BETWEEN 2 AND 21846
    )
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_bearer_cifrado;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_bearer_cifrado CHECK (
    bearer_cifrado IS NULL OR (
        bearer_cifrado ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{21}[AQgw]$'
        AND length(split_part(bearer_cifrado, '.', 3)) BETWEEN 2 AND 21846
    )
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_vigencia;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_vigencia CHECK (
    vence_en > fecha_creacion
    AND (vence_vinculo_en IS NULL OR (vence_vinculo_en > fecha_creacion AND vence_vinculo_en <= vence_en))
    AND (completada_en IS NULL OR (completada_en >= fecha_creacion AND completada_en < vence_en))
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_desafio;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_desafio CHECK (
    estado <> 'ESPERANDO_CODIGO' OR (twofa_id IS NOT NULL AND tipo_documento IS NOT NULL AND documento_cifrado IS NOT NULL)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_contexto;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_contexto CHECK (
    estado NOT IN ('VERIFICADA_PENDIENTE_VINCULO', 'COMPLETADA') OR custodia_purgada_en IS NOT NULL
    OR (twofa_id IS NULL AND tipo_documento IS NOT NULL AND documento_cifrado IS NOT NULL
        AND bearer_cifrado IS NOT NULL AND credencial_vence_en IS NOT NULL
        AND hash_nonce_vinculo IS NOT NULL AND vence_vinculo_en IS NOT NULL
        AND vence_vinculo_en <= credencial_vence_en)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_completada;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_completada
    CHECK ((estado = 'COMPLETADA') = (completada_en IS NOT NULL));

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_vinculo_vigente;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_vinculo_vigente CHECK (
    estado <> 'COMPLETADA' OR custodia_purgada_en IS NOT NULL
    OR (completada_en < vence_vinculo_en AND completada_en < credencial_vence_en)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_verificacion_hash_token_inicio ON chatbot.solicitud_verificacion(hash_token_inicio);
CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_verificacion_hash_nonce_vinculo ON chatbot.solicitud_verificacion(hash_nonce_vinculo);
CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_verificacion_generacion ON chatbot.solicitud_verificacion(wa_id, proposito, generacion);
CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_verificacion_activa ON chatbot.solicitud_verificacion(wa_id, proposito)
    WHERE estado IN ('PENDIENTE_DOCUMENTO', 'ESPERANDO_CODIGO', 'VERIFICADA_PENDIENTE_VINCULO');
CREATE INDEX IF NOT EXISTS ix_solicitud_verificacion_estado_vence ON chatbot.solicitud_verificacion(estado, vence_en);

CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_verificacion_hash_sesion_web ON chatbot.solicitud_verificacion(hash_sesion_web);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_sesion_web;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_sesion_web CHECK (
  (hash_sesion_web IS NULL AND sesion_web_creada_en IS NULL)
  OR (hash_sesion_web IS NOT NULL AND hash_sesion_web ~ '^[0-9a-f]{64}$' AND sesion_web_creada_en IS NOT NULL
    AND sesion_web_creada_en >= fecha_creacion AND sesion_web_creada_en < vence_en)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_nonce_cifrado;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_nonce_cifrado CHECK (
  nonce_vinculo_cifrado IS NULL OR (hash_nonce_vinculo IS NOT NULL
    AND nonce_vinculo_cifrado ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{21}[AQgw]$'
    AND length(split_part(nonce_vinculo_cifrado, '.', 3)) BETWEEN 2 AND 21846)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_cierre;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_cierre CHECK (
  estado NOT IN ('CANCELADA', 'VENCIDA', 'REEMPLAZADA', 'BLOQUEADA')
  OR (twofa_id IS NULL AND tipo_documento IS NULL AND documento_cifrado IS NULL
    AND bearer_cifrado IS NULL AND credencial_vence_en IS NULL AND hash_nonce_vinculo IS NULL
    AND vence_vinculo_en IS NULL AND nonce_vinculo_cifrado IS NULL
    AND hash_sesion_web IS NULL AND sesion_web_creada_en IS NULL)
);

ALTER TABLE chatbot.solicitud_verificacion DROP CONSTRAINT IF EXISTS ck_solicitud_verificacion_custodia_purgada;
ALTER TABLE chatbot.solicitud_verificacion ADD CONSTRAINT ck_solicitud_verificacion_custodia_purgada CHECK (
  custodia_purgada_en IS NULL OR (estado = 'COMPLETADA' AND completada_en IS NOT NULL AND custodia_purgada_en >= completada_en
    AND twofa_id IS NULL AND tipo_documento IS NULL AND documento_cifrado IS NULL AND bearer_cifrado IS NULL
    AND credencial_vence_en IS NULL AND hash_nonce_vinculo IS NULL AND vence_vinculo_en IS NULL
    AND nonce_vinculo_cifrado IS NULL AND hash_sesion_web IS NULL AND sesion_web_creada_en IS NULL)
);

CREATE INDEX IF NOT EXISTS ix_solicitud_verificacion_vence ON chatbot.solicitud_verificacion(vence_en);
CREATE INDEX IF NOT EXISTS ix_solicitud_verificacion_custodia ON chatbot.solicitud_verificacion(vence_en) WHERE estado = 'COMPLETADA' AND custodia_purgada_en IS NULL;

COMMIT;
