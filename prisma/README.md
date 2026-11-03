# Base de datos: migraciones, SQL y carga inicial

PostgreSQL 16. Cada cosa vive en un solo sitio:

| Carpeta | Qué lleva |
|---|---|
| `schema.prisma` | Tablas, columnas, índices y llaves que conoce Prisma |
| `migrations/` | Solo estructura: tablas, columnas, índices y restricciones |
| `sql/functions/` | Una función por archivo (`CREATE OR REPLACE FUNCTION`) |
| `sql/triggers/` | Los disparadores, agrupados por la función que llaman |
| `sql/comentarios.sql` | Descripción de esquemas, tablas y columnas; se edita a mano y es la única fuente de esos comentarios |
| `seeds/catalogos/` | Datos de referencia que el sistema necesita (estados, motivos, categorías con sus plazos, roles) |
| `seeds/eess/`, `seeds/dev/` | Padrón completo (`seeds/eess/establecimientos.sql`: datos y carga en un solo archivo) y datos de desarrollo; no van en la imagen |
| `tests/` | Pruebas SQL |
| `dba/` | Lo que corre solo un DBA, a mano (roles y permisos); ni el arranque ni `db:aplicar` lo leen |

## Instalación

El contenedor ejecuta los pasos 1 y 2 al arrancar, en ese orden. Se pueden repetir sin riesgo.

1. Aplicar las migraciones pendientes:

   ```bash
   npx prisma migrate deploy
   ```

2. Aplicar las funciones, los disparadores, los comentarios y las semillas de catálogo:

   ```bash
   npm run db:aplicar
   ```

   Corre en una sola transacción: si algo falla, no cambia nada.

3. Si el arranque falla con P3005, P3009 o P3018, `scripts/docker-entrypoint.sh` indica la migración y el siguiente paso. Resolverla (`prisma migrate resolve`) lo decide una persona después de leer la columna `logs` de `_prisma_migrations`.

Una base creada con migraciones anteriores a este esquema no se actualiza: Infraestructura la elimina y crea una nueva y vacía.

Esta entrega agrega seis migraciones; solo crean tablas, columnas e índices, y una base con datos los conserva:

| Migración | Qué agrega |
|---|---|
| `20261031120000_control_acceso_clave` | `gestion.control_acceso_clave`: intentos fallidos y bloqueo temporal del inicio de sesión |
| `20261031120100_auditoria` | El esquema `auditoria` con `evento`, `cambio_fila` y `recurso_accedido` |
| `20261031120200_bandeja_gestores` | `chatbot.incidencia_paciente.habilitado_gestores`: la incidencia entra a la bandeja común de gestores |
| `20261031120300_operaciones_iniciadas` | Índice de los eventos `INICIADO` para cerrar operaciones interrumpidas |
| `20261101121500_aceptacion_terminos_flujo` | `chatbot.aceptacion_terminos.flujo` (`CITA` o `DENUNCIA`) |
| `20261101130000_aceptacion_terminos_documento` | `chatbot.aceptacion_terminos.documento`: la aceptación se guarda por flujo, documento y versión |

## Carga inicial

La ejecuta un DBA con el usuario dueño de la base, una sola vez, después de que el contenedor arrancó. Ni las migraciones ni el arranque la ejecutan.

1. Cargar los hospitales de la primera etapa:

   ```sql
   SELECT catalogo.cargar_hospitales_fase_1();
   ```

2. Verificar que quedaron los 4 hospitales (deben salir 4 filas):

   ```sql
   SELECT codigo_renipress, nombre FROM catalogo.establecimiento_salud WHERE codigo_renipress IN ('6206', '5946', '6215', '33381');
   ```

3. Crear el usuario administrador con su correo y la huella Argon2id de su clave. La huella se genera fuera de la base; la clave nunca se envía:

   ```sql
   SELECT gestion.crear_administrador('<correo>', '<huella Argon2id>', 'Administrador');
   ```

   Resultado esperado: `1`. Devuelve `0` si el correo ya existía y no cambia nada. Falla si no se hizo el paso 1.

4. Verificar el usuario (debe salir una fila con `activo = true`):

   ```sql
   SELECT correo, activo FROM gestion.usuario_interno WHERE correo = '<correo>';
   ```

Los pasos 1 y 3 se pueden repetir sin riesgo.

## Auditoría

El esquema `auditoria` guarda evidencia de solo inserción: `evento` (cada hecho de una operación), `cambio_fila` (cada alta, cambio o borrado de las tablas de negocio auditadas) y `recurso_accedido` (lo que la API entregó en una respuesta). No está en `schema.prisma`: el bot no lo lee con Prisma.

- La API de gestión registra sus eventos solo con `auditoria.registrar_evento(evento, recursos)` y declara el evento de la operación con `set_config('app.auditoria', '{"evento_id":"..."}', true)`; los cambios de fila de esa transacción se cuelgan de él.
- Las escrituras del bot también se auditan: sin `app.auditoria`, el disparador crea un evento de la conexión (`BASE_DATOS`) sin inventar un autor.
- Una operación que quedó con su evento `INICIADO` sin cierre en su fase se cierra agregando un evento `INTERRUMPIDO` (motivo `SIN_CIERRE`), nunca borrando: lo hace `auditoria.cerrar_operaciones_interrumpidas(antigüedad, lote)`. El bot la llama al arrancar y después cada hora, con una hora de antigüedad. Tiene su propio candado: varias instancias o un cron de Infraestructura pueden llamarla a la vez sin cerrar dos veces. La retención de la auditoría está por decidir con Infraestructura.
- Modificar, borrar o vaciar una tabla de auditoría falla con `42501`. PostgreSQL no impide que el dueño de las tablas o un superusuario quite el disparador: la custodia real depende de quién tiene esas cuentas.

