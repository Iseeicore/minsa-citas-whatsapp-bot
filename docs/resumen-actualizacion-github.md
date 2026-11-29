# Resumen de actualización en GitHub

Este documento resume la versión de `develop` de GitLab más los cambios de verificación de identidad por web preparados para `main` de GitHub. Las métricas incluyen este documento y se refieren a las bases fijas siguientes; no comparan contra un `main` que haya cambiado después.

## Bases de comparación

| Referencia | Commit |
|---|---|
| GitHub `main` antes de esta actualización | `41df1d07afb56ac59d4e768f98f04360d9bf1448` |
| GitLab `develop` consultado el 29/11/2026 | `532522adf81886a77249617d1498c900ea2d7af5` |
| Base de los cambios locales de identidad web | `eee848bbadecb0827231d97584e4d3c302db423e` |

La entrega conserva `develop` como padre y agrega los cambios locales sobre él. No incorpora el código anterior de GitHub a la implementación. Se incluyen los cuatro commits posteriores a la base local: envío de `WA` o `BT` al reservar y corrección del favicon.

## Magnitud de la actualización

| Métrica | Frente al `main` anterior de GitHub | Cambios propios sobre `develop` de GitLab |
|---|---:|---:|
| Archivos afectados en total | 496 | 436 |
| Archivos nuevos | 362 | 359 |
| Archivos existentes modificados | 106 | 77 |
| Archivos eliminados | 28 | 0 |
| Archivos renombrados | 0 | 0 |
| Líneas agregadas, según Git | 26962 | 21249 |
| Líneas eliminadas, según Git | 2490 | 346 |
| Líneas sustituidas estimadas por bloque | 512 | 246 |
| Balance neto de líneas | 24472 | 20903 |
| Archivos binarios modificados | 1 | 0 |

Git representa una línea modificada como una eliminación y una adición. La cifra de sustituidas se deriva sumando `min(altas, bajas)` en cada bloque del diff sin contexto; no es un tercer total que deba sumarse a las altas y bajas. Los archivos binarios no aportan cantidades de líneas. La detección de renombres usa similitud del 50 %. La comparación incluye los cambios heredados de GitLab y la documentación, no únicamente la nueva pantalla.

### Archivos afectados por apartado, frente a GitHub

| Apartado | Archivos |
|---|---:|
| `.claude` | 17 |
| `.github` | 1 |
| `app` | 22 |
| `docs` | 11 |
| `lib` | 240 |
| `prisma` | 14 |
| `raiz` | 14 |
| `scripts` | 2 |
| `tests` | 175 |

Los archivos de herramientas de asistencia y el CI exclusivo de GitHub que no forman parte del árbol de GitLab no se trasladan. Se excluyen archivos de entorno privados, apuntes locales, respaldos, dependencias y artefactos generados.

## Funcionalidad incorporada

1. WhatsApp emite un enlace temporal de verificación, guarda la espera antes de enviarlo y permite cancelar o reemplazar el enlace.
2. El portal canjea el acceso por una cookie protegida; el ciudadano ingresa documento y código en la web. GET no confirma ni consume la identidad.
3. El documento y la credencial quedan custodiados en el servidor. Validar el código todavía no asocia el DNI al usuario de WhatsApp.
4. La confirmación desde el chat de origen verifica emisor, solicitud, propósito, operación, generación y vigencia; solo después se asocia la identidad y se reanuda el flujo.
5. La recepción durable, las cuotas compartidas, el mantenimiento, la retención y el enmascarado protegen el procesamiento y los datos. El worker opera mediante una ruta interna autenticada.

Se conservan el flujo de citas y referencias, los controles de turno y la reanudación idempotente. El chat web habitual mantiene su formulario. Las banderas nuevas están apagadas por defecto, de modo que su activación requiere configuración explícita.

## Base de datos

**2 migraciones nuevas; 13 migraciones versionadas en total.** No se eliminan migraciones existentes. Los archivos de funciones, disparadores, comentarios y pruebas SQL se contabilizan como archivos, no como migraciones adicionales.

| Migración nueva | Responsabilidad |
|---|---|
| `20261126100000_solicitud_verificacion` | Solicitud de identidad, estados, versión, generación, vigencia, tokens con hash y custodia cifrada. |
| `20261126120000_recepcion_durable_y_limites` | Entrada durable de WhatsApp, límites compartidos, secuencias y progreso del enmascarado. |

El modelo Prisma y `prisma/sql/comentarios.sql` acompañan estas estructuras. Publicar el código no aplica las migraciones en una base compartida.

## Variables de entorno

