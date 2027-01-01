# Centro de atención · validación y continuidad

Aplicable al módulo de soporte del PR 47. Los pasos de producción requieren autorización independiente. Los ensayos locales usan fixtures y receptores simulados. Cero envíos reales corresponden a la fase 4.4.3.

## Activación del despachador de soporte

El Worker de la tienda usa `fetch_redirect_error` con la fecha de compatibilidad `2026-09-01`. Telegram mantiene `redirect: "error"`: una redirección HTTP cancela la petición antes de contactar al destino indicado. La opción se aplica al Worker entero. También permite que la ruta de fotos y el sondeo opcional de correo hagan su primera petición con ese modo. Las solicitudes con los modos predeterminado y manual conservan su comportamiento.

1. En una publicación autorizada, verificar que la versión definitiva contiene el flag y el binding `SUPPORT_HYPERDRIVE`. Mantener desactivados ambos transportes mientras se prepara el registro.
2. Configurar la clave de firma del entorno definitivo de Inngest (`INNGEST_SIGNING_KEY`) y habilitar `SUPPORT_INNGEST_ENABLED=true` en la versión autorizada. Usar la sincronización firmada en banda del SDK. Si se ha deshabilitado expresamente mediante `INNGEST_ALLOW_IN_BAND_SYNC`, resolverlo antes de sincronizar.
3. Comprobar en Inngest que no haya un despachador de soporte activo de una versión anterior. Sincronizar `https://gamerperu.com/api/inngest/support` como app `gamer-peru-soporte`. Verificar una sola función `support-inbox-delivery` cada dos minutos y concurrencia uno. El registro comercial `gamer-peru` conserva sus seis funciones en `/api/inngest`. La activación de Telegram requiere, por separado, sus secretos, la opción de transporte y las preferencias autorizadas del panel.
4. Para revertir, pausar el despachador o archivar exclusivamente la app de soporte, comprobar las ejecuciones en curso y desactivar `SUPPORT_INNGEST_ENABLED` y el transporte. Conservar los trabajos y sus identificadores para revisar entregas ambiguas antes de reanudar. Si también se revierte el Worker, utilizar el respaldo compatible aprobado y mantener el registro comercial existente.

## Correo y separación de eventos

