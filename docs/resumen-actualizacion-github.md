# Resumen de actualización en GitHub

Fecha: 30 de noviembre de 2026. Esta entrega sincroniza el ChatBot MINSA original en TypeScript/Next.js con GitLab `develop` y agrega la verificación de identidad por web. La migración a Python/FastAPI tiene un repositorio independiente y no se incorpora aquí.

## Bases y contenido

| Referencia | Commit |
|---|---|
| GitHub `main` antes de publicar | `41df1d07afb56ac59d4e768f98f04360d9bf1448` |
| GitLab `develop` comprobado | `532522adf81886a77249617d1498c900ea2d7af5` |
| Sincronización preparada de GitHub | `de684456bc35356854e4b69be1e37e2473c5d196` |
| Base local de la funcionalidad | `eee848bbadecb0827231d97584e4d3c302db423e` |

El contenido conserva la versión reciente de `develop`, incluida la reserva con canal `WA` o `BT` y el favicon, y agrega todos los cambios locales de la verificación web. El historial parte del `main` anterior de GitHub: contener el código de `develop` no implica añadir sus commits como ancestros. No se modifica GitLab.

Se mantiene el CI, las skills, las instrucciones y la configuración que ya pertenecían a GitHub. No se incluyen archivos de entorno privados, credenciales, dependencias instaladas, simulador, respaldos ni artefactos generados. `Sin título 11.md` corresponde a Telegram y queda fuera de esta entrega.

El inventario local de 437 archivos contiene ese apunte de Telegram; los otros 436 se incorporan como código, pruebas, configuración o documentación. Dos archivos se combinan con los cambios posteriores de `develop`: el executor y la documentación de citas. No se restaura la versión anterior del canal de reserva ni del favicon.

## Magnitud de la actualización

| Métrica | Frente al GitHub `main` anterior | Frente a GitLab `develop` |
|---|---:|---:|
| Archivos afectados | 473 | 459 |
| Archivos nuevos | 362 | 382 |
| Archivos modificados | 106 | 77 |
| Archivos eliminados | 5 | 0 |
| Líneas agregadas | 26939 | 22386 |
| Líneas eliminadas | 1330 | 346 |
| Líneas sustituidas estimadas por bloque | 512 | 246 |
| Binarios afectados | 1 | 0 |

Las cifras incluyen este documento. La columna de GitLab también cuenta los archivos de configuración exclusivos de GitHub que se conservan; no representa solamente la funcionalidad nueva. Git contabiliza una línea modificada como una baja y un alta. Las sustituciones son una estimación por bloque y no se suman nuevamente a las altas y bajas; los binarios no aportan líneas. No se utiliza detección de renombres en estas mediciones.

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

## Validación y límites

El código funcional, las migraciones y las pruebas coinciden con la entrega preparada previamente: TypeScript, ESLint, Prettier y Prisma aprobados; Vitest con 5323 pruebas aprobadas y 20 omitidas. La comprobación para publicar compara los archivos con el árbol local y conserva la integración posterior de `develop`. No se presenta como una nueva ejecución integral de esas pruebas ni como validación real con Meta/MINSA.

El build sin migraciones compila, pero termina con `SecurityFatalError` previo de Next.js 16.4.3. Se mantiene esa versión; publicar el código no resuelve ni desactiva la alerta. Las banderas de verificación y recepción durable permanecen apagadas por defecto. Esta publicación no aplica migraciones, configura proveedores ni ejecuta un despliegue manual.

## Reproducir las cifras

Desde el commit publicado se usan las bases fijas, no el nombre móvil `main`:

```sh
git diff --no-renames --shortstat 41df1d07afb56ac59d4e768f98f04360d9bf1448 HEAD
git diff --no-renames --name-status 41df1d07afb56ac59d4e768f98f04360d9bf1448 HEAD
git diff --no-renames --numstat 41df1d07afb56ac59d4e768f98f04360d9bf1448 HEAD
git diff --no-renames --shortstat 532522adf81886a77249617d1498c900ea2d7af5 HEAD
```
