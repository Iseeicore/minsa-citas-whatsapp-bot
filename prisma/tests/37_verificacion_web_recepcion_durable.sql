\set ON_ERROR_STOP on
\set QUIET on

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION pg_temp.espera_error(p_sql text, p_estado text, p_nombre text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_estado THEN RETURN; END IF;
    RAISE EXCEPTION 'PRUEBA %: estado esperado %, recibido %', p_nombre, p_estado, SQLSTATE;
  END;
  RAISE EXCEPTION 'PRUEBA %: la operacion debia rechazarse', p_nombre;
END;
$$;

INSERT INTO chatbot.solicitud_verificacion (id, wa_id, proposito, operacion_id, generacion, estado_reanudacion, hash_token_inicio, vence_en)
VALUES ('27000000-0000-4000-8000-000000000001', 't27-chat', 'CITA', '27000000-0000-4000-8000-000000000002', 1,
  'cita_awaiting_distrito_ai', repeat('a', 64), clock_timestamp() + interval '10 minutes');

SELECT pg_temp.espera_error($q$UPDATE chatbot.solicitud_verificacion SET proposito = 'OTRO' WHERE wa_id = 't27-chat'$q$, '23514', 'V01 proposito cerrado');
SELECT pg_temp.espera_error($q$UPDATE chatbot.solicitud_verificacion SET hash_token_inicio = 'token-claro' WHERE wa_id = 't27-chat'$q$, '23514', 'V02 enlace solo por huella');
SELECT pg_temp.espera_error($q$UPDATE chatbot.solicitud_verificacion SET sesion_web_creada_en = clock_timestamp() WHERE wa_id = 't27-chat'$q$, '23514', 'V03 sesion web completa');
SELECT pg_temp.espera_error($q$UPDATE chatbot.solicitud_verificacion SET estado = 'COMPLETADA' WHERE wa_id = 't27-chat'$q$, '23514', 'V04 resultado vinculado exige custodia y fecha');

INSERT INTO chatbot.entrada_durable_whatsapp (id, clave_deduplicacion, clave_orden, contenido_cifrado)
VALUES ('27000000-0000-4000-8000-000000000003', repeat('b', 64), repeat('c', 64), 'v1.' || repeat('A', 16) || '.YQ.' || repeat('A', 22));

SELECT pg_temp.espera_error($q$UPDATE chatbot.entrada_durable_whatsapp SET intentos = -1 WHERE id = '27000000-0000-4000-8000-000000000003'$q$, '23514', 'D01 intentos no negativos');
SELECT pg_temp.espera_error($q$UPDATE chatbot.entrada_durable_whatsapp SET estado = 'FALLIDA' WHERE id = '27000000-0000-4000-8000-000000000003'$q$, '23514', 'D02 fallo terminal destruye custodia');
SELECT pg_temp.espera_error($q$UPDATE chatbot.entrada_durable_whatsapp SET clave_orden = 'BSUID-claro' WHERE id = '27000000-0000-4000-8000-000000000003'$q$, '23514', 'D03 orden solo por huella');
SELECT pg_temp.espera_error($q$UPDATE chatbot.entrada_durable_whatsapp SET contenido_cifrado = 'v1.' || repeat('A', 16) || '.' || repeat('A', 43692) || '.' || repeat('A', 22) WHERE id = '27000000-0000-4000-8000-000000000003'$q$, '23514', 'D04 limite de custodia');
SELECT pg_temp.espera_error($q$INSERT INTO chatbot.entrada_durable_whatsapp (clave_deduplicacion, clave_orden, contenido_cifrado) VALUES (repeat('b', 64), repeat('d', 64), 'v1.' || repeat('A', 16) || '.YQ.' || repeat('A', 22))$q$, '23505', 'D05 deduplicacion durable');

UPDATE chatbot.entrada_durable_whatsapp SET estado = 'FALLIDA', intentos = 10, contenido_cifrado = NULL, fallida_en = clock_timestamp()
WHERE id = '27000000-0000-4000-8000-000000000003';

SELECT pg_temp.espera_error($q$INSERT INTO chatbot.progreso_enmascarado_mensaje (id, corte_en, ultima_fecha) VALUES ('t27-incompleto', clock_timestamp(), clock_timestamp())$q$, '23514', 'H01 cursor atomico');

INSERT INTO chatbot.limite_verificacion (ambito, clave_hash, utilizados, vence_en)
VALUES ('CANJE', repeat('d', 64), 1, clock_timestamp() + interval '1 minute');
INSERT INTO chatbot.limite_verificacion (ambito, clave_hash, utilizados, vence_en)
VALUES ('CONSULTA_SESION', repeat('f', 64), 1, clock_timestamp() + interval '1 minute'),
       ('AUTENTICACION_WORKER', repeat('f', 64), 1, clock_timestamp() + interval '1 minute');
SELECT pg_temp.espera_error($q$UPDATE chatbot.limite_verificacion SET utilizados = -1 WHERE clave_hash = repeat('d', 64)$q$, '23514', 'L01 reservas no negativas');
SELECT pg_temp.espera_error($q$UPDATE chatbot.limite_verificacion SET clave_hash = 'emisor-claro' WHERE clave_hash = repeat('d', 64)$q$, '23514', 'L02 agrupacion solo por huella');
SELECT pg_temp.espera_error($q$UPDATE chatbot.limite_verificacion SET ambito = 'OTRO' WHERE clave_hash = repeat('d', 64)$q$, '23514', 'L03 ambito cerrado');

INSERT INTO chatbot.secuencia_verificacion (hash_emisor, proposito, ultima_generacion)
VALUES (repeat('e', 64), 'CITA', 1);
SELECT pg_temp.espera_error($q$UPDATE chatbot.secuencia_verificacion SET ultima_generacion = 0 WHERE hash_emisor = repeat('e', 64)$q$, '23514', 'G01 generaciones positivas');
SELECT pg_temp.espera_error($q$UPDATE chatbot.secuencia_verificacion SET hash_emisor = 'emisor-claro' WHERE hash_emisor = repeat('e', 64)$q$, '23514', 'G02 emisor solo por huella');
SELECT pg_temp.espera_error($q$UPDATE chatbot.secuencia_verificacion SET proposito = 'OTRO' WHERE hash_emisor = repeat('e', 64)$q$, '23514', 'G03 proposito cerrado');

INSERT INTO chatbot.usuario (id, wa_id) VALUES ('37000000-0000-4000-8000-000000000001', 't37-emisor-ficticio');
INSERT INTO chatbot.mensaje (id, usuario_id, direccion_mensaje_id, tipo_mensaje_id, fecha_hora, entrada_durable)
VALUES ('37000000-0000-4000-8000-000000000002', '37000000-0000-4000-8000-000000000001', 1, 1, clock_timestamp(), true),
  ('37000000-0000-4000-8000-000000000003', '37000000-0000-4000-8000-000000000001', 1, 1, clock_timestamp(), DEFAULT);

DO $$
BEGIN
  ASSERT (SELECT estado = 'FALLIDA' AND contenido_cifrado IS NULL AND fallida_en IS NOT NULL AND version_fila > 1
    FROM chatbot.entrada_durable_whatsapp WHERE id = '27000000-0000-4000-8000-000000000003'), 'D06 fallo terminal auditado';
  ASSERT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'chatbot' AND indexname = 'ix_solicitud_verificacion_custodia'), 'I01 indice de purga';
  ASSERT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'chatbot' AND indexname = 'ix_entrada_durable_whatsapp_orden'), 'I02 indice de orden';
  ASSERT (SELECT utilizados = 1 FROM chatbot.limite_verificacion WHERE clave_hash = repeat('d', 64)), 'L04 reserva compartida valida';
  ASSERT (SELECT count(*) = 2 FROM chatbot.limite_verificacion WHERE clave_hash = repeat('f', 64)), 'L05 ambitos de consulta y worker separados';
  ASSERT (SELECT ultima_generacion = 1 FROM chatbot.secuencia_verificacion WHERE hash_emisor = repeat('e', 64)), 'G04 continuidad de generacion';
  ASSERT (SELECT entrada_durable AND procesado_en IS NULL FROM chatbot.mensaje WHERE id = '37000000-0000-4000-8000-000000000002'), 'M01 marca durable explicita';
  ASSERT (SELECT NOT entrada_durable FROM chatbot.mensaje WHERE id = '37000000-0000-4000-8000-000000000003'), 'M02 marca heredada por defecto';
END;
$$;

ROLLBACK;
\echo PRUEBAS DE VERIFICACION WEB Y RECEPCION DURABLE PASARON