**10 variables nuevas en `.env.example`; 50 variables documentadas en total** frente a las 42 de la base de GitHub. Los valores vacíos de la tabla deben configurarse fuera del repositorio; no contienen secretos reales.

| Variable nueva | Valor en el ejemplo | Uso |
|---|---|---|
| `WEB_VERIFICATION_ENABLED` | `false` | Activa la identidad web para WhatsApp; apagada conserva la identificación anterior. |
| `DURABLE_INBOX_ENABLED` | `false` | Activa la persistencia de la entrada antes de responder al webhook; requiere base y clave de custodia. |
| `MINSA_RESPONDE_PUBLIC_URL` | Vacío | Origen de este portal. HTTPS en producción; también lo utiliza el worker. |
| `WEB_VERIFICATION_ENCRYPTION_KEY` | Vacío | Clave maestra base64 de 32 bytes para custodia y derivación de subclaves; debe mantenerse estable. |
| `WHATSAPP_PUBLIC_PHONE_NUMBER` | Vacío | Número internacional público para volver al chat; obligatorio al activar la verificación web. No es el identificador de Meta. |
| `WEB_VERIFICATION_WORKER_SECRET` | Vacío | Credencial compartida del endpoint interno de mantenimiento; no se versiona su valor real. |
| `WEB_VERIFICATION_WORKER_INTERVAL_MS` | `5000` | Intervalo entre ejecuciones del worker, en milisegundos. |
| `WEB_VERIFICATION_WORKER_BATCH_SIZE` | `25` | Tamaño de los lotes del mantenimiento; no limita por sí solo todo el ciclo. |
| `WEB_VERIFICATION_WORKER_TIMEOUT_MS` | `50000` | Plazo de la ejecución del worker, en milisegundos. |
| `WEB_VERIFICATION_RETENTION_SECONDS` | Vacío | Retención de resultados terminales; obligatoria en producción y sujeta al mínimo del catálogo. |

Variables retiradas del ejemplo respecto a GitHub: `CONTACT_PHONE_NUMBER`, `WHATSAPP_FLOWS_ENABLED`. `REFERENCIAS_ENABLED` pasa de vacío a `false`, manteniendo su estado desactivado. No se modifica ni se publica el archivo `.env` privado.

## Activación para el siguiente desarrollador

1. Preparar las migraciones y los objetos SQL en el entorno autorizado antes de iniciar la aplicación y el worker.
2. Configurar el origen HTTPS, el número público de WhatsApp, la clave de custodia y la credencial del worker; conservar la clave mientras haya datos pendientes que la requieran.
3. Restringir `/api/interno/verificacion/mantenimiento` en el ingreso público y arrancar el worker con el comando documentado.
4. Activar las banderas de verificación web y recepción durable según el despliegue aprobado; comprobar el retorno al mismo chat y los casos de cancelación, caducidad y reintento.

El detalle de contratos, límites y recuperación está en [verificación web](verificacion-web.md). La operación del worker y la infraestructura están en [la guía de despliegue](despliegue-minsa.md#recepción-durable-y-worker-de-verificación).

## Validaciones de esta actualización

| Control | Resultado |
|---|---|
| TypeScript | Correcto, salida 0. |
| ESLint | Correcto, salida 0. |
| Prettier | Correcto, salida 0. |
| Esquema Prisma | Correcto, salida 0. |
| Vitest | 5323 pruebas aprobadas, 20 omitidas; sin fallos. |
| Build sin migraciones | Compilación realizada; salida 1 por SecurityFatalError previo de Next.js 16.4.3. Versión conservada. |

Las pruebas de aplicación utilizan integraciones falsas y no acreditan conectividad real con Meta o MINSA. La revisión de secretos se realizó sobre el árbol y los objetos nuevos del historial mediante patrones y clasificación manual; no sustituye una auditoría especializada.

## Cómo reproducir las cifras

Desde el commit de esta entrega, usar la base fija anterior en lugar del nombre móvil `main`:

```sh
git fetch --no-tags https://github.com/Iseeicore/minsa-citas-whatsapp-bot.git 41df1d07afb56ac59d4e768f98f04360d9bf1448
git diff --find-renames=50% --shortstat 41df1d07afb56ac59d4e768f98f04360d9bf1448 HEAD
git diff --find-renames=50% --name-status 41df1d07afb56ac59d4e768f98f04360d9bf1448 HEAD
git diff --find-renames=50% --numstat 41df1d07afb56ac59d4e768f98f04360d9bf1448 HEAD
git diff --find-renames=50% --shortstat 532522adf81886a77249617d1498c900ea2d7af5 HEAD
```

La primera comparación mide la actualización completa de GitHub; la última permite separar los cambios propios de los ya incorporados en `develop`.
