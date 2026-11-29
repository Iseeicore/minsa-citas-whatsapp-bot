# Verificación de identidad por web

WhatsApp remite al ciudadano a MinsaResponde para ingresar su documento y el código enviado por MINSA. La identidad validada en el navegador queda pendiente de confirmación desde el chat que solicitó el enlace. Solo después de esa confirmación se asocia el documento al usuario de WhatsApp y se continúa la cita o la consulta de referencias.

## Habilitación y alcance

`WEB_VERIFICATION_ENABLED=false` conserva la identificación por documento y código en WhatsApp. El chat web mantiene su formulario de identidad. Con la bandera activa, WhatsApp utiliza el portal en la identificación inicial, la reverificación y la renovación de una sesión vencida.

`DURABLE_INBOX_ENABLED=false` conserva la recepción basada en `after()`. Esta bandera es independiente de la verificación web. Activarla exige persistencia y una clave válida: el webhook debe almacenar el mensaje cifrado antes de confirmar su recepción. Apagarla detiene la admisión durable, pero no descarta las entradas pendientes ni detiene su drenado.

Las variables, la imagen del worker y las condiciones de infraestructura se describen en [despliegue-minsa.md](despliegue-minsa.md). `MINSA_RESPONDE_PUBLIC_URL` identifica el origen propio del portal; no se sustituye por `MINSA_DIGITAL_APP_URL`, que identifica una aplicación externa.

`WEB_VERIFICATION_ENCRYPTION_KEY` debe conservarse entre reinicios. Rotarla cambia las subclaves de custodia, CSRF y huellas, incluidas las claves de `limite_verificacion` y `secuencia_verificacion`. Sin migrar esas huellas se pierde la continuidad de cuotas y generaciones; tampoco se puede descifrar la custodia pendiente con la clave retirada. La rotación requiere suspender la admisión y resolver los datos pendientes con la clave vigente antes de sustituirla, o un procedimiento de migración expresamente revisado.

## Recorrido y recuperación

1. El bot emite un enlace temporal y persiste la espera antes de enviarlo. Una emisión inicia una operación; reenviar reemplaza la generación y conserva esa operación.
2. Abrir el enlace no modifica la solicitud mediante GET. El modal limpia inmediatamente el parámetro de la URL y realiza un POST para canjear el acceso por una cookie protegida. El token se conserva solo en memoria hasta completar ese canje, para permitir reintentos.
3. El ciudadano ingresa su documento y el código recibido. MINSA valida ambos. El servidor custodia el documento y la credencial bajo la solicitud; todavía no modifica la identidad asociada al chat.
4. El portal muestra el teléfono de WhatsApp enmascarado y un enlace de retorno con una confirmación aleatoria. Si no dispone del teléfono, indica que se debe regresar al mismo chat; nunca presenta un identificador interno como número telefónico.
5. El mensaje de confirmación recibido en WhatsApp se procesa bajo el bloqueo de turno. Se comprueban emisor, solicitud, propósito, operación, generación y vencimientos. Una confirmación enviada desde otro chat se rechaza sin consumirla.
6. Tras confirmar el vínculo se asocia el documento al usuario y se recupera la continuación correspondiente: referencias, estado de reanudación o distrito. Se limpian los datos de la solicitud en los slots.

`saveDniVerificado` no se ejecuta al aceptar el código web. Esto impide que reenviar el enlace a otra persona asocie su documento automáticamente al WhatsApp que lo solicitó.

El cambio de estado en PostgreSQL y el guardado de la sesión del chat no son una transacción distribuida. Una solicitud completada conserva la custodia necesaria para repetir la vinculación desde el mismo chat mientras la sesión siga esperando. La purga se intenta después de guardar durablemente la continuación autorizada, incluso si falla un envío posterior, no entre el consumo de la confirmación y ese guardado. El mantenimiento actúa como respaldo y elimina también la custodia caducada.

Cancelar, vencer, reemplazar o bloquear una solicitud impide reactivarla. Un resultado tardío de MINSA no revive un intento cancelado. La cancelación reintenta una vez si encuentra un conflicto de versión. Al escribir `salir` en la espera de WhatsApp se cancela directamente. Si se deshabilita la verificación durante la espera, se informa su indisponibilidad y se permite cancelar.

Los intentos de documento, código y reenvío respetan los límites centralizados, sin reiniciar contadores ni ampliar la vigencia absoluta. Alcanzar el tope de reenvíos deshabilita esa acción y permite validar el último código. La confirmación de retorno nunca supera la vigencia de la solicitud o de la credencial.