El emisor conserva la clave de idempotencia por trabajo y añade la etiqueta pública `module=support`. El estado `accepted` documenta la aceptación síncrona. La ruta `POST /api/support/resend` verifica los bytes originales con el secreto propio del endpoint, id, timestamp y firma v1 del protocolo Svix. Admite firmas múltiples y una ventana de cinco minutos; requiere relojes sincronizados. El cuerpo tiene límite de 128 KiB y las respuestas son vacías con no-store. La ausencia de secreto deja el receptor inoperativo. [Verificación oficial](https://resend.com/docs/webhooks/verify-webhooks-requests)

La correlación usa el ID asignado por Resend a un acuse o respuesta de soporte local. Un evento comercial ajeno recibe 204 sin guardar información. Si llega primero el evento etiquetado de soporte, se responde 503 para que el proveedor lo reintente tras la confirmación de la transacción local. Un reenvío con el mismo svix-id conserva una sola fila; dos IDs distintos pueden representar el mismo estado sin duplicar un envío. Se guardan únicamente ID de evento, trabajo, tipo y momento del proveedor. No guardar listas de destinatarios, asunto, cabeceras de autenticación, motivos de rebote en texto libre ni cuerpo.

El detalle administrativo elige el estado de mayor prioridad entre enviado, retrasado, entregado, fallido, rebotado y queja. También contempla los estados de la cola anterior. La cronología del proveedor permanece en la tabla de eventos. Una queja posterior a una entrega merece atención aunque llegue primero. Una entrega confirmada o un incidente no vuelve a «enviado» al recibir un evento antiguo. El webhook no encola ni reenvía correos. El sondeo HTTP de la fase anterior está desactivado por defecto y solo se contempla con permiso apropiado, opción expresa y sin secreto de webhook. Las claves de solo envío siguen siendo suficientes. El webhook aún no ha sido registrado. [Eventos](https://resend.com/docs/webhooks/event-types) · [Reintentos y replay](https://resend.com/docs/dashboard/webhooks/retries-and-replays)

## Permisos

Asignación funcional por **permisos efectivos**, no por el nombre de un rol que el navegador envíe. La matriz indica el catálogo canónico. Revisar las concesiones reales del entorno antes de habilitar. La búsqueda administrativa revela el nombre; el detalle descifra remitente e historial. La asignación de responsable no restringe por expediente la lectura de otros operadores.

| Operación                                                           | SUPER_ADMIN                                          | ADMIN_SUPPORT | ADMIN_CATALOG | ADMIN_ORDERS | CUSTOMER y anónimo        |
| ------------------------------------------------------------------- | ---------------------------------------------------- | ------------- | ------------- | ------------ | ------------------------- |
| Consultar, buscar, ver identidad y leer notas                       | Sí                                                   | Sí            | No            | No           | No                        |
| Responder y reintentar con límites                                  | Sí                                                   | Sí            | No            | No           | No                        |
| Asignar a operador de soporte, cambiar prioridad, estado o archivar | Sí                                                   | Sí            | No            | No           | No                        |
| Registrar nota interna                                              | Sí                                                   | Sí            | No            | No           | No                        |
| Preferencias de notificación y prueba explícita                     | Sí                                                   | No            | No            | No           | No                        |
| Gobierno de retención, exportación de derechos, purga y claves      | Sin acción ordinaria en el panel; custodio designado | No            | No            | No           | No                        |
| Registrar desde formulario público                                  | Sí                                                   | Sí            | Sí            | Sí           | Sí, sin lectura posterior |

El rol SQL de servicio requiere USAGE de esquema y secuencia, INSERT y SELECT según la tabla, UPDATE de campos de gestión y DELETE limitado a buckets vencidos. Las notas, originales y eventos son de inserción. Ejecutar como propietario `scripts/support/runtime-grants.sql` para preparar `gp_support_runtime` sin inicio de sesión y, **como el usuario real del binding**, `scripts/support/check-runtime.sql`. Comprobar que no es propietario/superusuario ni tiene BYPASSRLS, que puede registrar y atender y que no puede editar el remitente ni eliminar expedientes. Verificar que las revocaciones de schema impiden acceso a roles cliente. Un rol superusuario en una prueba no prueba permisos de producción.

## Historial de migraciones

0032 es la última migración común; 0033 pertenece al Libro; 0034 crea soporte y 0035 añade eventos e índice de proveedor. Comprobar IDs de proveedor no nulos duplicados entre acuses y respuestas antes de crear el índice. Si existen, detenerse y reconciliar evidencia; no deduplicar automáticamente. Los índices y el registro de migraciones se conservan en rollback. Ejecutar `pnpm db:migrate` sobre un respaldo restaurado primero. Usar el mismo procedimiento en el anfitrión autorizado con una sola sesión operativa de migración.

- A, solo soporte. El journal del PR 47 omite 0033. Se aplican 0034 y 0035 por Drizzle. No se crea complaints_book.
- B, Libro primero. Con el archivo y la entrada oficiales ya incorporados en una futura base combinada, Drizzle respeta la secuencia normal y cada migración figura una única vez.
- C, Libro después. La unión futura del journal debe mantener las entradas y timestamps originales 32, 33, 34 y 35 en orden. El preparador de `db:migrate` detecta el hueco. Requiere autorización **futura del Libro** y `ALLOW_COMPLAINTS_0033_BACKFILL=true` para esa invocación. Ejecuta los statements de 0033 en una transacción con bloqueo del ledger y registra el hash de la fuente leída. Comprobar la integridad del archivo con el HEAD aprobado antes de ese paso. Repetir es inocuo. Una discrepancia entre el esquema y su registro detiene la operación. No invocar drizzle-kit directamente para saltarse el control.
- D, recuperación. Ensayar en una base nueva la restauración de la generación anterior y verificar su último timestamp y la disponibilidad del frontend compatible. No revertir una base con consultas posteriores usando una copia anterior: el rollback del Worker conserva las tablas nuevas.

Antes de autorizar ambos módulos en el mismo lanzamiento, volver a ensayar con los HEAD definitivos en conjunto; no se ha fusionado ni habilitado el Libro desde este PR.

## Copias, aislamiento y claves

1. Congelar nuevos despachos durante la toma operativa, esperar los que ya están en tránsito y registrar sus IDs y las respuestas inciertas. Un envío que salió del proceso no puede retirarse al desactivar el interruptor.
2. Tomar un dump consistente con pg_dump, cifrarlo con clave de archivo independiente y AEAD; registrar versión de PostgreSQL, checksum, esquema, secuencias, ledger y hora del corte. No registrar URLs con contraseñas. Custodiar versiones de la clave de datos y de archivo por separado, con acceso de recuperación probado y mínimo.
3. Restaurar en una base sin tráfico y con salida de red controlada; no conectar cron ni webhooks reales. Desactivar explícitamente ambos transportes, EMAIL_FROM y cualquier trabajador comercial. pg_restore transaccional; reponer propietarios, concesiones, políticas y rol correctos mediante procedimiento controlado. Verificar recuentos, hashes de filas, secuencia, búsquedas, descifrado de expedientes, notas, auditoría, intentos y claves de idempotencia.
4. Revisar trabajos processing/pending y entregas posteriores al corte contra el proveedor **antes** de reactivar. Un backup antiguo puede contener trabajos ya enviados y omitir consultas posteriores; usar recuperación al punto en el tiempo o reconciliar el intervalo. La ventana de deduplicación del proveedor es limitada. Telegram no garantiza idempotencia ante pérdida de respuesta. Aislar los casos inciertos para resolución humana. Revisar bajas por derechos o expiración posteriores al corte.
5. En el ensayo se calentó una base sintética, se restauraron dos archivos autenticados y se mantuvieron ambos proveedores desactivados. Los checksums y las claves DPAPI son para QA; la custodia empresarial independiente es un requisito de publicación.

**Rotación.** El formato actual usa AES-256-GCM con IV aleatorio y etiqueta por cuerpo. La misma clave V1 sirve también para HMAC de búsqueda, idempotencia y cuotas. No existe keyring de lectura múltiple. No sobrescribir V1 en vivo. Rotar el contenedor o custodia de la clave de copia puede hacerse con reencriptado verificado y doble custodia transitoria. Para rotar la clave de **datos**, preparar primero soporte de versiones, periodo de doble lectura/índices y estrategia para idempotencia de solicitudes previas y buckets; migrar por lotes, comparar búsquedas/descifrados y restaurar copias de cada generación. Autorizar y ensayar antes de retirar V1. Para una emergencia sin ese soporte, suspender recepción y salidas y restaurar en aislamiento. Recuperar copias anteriores requiere sus claves históricas.

## Secretos e interruptores

| Nombre                                                                    | Finalidad y custodia                                                                                          |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| SUPPORT_DATA_KEY_V1                                                       | Cifrado e índices, una clave distinta por entorno; copia de recuperación separada                             |
| RESEND_API_KEY                                                            | Envío limitado al subdominio verificado                                                                       |
| SUPPORT_RESEND_WEBHOOK_SECRET                                             | Secreto exclusivo de validación del endpoint y del entorno; mantener en ambas versiones que reciben callbacks |
| TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID                                     | Secreto del bot y destinatario privado; acceso exclusivo al servidor                                          |
| Clave de archivo de respaldo                                              | Separada de V1 y del dump, custodiada fuera del Worker                                                        |
| Credenciales existentes de PostgreSQL/Hyperdrive, Supabase Auth e Inngest | Separar SUPPORT_HYPERDRIVE del binding comercial y las credenciales de cada entorno                           |
| SUPPORT_EMAIL_ENABLED / TELEGRAM_NOTIFICATIONS_ENABLED                    | Interruptores independientes, no secretos. Además existen preferencias de acuse, orígenes y aviso Telegram    |
| SUPPORT_RESEND_STATUS_POLL                                                | Opcional, apagado por defecto; no ampliar una clave de envío para activar el sondeo                           |

## Promoción futura y reversión

- Exigir aprobaciones de privacidad, registro y operación. Verificar HEAD y checks; backup reciente restaurable con claves; medir el RPO/RTO acordado y congelar cambios administrativos incompatibles. Verificar permisos Hyperdrive en el binding real y registrar límites, builds pausados y transformación de imágenes desactivada. No activar la cola de correo comercial.
- Construir versiones candidata y de respaldo capaces de **recibir y persistir** consultas. Conservar BUILD_ID, manifiestos de Server Actions y namespaces ISR por versión. Unir únicamente estáticos inmutables cuyo hash sea compatible. Registrar UUID y reglas de Version Overrides para los orígenes y acciones autorizados. Precargar ambas versiones sin afectar la caché estable. Los paquetes de QA utilizan servicios simulados y no son binarios para producción.
- Al 0 %, probar entradas sintéticas aisladas, acceso autorizado/denegado, nota interna, webhook y conservación de la misma referencia en el respaldo. Mantener transportes pausados hasta aprobar remitente, webhook, privacidad y plan de reintentos. En cada tramo futuro 5/25/50/100 comparar errores, CPU, TTFB y cola por versión con caché/colo equivalentes. Un envío adicional a servicios reales necesita autorización.
- Ante pérdida, duplicado, exposición, fallos de carrito o regresión sostenida: suspender los transportes afectados, congelar el consumidor, promover el respaldo compatible al 100 %, retirar los overrides de la candidata según el procedimiento de seguridad, comprobar formularios y expediente desde el panel y preservar la base. No sustituir por la estable anterior que carece de persistencia.
- La pareja de QA final incluye un respaldo derivado de 1facff0 con backport del receptor firmado, protección de Sentry y control del sondeo. Conserva la bandeja antigua y las entregas firmadas en SQL. Durante la reversión pausar proveedores; los eventos siguen entrando. La vista antigua puede seguir mostrando «aceptado» hasta volver a la candidata. Verificar las recepciones durante el intervalo en SQL y en el proveedor. Si el propio receptor es la regresión, deshabilitarlo, anotar el intervalo y ensayar la recuperación por replay dentro de la retención contratada antes de retomar envíos.
- Si ni siquiera se puede persistir, el formulario debe comunicar el error y ofrecer el canal oficial. El responsable conserva la solicitud recibida por ese canal y la reconcilia una vez recuperado el servicio. No utilizar un «éxito» sin registro.

## Respuestas entrantes

El Reply-To de los correos de soporte es contacto@xpcreativa.com. La bandeja conserva hoy las salidas. La atención manual en el buzón existente evita una nueva suscripción. Una integración futura por reenvío selectivo a Resend consumiría cuota de recepción y ejecución de webhooks; añade un encargado/copia y exige validar firma, deduplicar, verificar remitente y relacionar Message-ID, In-Reply-To y References. La referencia en el asunto solo orienta y no autoriza acceso. La API del buzón actual evita reenviar a otro proveedor, pero exige OAuth con alcance mínimo, renovación de suscripciones, reanudación desde cursor y atención a cuotas. Ambas requieren desarrollo, gestión de adjuntos/retención, acceso auditado y una cola de revisión para respuestas ambiguas. Comparar el volumen y contrato reales antes de presupuestar; no se ha contratado ni activado recepción. [Recepción de Resend](https://resend.com/docs/dashboard/receiving/introduction) · [Precios](https://resend.com/pricing)

## Aislamiento del centro de atención

El Worker requiere `SUPPORT_HYPERDRIVE`. En Node local, usar exclusivamente `SUPPORT_DATABASE_URL`. Cada transacción verifica el usuario de sesión y sus atributos antes de operar. El rol no recibe membresías ni acceso directo a los perfiles. La vista de asignación solo devuelve responsables elegibles.

La tienda utiliza `gamerperu-db` con 10 conexiones configuradas. `gamerperu-support-db` utiliza 5, con caché de consultas desactivada y el rol `gp_support_runtime` a través del pool de sesión de Supabase (puerto 5432). El total configurado es 15. El rol PostgreSQL que inicia sesión tiene `CONNECTION LIMIT 5`. El código comprueba ese límite y la identidad en cada transacción. Hyperdrive puede exceder temporalmente su límite configurado. [Documentación de Cloudflare](https://developers.cloudflare.com/hyperdrive/concepts/connection-pooling/).

Para volver a 10+0 antes de la publicación, conservar el Worker estable, cerrar la prueba remota y ejecutar `ALTER ROLE gp_support_runtime NOLOGIN PASSWORD NULL` como administrador. Comprobar por ID que la configuración de soporte carece de versiones o consumidores activos que la necesiten. Retirar únicamente esa configuración y su binding del borrador. Cerrar las sesiones restantes identificadas como `gp_support_runtime`, verificar su ausencia en `pg_stat_activity` y comprobar que `gamerperu-db` sigue en 10. Conservar los expedientes, las políticas y la clave V1. Una futura reactivación requiere una nueva credencial del rol.

## Recuperación de la clave V1

En Windows con PowerShell 7.4 o superior, preparar una carpeta de destino privada, accesible solo al custodio y SYSTEM. Verificar el SHA-256 del archivo de respaldo frente al registro operativo. Para ensayar, ejecutar en una sesión nueva:

```powershell
./scripts/support/key-custody.ps1 -Mode Verify -Directory $carpetaDelRespaldo -LocalKeyFile $destinoDPAPI
```

Introducir la contraseña independiente en el indicador oculto. El ensayo descifra el expediente sintético y compara su huella. Para recuperar la copia operativa en otro equipo Windows, repetir con `-Mode Restore` y una ruta DPAPI nueva dentro de la carpeta privada del custodio. El archivo recuperado queda vinculado al usuario Windows actual. La custodia externa se verifica desde otra ubicación con la copia cifrada y acceso independiente a la contraseña.
