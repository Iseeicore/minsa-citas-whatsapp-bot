# Bot de citas MINSA

Bot de WhatsApp que atiende a la ciudadanía para agendar citas médicas en el MINSA. Está hecho con Next.js, Prisma y PostgreSQL, y se despliega con Docker. El detalle para infraestructura está en [docs/despliegue-minsa.md](docs/despliegue-minsa.md).

## Requisitos

- Docker
- PostgreSQL 16, con las extensiones `pg_trgm` y `unaccent` (paquete `contrib`)
- La imagen se construye con Node.js 22 dentro; el servidor no necesita Node.js

## Variables de entorno

Crea un archivo `.env` en la raíz con este contenido:

```bash
# Base de datos
DATABASE_ENABLED=true
DATABASE_URL=

# MINSA
MINSA_API_HOST=
MINSA_INTEGRATION_SECRET=
MINSA_CONVERSATION_ID_PLACEHOLDER=
MINSA_DIGITAL_APP_URL=
SANDBOX_USE_REAL_MINSA=true
CITA_ALLOWED_DEPARTAMENTOS=

# WhatsApp (Meta)
META_APP_SECRET=
META_WEBHOOK_VERIFY_TOKEN=
META_ACCESS_TOKEN=
META_PHONE_NUMBER_ID=
META_GRAPH_API_VERSION=v21.0

# IA
AI_PROVIDER=gemini
GOOGLE_CLIENT_API=
GOOGLE_AI_MODEL=gemini-3.6-flash
GOOGLE_AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta
SANDBOX_USE_REAL_AI=true

# Chat-bot (Sandbox)
SANDBOX_ENABLED=true
SANDBOX_ALLOWED_ORIGINS=
SANDBOX_SHARED_SECRET=
SANDBOX_PAGE_ENABLED=

# Banderas
INCIDENCIAS_ENABLED=false
REFERENCIAS_ENABLED=false
TERMINOS_ENABLED=false
TERMINOS_URL=

# Verificación web de identidad
WEB_VERIFICATION_ENABLED=false
DURABLE_INBOX_ENABLED=false
MINSA_RESPONDE_PUBLIC_URL=
WEB_VERIFICATION_ENCRYPTION_KEY=
WHATSAPP_PUBLIC_PHONE_NUMBER=
WEB_VERIFICATION_WORKER_SECRET=
WEB_VERIFICATION_WORKER_INTERVAL_MS=
WEB_VERIFICATION_WORKER_BATCH_SIZE=
WEB_VERIFICATION_WORKER_TIMEOUT_MS=
WEB_VERIFICATION_RETENTION_SECONDS=

# Imágenes de evidencia
EVIDENCE_IMAGE_MAX_MB=5
MEDIA_STORAGE_BASE_URL=
MEDIA_STORAGE_TOKEN=
MEDIA_STORAGE_TIMEOUT_MS=10000

# Logs
LOG_LEVEL=info
LOG_TO_FILE=false
LOG_DIR=logs

# Perímetro, candado de turno y puerto publicado (opcionales)
INBOUND_RATE_LIMIT=
TURN_PROCESS_LOCK_TIMEOUT_MS=30000
TURN_LOCK_TIMEOUT_MS=10000
TURN_LOCK_MAX_CONCURRENCY=4
TURN_DB_LOCK=
HOST_PORT=3000

# Búsqueda de establecimientos (landing)
MAPS_DIRECTIONS_URL=
```

Llena los valores vacíos según el ambiente donde se despliegue; una variable vacía equivale a no definirla.

Para usar la base de datos se necesitan `DATABASE_ENABLED=true` y `DATABASE_URL`. Con `DATABASE_ENABLED=false` el servicio arranca sin base de datos y sin aplicar migraciones: la conversación vive en memoria y las incidencias no se guardan.

Con `SANDBOX_USE_REAL_AI=true` son obligatorias `GOOGLE_CLIENT_API`, `GOOGLE_AI_MODEL` y `GOOGLE_AI_BASE_URL` (la URL base con la versión de la API). El código no trae un modelo ni una URL por defecto: los valores de la lista son solo de referencia. Sin ellas, el bot no consulta a Gemini y usa los respaldos fijos.

Las variables que se agregaron a esta lista, con su valor por defecto:

