# Centro de atención de GamerPerú

## Recepción y búsqueda

La base auditada es `41afde8`. Contacto, Distribuidores, Tienda oficial y Preguntas frecuentes utilizaban dos Server Actions. La protección por tiempo respondía con éxito antes de 2,5 segundos incluso al autocompletar. En los demás casos el único registro dependía de un envío síncrono de correo. La configuración del Worker enumeraba el nombre RESEND_API_KEY y carecía del secreto EMAIL_FROM. El listado de secretos no acredita permisos de envío o lectura de eventos.

La migración aditiva 0034 crea el esquema privado support_desk. Una transacción inserta el remitente cifrado, el mensaje original y los trabajos habilitados. Una secuencia y una restricción única protegen la referencia. Dos solicitudes con la misma clave solo pueden representar el mismo contenido. Un error de almacenamiento conserva los campos en la pestaña. La protección por frecuencia aplica un máximo de 12 registros por IP y hora con clave HMAC temporal. El honeypot jamás confirma una consulta inexistente.

La bandeja busca por referencia o coincidencia exacta de nombre, correo o empresa mediante índices HMAC. Los filtros viajan por POST. Las fechas se muestran en America/Lima. Los estados y los cambios de responsable o prioridad se auditan con la identidad del operador.

| Operación                                                              | Acceso                                                   |
| ---------------------------------------------------------------------- | -------------------------------------------------------- |
| Registrar una consulta                                                 | Formulario público. Sin lectura posterior por referencia |
| Bandeja, detalle, indicadores, notas, gestión, respuestas y reintentos | support:manage                                           |
| Cambiar preferencias o pedir una prueba explícita                      | support:manage y staff:manage                            |
| Procesar la cola                                                       | Función Inngest de servidor y rol SQL del Worker         |
| Leer o editar desde PostgREST con roles de cliente                     | Sin acceso al esquema                                    |

## Notificaciones y correo

La función Inngest support-inbox-delivery procesa hasta ocho trabajos cada dos minutos con bloqueo SKIP LOCKED, arrendamiento y confirmación condicionada al propietario del arrendamiento. La llamada de red se realiza fuera de la transacción. Los códigos de error almacenados omiten los cuerpos del proveedor. Ante Telegram 429 se respeta retry_after. Los intentos automáticos se limitan a seis. Hay hasta tres reintentos explícitos para un fallo sin ID de proveedor dentro de 23 horas. Una respuesta perdida de Telegram puede duplicar la alerta. Para Resend se conserva una clave por trabajo y se limita la ventana de reenvío.

La confirmación automática y las alertas comienzan desactivadas. El correo usa el remitente notificaciones@email.gamerperu.com y Reply-To contacto@xpcreativa.com. Una respuesta de la API deja el correo en «aceptado». El receptor firmado permite registrar los eventos del proveedor sin ampliar la clave de envío. Hasta registrar el webhook con autorización, el estado local permanece aceptado salvo que se autorice el sondeo opcional. El historial del panel registra las respuestas salientes. El responsable atiende directamente los correos que llegan al buzón de respuesta. No se ha conectado un webhook entrante ni la cola comercial.

| Variable exclusivamente de servidor | Uso                                                                                                                                                 |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| SUPPORT_DATA_KEY_V1                 | Clave aleatoria de 32 bytes en base64. Necesaria para recibir, buscar y recuperar. Custodiar copia cifrada y probar recuperación antes de habilitar |
| TELEGRAM_BOT_TOKEN                  | Secreto del bot                                                                                                                                     |
| TELEGRAM_CHAT_ID                    | Identificador positivo del chat privado autorizado                                                                                                  |
| TELEGRAM_NOTIFICATIONS_ENABLED      | Solo true habilita transporte. También requiere preferencias del panel                                                                              |
| SUPPORT_EMAIL_ENABLED               | Solo true habilita el correo del módulo                                                                                                             |
| RESEND_API_KEY                      | Secreto existente. Verificar envío desde el subdominio y lectura de estados en un ensayo autorizado                                                 |

### Alta futura del bot