## Roles y permisos (paso del DBA, opcional)

Hoy una sola cuenta (la de `DATABASE_URL`) es dueña de todo y migra al arrancar; esto no cambia. `dba/roles.sql` lo corre un DBA con un superusuario (o un usuario con `CREATEROLE` dueño de la base), indicando la cuenta que migra. Se puede repetir sin riesgo:

```bash
psql -v dueno=<usuario de DATABASE_URL> -f prisma/dba/roles.sql
```

Crea cinco roles sin inicio de sesión:

| Rol | Para qué |
|---|---|
| `chatbot_auditoria_propietario` | Dueño del esquema `auditoria`, de sus tablas y funciones. Nadie inicia sesión con él |
| `chatbot_auditoria_ingesta` | Solo ejecuta `auditoria.registrar_evento`; no escribe directo en las tablas ni las lee |
| `chatbot_auditoria_lector` | Solo consulta las tablas de `auditoria` |
| `chatbot_app_crud` | Lee y escribe las tablas de `catalogo`, `chatbot`, `gestion` e `ia`, usa sus secuencias y ejecuta sus funciones; incluye la ingesta de auditoría |
| `chatbot_app_admin` | Lo mismo que `chatbot_app_crud`, con opción de delegarlo (`WITH GRANT OPTION`); no es dueño, superusuario ni crea roles |

Los usuarios con inicio de sesión los crea el DBA, uno por persona o servicio, dentro de un rol de grupo:

```sql
CREATE ROLE <usuario_api> LOGIN PASSWORD '<clave generada>' IN ROLE chatbot_app_crud;
CREATE ROLE <usuario_consulta> LOGIN PASSWORD '<clave generada>' IN ROLE chatbot_auditoria_lector;
```

Qué cambia si se adopta:

- La cuenta que migra pasa a ser miembro de `chatbot_auditoria_propietario`; sin eso, `db:aplicar` no puede reemplazar las funciones ni los disparadores de `auditoria` y el arranque falla.
- `PUBLIC` pierde el acceso al esquema `auditoria` y la ejecución de sus funciones. Los disparadores siguen funcionando para cualquier usuario.
- Una cuenta que hoy usa la base sin ser la dueña deja de poder ejecutar `registrar_evento` hasta que se le dé `chatbot_app_crud` o `chatbot_auditoria_ingesta`.

Una base donde ya se corrió el migrador propio de la API de gestión (tabla `gestion.migracion_denuncias` y disparadores `trg_*denuncias*`) no se adapta: sus objetos de auditoría tienen otro dueño y duplicarían la auditoría. Se borra y se arma de nuevo.

## ¿Cómo se cambia una regla de negocio de la base?

Nunca se manda la query a mano con `psql` ni se edita una migración ya aplicada (cambia su checksum). Cada cosa se cambia en su archivo y se despliega:

| Qué cambia | Dónde |
|---|---|
| El cuerpo de una función | Su archivo en `sql/functions/` |
| Un tope, un mínimo o un día de una regla | Es un argumento del disparador (`sql/triggers/<función>.sql`) o un parámetro de la función; nunca va escrito dentro del cuerpo |
| Un valor de catálogo (por ejemplo el plazo de una categoría) | Su archivo en `seeds/catalogos/` |
| Una tabla, columna, índice o restricción | Una migración nueva: `npx prisma migrate dev --create-only --name <que_cambia>` |
| La firma de una función, o quitarle un valor por defecto | Una migración nueva con `DROP FUNCTION IF EXISTS <firma anterior>`; después se edita el archivo |

Pasos:

1. Editar el archivo, o crear la migración.
2. Actualizar la prueba de `tests/` que cubre esa regla.
3. Desplegar. El arranque aplica los cambios.
4. Confirmar la definición vigente de una función; debe salir la versión nueva:

   ```sql
   SELECT pg_get_functiondef('catalogo.sumar_dias_habiles(timestamptz, integer)'::regprocedure);
   ```

## Mantenimiento

- Toda tabla y columna nueva lleva su `COMMENT ON` en `sql/comentarios.sql`, escrito a mano.
- Un rol o un valor de catálogo no se borra: se retira con `activo = false`.
- Cada alta, cambio o borrado de negocio de una incidencia avisa por el canal `minsa_incidencias_cambio` (`chatbot.fn_notificar_cambio_incidencia`), después del commit y solo con el área y la categoría de antes y de después; lo escucha la API de gestión, que comprueba la marca `minsa-incidencias:eventos-v3` del comentario de la función.
- La purga de sesiones (`chatbot.purgar_sesiones_inactivas`) la programa Infraestructura (`pg_cron` o el cron del servidor); hoy nadie la llama.

| Comando | Qué hace |
|---|---|
| `npx prisma migrate deploy` | Aplica las migraciones pendientes |
| `npm run db:aplicar` | Aplica `sql/` y `seeds/catalogos/` |
| `npm run db:seed:eess` | Carga el padrón de establecimientos con `seeds/eess/establecimientos.sql` en una sola transacción; repetirlo no crea nada nuevo. Solo en bases que terminan en `_desechable`, `_dev` o `_local`, o con `--base-real=<base>` (necesita `psql`) |
| `npm run smoke:postgres` | Pruebas de humo con Prisma Client contra una base armada |