## Fronteras de seguridad

El token de inicio y la cookie se validan antes de reservar cupos. El canje se limita por hash de token y la emisión por conversación de WhatsApp. No existe un cupo global ni dependencia de una IP para canjear. Un token inexistente no consume el cupo de otro acceso. La consulta GET aplica su límite por hash antes de acceder a la solicitud; su cuota está separada del canje.

El canje exige JSON y coincidencia exacta del origen. Las operaciones posteriores exigen además cookie y CSRF. La cookie es host-only, HttpOnly, SameSite=Strict, limitada a las rutas del portal y Secure bajo HTTPS. El navegador no recibe la credencial de MINSA, el desafío interno ni el documento custodiado. No se utiliza almacenamiento local ni de sesión del navegador.

Las respuestas y páginas de verificación impiden caché y referencias salientes, y aplican CSP, Permissions-Policy y aislamiento del contexto de navegación. La política CSP productiva utiliza un nonce por solicitud. Los estilos de posicionamiento del widget requieren atributos de estilo; desarrollo admite además lo necesario para HMR. Los registros del proxy y la plataforma deben omitir consultas, cookies y cuerpos sensibles.

La custodia utiliza AES-256-GCM con contexto autenticado. HKDF-SHA256 deriva claves independientes para custodia, CSRF y huellas. Los tokens aleatorios se autorizan mediante sus hashes; los identificadores predecibles de WhatsApp se representan con HMAC-SHA256.

Los tokens de inicio y retorno se ocultan en el historial y los diagnósticos incluso con las banderas apagadas. El documento y el código escritos espontáneamente en WhatsApp se enmascaran en el flujo de verificación web. El inbox conserva cifrado el contenido necesario para procesarlo y no reconstruye una entrada de negocio desde el historial enmascarado.

## Recepción durable y operación

La firma de Meta y el perímetro se verifican antes de persistir. Los reintentos de procesamiento no vuelven a consumir el perímetro. El inbox deduplica y conserva el orden por chat mediante una huella con clave. La obsolescencia se decide respecto a la recepción registrada, para que la espera de una entrada anterior no vuelva obsoletos los mensajes que llegaron a tiempo. La detección por texto solo se aplica con la ventana de agrupado desactivada y si el texto persistido conserva el contenido original. Si el contenido fue enmascarado, se conserva la deduplicación por identificador de Meta y no se confunden dos textos distintos con el mismo marcador. Los mensajes transformados llegan al FSM desde el evento original, sin reconstruir un nonce desde el historial enmascarado.

Los plazos de procesamiento, reserva y transacción mantienen el orden definido en sus constantes. El drenado solo reclama trabajo si dispone de un presupuesto suficiente; agotarlo termina normalmente con el resumen. La cancelación detiene la renovación de reserva y se propaga a las llamadas externas. Un fallo de persistencia al reclamar detiene el ciclo sin reintentos en caliente. Las reservas vencidas y los fallos aplican espera creciente; el tope de intentos termina en `FALLIDA` y marca el mensaje como procesado. Solo el ganador del cierre intenta avisar la falla al ciudadano. Si cae después de cerrar y antes de enviar, ese aviso puede perderse; si Meta acepta un envío antes de una caída, repetir el turno puede duplicarlo. No existe garantía de entrega exactamente una vez.

El drenado procesa hasta vaciar la cola o alcanzar su plazo. Un fallo se aísla por entrada; los fallos de limpieza también se cuentan y no detienen los demás trabajos. La retención borra únicamente entradas completadas o fallidas, nunca pendientes. Es obligatoria en producción y respeta el mínimo configurado en las constantes. Una política inválida impide esa eliminación, pero no el vencimiento ni la purga de custodia.

El enmascarado histórico es un trabajo solicitado expresamente, con corte y marcador de avance persistidos; no se repite en cada ciclo. La escritura habitual ya protege los mensajes. El worker informa conteos de procesamiento, fallos, limpieza y pendientes fuera de retención, sin documentos, mensajes ni secretos. Su ruta interna requiere autenticación y debe bloquearse al acceso público en el ingress.

Para deshabilitar la funcionalidad se apagan las banderas de admisión correspondientes y se conserva el worker hasta terminar el drenado y la limpieza. Retirar tablas o reiniciar la base no es un mecanismo de reversión.

## Persistencia y concurrencia