1. Con autorización, abrir el BotFather oficial, ejecutar /newbot y guardar el token en el gestor de secretos. Deshabilitar incorporación a grupos. El responsable debe abrir el chat privado con el bot y enviar /start.
2. Desde una herramienta local de administración con trazas de HTTP y de consola desactivadas, cargar el token desde entrada oculta y consultar getUpdates por HTTPS. Seleccionar el evento del responsable acordado con chat.type igual a private. Conservar únicamente su chat.id. No utilizar servicios intermediarios, un navegador, historial del shell o volcados de respuestas.
3. Configurar los secretos de una versión de prueba de Workers mediante entrada oculta o carga de secretos de versión. Verificar en el panel la configuración efectiva y probar la acción explícita solo después de autorizar al destinatario. No activar EMAIL_FROM global.
4. Antes de usar credenciales reales comprobar que la observabilidad de subsolicitudes de Workers y del proveedor no exporta la ruta de Telegram que contiene el token. El saneamiento de Sentry en la aplicación no controla las trazas de infraestructura.

Documentación de los proveedores: [Telegram Bot API](https://core.telegram.org/bots/api), [BotFather](https://core.telegram.org/bots/features#botfather), [consulta de un correo en Resend](https://resend.com/docs/api-reference/emails/retrieve-email), [idempotencia en Resend](https://resend.com/docs/dashboard/emails/idempotency-keys).

## Privacidad y publicación futura

Obtener aprobación del responsable para finalidad, aviso, base aplicable, destinatarios y transferencias, plazo de conservación, eliminación y recuperación de copias. Documentar quién atiende las solicitudes de derechos y custodiar la clave fuera de los respaldos SQL. La pérdida de la clave impide recuperar el contenido y los índices. No rotarla sobrescribiendo su valor. Preparar la transición y reindexación de forma separada. No se presume aprobación del expediente del PR 40.

1. Verificar HEAD, ambos checks y base estable. Seguir el procedimiento A/B/C para la secuencia del journal y el hueco condicional de 0033. El despliegue conjunto exige ensayar el historial final en una restauración aislada.
2. Respaldar y restaurar PostgreSQL y la clave. Aplicar 0034 y 0035 solo con autorización específica. Comprobar current_user del binding real. Si el Worker usa un rol dedicado, aplicar scripts/support/runtime-grants.sql con ese rol y verificar permisos efectivos para registrar y despachar, además de la denegación para anon y authenticated. Los expedientes y el historial no se borran con ese rol.
3. Crear candidata y respaldo siguiendo OpenNext, recursos compartidos, BUILD_ID y reglas de Server Actions. Preparar un respaldo que también persista las consultas o una contingencia visible y atendida antes de abrir recepción. El Worker anterior reproduce el falso éxito. Llevarlo al 100 % por sí solo no garantiza continuidad de atención.
4. Validar al 0 % con expedientes aislados y proveedores simulados. Para envíos reales de prueba se necesita autorización separada. Comprobar privacidad, alertas y acceso a expedientes, precios y rendimiento. No tocar el outbox comercial ni sus 11 correos históricos.
5. Con nueva autorización, 5 %, 25 %, 50 % y 100 % tras superar controles. Ante errores de persistencia o privacidad, detener la promoción y llevar al 100 % el respaldo compatible. Retirar los overrides de la candidata; conservar la base, historial, clave y trabajos. Pausar transportes en caso de duplicación y revisar los intentos antes de reactivar.

## Consumo y evidencia

No se añaden servicios ni dependencias. Con la cadencia prevista Inngest programa hasta 720 ejecuciones diarias; el consumo efectivo depende del plan y los pasos ejecutados. Un envío de respuesta o confirmación consume la cuota de correo; Telegram aplica sus límites. PostgreSQL almacena consultas, historial e intentos. El recuento de no leídas añade una agregación indexada a la API administrativa con permiso, sin consultas del contador en la tienda pública.

La automatización de navegador en tests/support/browser.mjs utiliza únicamente puertos de loopback y usuarios sintéticos. Compara los cuatro formularios en siete anchos, envía desde cada origen, verifica acceso administrativo y registra métricas y capturas. Las medidas locales no equivalen al rendimiento del edge ni a datos de usuarios reales.

[Procedimiento actualizado de publicación, webhooks y rollback](centro-atencion-publicacion.md) · [Evaluación interna de privacidad y propuestas de avisos](privacidad-centro-atencion.md)