- `SANDBOX_SHARED_SECRET` (sin valor): clave que el servidor del portal envía al Chat-bot; en producción se define para que nadie más pueda llamarlo.
- `SANDBOX_PAGE_ENABLED` (apagada): `true` abre las páginas del Chat-bot y la bandeja web sin autenticación; en producción se deja sin definir.
- `REFERENCIAS_ENABLED` (apagada): `true` ofrece «Consultar referencias» en el menú de WhatsApp y del Chat-bot; apagada, la palabra «referencia» y los atajos tampoco llegan a ese flujo.
- `TERMINOS_ENABLED` (apagada): `true` muestra los términos y condiciones antes de agendar una cita médica y guarda cada aceptación en la base.
- `TERMINOS_URL` (sin valor): página de los términos que enlaza WhatsApp, por ejemplo `https://<host-del-bot>/terminos`; se define al encender `TERMINOS_ENABLED`.
- `EVIDENCE_IMAGE_MAX_MB` (5): tamaño máximo de cada imagen de evidencia de la denuncia, entero de 1 a 5; un valor fuera de rango se ignora.
- `MEDIA_STORAGE_BASE_URL`, `MEDIA_STORAGE_TOKEN` y `MEDIA_STORAGE_TIMEOUT_MS` (sin valor, sin valor, 10000): servicio externo de las imágenes de evidencia; sin URL las imágenes se guardan en la propia base, en base64.
- `LOG_LEVEL` (`info`), `LOG_TO_FILE` (`false`) y `LOG_DIR` (`logs`): nivel de los logs y, con `LOG_TO_FILE=true`, la carpeta del archivo diario.
- `INBOUND_RATE_LIMIT` (encendido): `off` apaga el límite de mensajes entrantes por número; solo para depurar en local.
- `TURN_PROCESS_LOCK_TIMEOUT_MS` (30000), `TURN_LOCK_TIMEOUT_MS` (10000) y `TURN_LOCK_MAX_CONCURRENCY` (4): esperas y concurrencia del candado de turno por ciudadano; solo se cambian si el log muestra esperas.
- `TURN_DB_LOCK` (encendido con base): `off` deja el candado de turno solo en memoria.
- `HOST_PORT` (3000): solo con Docker Compose, puerto publicado en el servidor.
- `MAPS_DIRECTIONS_URL` (`https://www.google.com/maps/dir/`): servicio de mapas del botón «Cómo llegar» de la búsqueda de establecimientos de la landing, que consulta los establecimientos en `MINSA_API_HOST`.

## Despliegue con pocos pasos

1. Construir la imagen:

   ```bash
   docker build -t minsa-citas-whatsapp-bot .
   ```

2. Definir las variables de entorno de la sección anterior.

3. Levantar el contenedor:

   ```bash
   docker run -d --name minsa-citas-whatsapp-bot --env-file .env -p 3000:3000 minsa-citas-whatsapp-bot
   ```

   Al arrancar, el contenedor aplica las migraciones pendientes (`prisma migrate deploy`), luego las funciones, los disparadores, los comentarios y las semillas de catálogo (`prisma/sql` y `prisma/seeds/catalogos`) y después inicia el servicio. Si fallan, el log muestra el código de Prisma (P3005, P3009 o P3018) con el siguiente paso, y el contenedor no se inicia.

   Esta entrega trae seis migraciones nuevas que el arranque aplica solo, sin pasos manuales: `20261031120000_control_acceso_clave` (bloqueo por intentos fallidos de clave), `20261031120100_auditoria` (esquema `auditoria`), `20261031120200_bandeja_gestores` (bandeja común de gestores), `20261031120300_operaciones_iniciadas` (índice de operaciones sin cierre), `20261101121500_aceptacion_terminos_flujo` y `20261101130000_aceptacion_terminos_documento` (aceptación por flujo, documento y versión). Las bases con datos se conservan: solo se agregan tablas, columnas e índices.

4. Solo la primera vez: un DBA hace la carga inicial (hospitales y usuario administrador) con los pasos de [`prisma/README.md`](prisma/README.md#carga-inicial).

5. Comprobar que responde (puerto 3000):

   ```bash
   curl http://localhost:3000/api/health
   ```

## Borrar la base y migrar desde cero

`RESET_DATABASE_CONFIRM` **borra datos**. Si vale lo mismo que el nombre de la base de `DATABASE_URL`, el arranque borra los esquemas `auditoria`, `catalogo`, `chatbot`, `gestion` e `ia`, las funciones `fn_*` de `public` y el historial de migraciones, y después migra desde cero. Si no coincide, no borra nada y el contenedor no se inicia. Con la variable puesta, cada reinicio vuelve a borrar todo: se usa una sola vez y se quita antes del siguiente arranque.

## Ejecutar el worker de verificación

1. Configura `WEB_VERIFICATION_WORKER_SECRET`, `MINSA_RESPONDE_PUBLIC_URL` y las opciones operativas según [la guía de despliegue](docs/despliegue-minsa.md#recepción-durable-y-worker-de-verificación).
2. Ejecuta `npm run worker:verificacion` para el ciclo continuo, o `npm run worker:verificacion:una-vez` para una ejecución.
3. Para admitir mensajes durables, configura `DURABLE_INBOX_ENABLED=true` junto con sus requisitos de persistencia y custodia. Consulta [verificación web](docs/verificacion-web.md) antes de habilitar esa bandera.