Las búsquedas por identificador o hash, el número de WhatsApp, las selecciones paginadas de mantenimiento, el conteo de pendientes y la lectura histórica de mensajes utilizan Prisma. El mantenimiento toma una sola referencia temporal de PostgreSQL para seleccionar su lote; el vencimiento efectivo se vuelve a comprobar dentro de cada escritura CAS y nunca se autoriza una transición con el reloj de la aplicación.

Las escrituras de solicitud y de vínculo conservan SQL parametrizado porque comparan identidad, operación, propósito, generación, estado y versión en la misma operación que modifica la fila. El reloj se obtiene después de bloquear el objetivo y comparte precisión con sus columnas. El canje inicial usa CAS para consumir el enlace una sola vez. La emisión serializa la asignación de generaciones y el reemplazo; el vínculo valida la generación vigente y permite recuperar un completado de la misma operación sin volver a consumirlo.

La reserva de cuota conserva un UPSERT condicional con clock_timestamp(): una única escritura concede o deniega el incremento en la ventana compartida. La lectura de una ventana agotada usa ORM. Canje inicial, consulta de sesión y autenticación del worker tienen ámbitos distintos, por lo que no comparten su presupuesto accidentalmente.

Las cuotas vencidas se eliminan en una única sentencia indexada por su vencimiento, sin límite de lote. Los rechazos de autenticación del worker comparten una clave fija; presentar otra credencial no crea otra cuota. Las peticiones autorizadas no consumen ese presupuesto de rechazos.

El cierre o purga de cada solicitud seleccionada se ejecuta mediante su transición CAS en una transacción independiente. El lote está limitado y las lecturas se hacen por conjunto; no se consulta una relación por cada elemento. Esta separación permite contabilizar cada resultado y continuar con las demás solicitudes cuando una falla, sin relajar las guardas de estado, vigencia o versión ni deshacer cierres ya confirmados.

La eliminación física se realiza por lotes con LIMIT y FOR UPDATE SKIP LOCKED para que varios trabajadores puedan cooperar sin esperar por filas ocupadas. Antes de eliminar solicitudes, la marca mínima de generación se conserva bajo el mismo bloqueo del emisor y se compara la versión de cada fila. Las entradas pendientes o en procesamiento se cuentan pero se conservan; únicamente se eliminan resultados terminales autorizados por la política de retención.

La lectura de mensajes históricos utiliza paginación keyset mediante ORM, con un corte fijado al iniciar el proceso y un cursor de fecha e identificador. El marcador de progreso se bloquea para impedir que dos procesos avancen el mismo cursor simultáneamente. La actualización por lote conserva un CAS sobre el contenido anterior, evitando sobrescribir una modificación concurrente mientras se enmascaran datos.

La recepción usa una inserción condicional sobre la clave de deduplicación. El reclamo de trabajo requiere orden FIFO por emisor, SKIP LOCKED y actualización atómica del permiso temporal; renovación, reintento y cierre comparan token, versión y vigencia. El cierre fallido actualiza también el mensaje asociado en la misma operación, para que no permanezca pendiente después de agotar los intentos.

Las mutaciones mantienen la declaración de actor dentro de su transacción mediante el helper existente. Esta operación de contexto de PostgreSQL y las consultas de su reloj son usos técnicos explícitos de SQL, distintos de las lecturas simples que se expresan con ORM.

## Comprobaciones

Las pruebas ordinarias utilizan proveedores simulados y no necesitan leer archivos privados de entorno. Esos proveedores no deben habilitarse en producción.

`vitest.config.ts` fija `WEB_VERIFICATION_ENABLED=false` y `DURABLE_INBOX_ENABLED=false` para conservar el contrato del flujo heredado en las pruebas generales. También fija `SANDBOX_PAGE_ENABLED=false`, `SANDBOX_USE_REAL_MINSA=false` y `SANDBOX_USE_REAL_AI=false`: las pruebas previas de acceso al inbox, identidad y trazas dependen de esas condiciones simuladas, necesarias también en `develop`. Omitirlas permite que el entorno de la máquina cambie sus resultados. Los casos de verificación web, inbox durable o sandbox activo habilitan expresamente las banderas que necesitan y las restauran al terminar.

Los smokes requieren `WEB_VERIFICATION_TEST_DATABASE_URL` y `WEB_VERIFICATION_TEST_DATABASE_ISOLATED=true`, una base loopback desechable cuyo nombre termine en `_test`, migraciones aplicadas y SQL de auditoría instalado. Sus datos se acotan por prefijos propios y no dependen del orden de ejecución. Las pruebas simuladas y locales no certifican la integración con MINSA y Meta en producción.
