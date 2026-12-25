# Publicación de Server Actions en GamerPerú

Mantén pausados los builds automáticos, los dominios de preview y `workers.dev`. Confirma que las transformaciones por URL sigan desactivadas y que ninguna versión tenga el binding `IMAGES`.

## Preparar y validar

1. Conserva el artefacto estable. Compila el SHA integrado mediante OpenNext con una base aislada. Registra el SHA, el UUID, el `BUILD_ID` y la ruta de `.next/server/server-reference-manifest.json` de cada artefacto. Conserva sus namespaces ISR separados y verifica las huellas de los recursos estáticos compartidos antes de subirlos.
2. Incorpora la candidata al despliegue activo con el 0 % de tráfico. Crea un archivo de configuración local fuera del repositorio. Incluye `accountId`, `zoneId`, `worker` (`gamerperu-vercel`), `expectedDeployment` (ID del despliegue activo), `safeStable` (UUID del respaldo) y `versions` (arreglo con `uuid`, `sha`, `build` y `manifestPath` para cada artefacto autorizado).
3. Usa `node scripts/cloudflare/apply-server-action-rules.mjs <config> <recibo>`. Proporciona `GP_ZONE_TRANSFORMS_TOKEN` y `GP_WORKERS_TOKEN` mediante el entorno del proceso. El publicador valida la identidad de las versiones y la configuración de Cloudflare, conserva las reglas ajenas, comprueba que el despliegue siga vigente y lee de vuelta el resultado. Para un ensayo previo, añade `testMarker` a la configuración con un valor aleatorio de 32 caracteres hexadecimales. Las pruebas deben enviar ese mismo valor en `X-GP-Release-Probe`. Mantén el marcador fuera del repositorio y los logs.
4. Correlaciona los Ray IDs con el UUID ejecutado. Comprueba carrito, checkout y administración desde documentos de ambos builds, incluidas pestañas abiertas antes de cambiar porcentajes. Usa datos aislados para las mutaciones. Verifica la autenticación, los permisos y las solicitudes de origen inválido. Una respuesta HTTP 200 por sí sola no confirma que una acción terminó.
5. Quita el marcador de la configuración y aplica las reglas definitivas después de aprobar las pruebas. Mantén el respaldo y su correspondencia de acciones mientras formen parte del despliegue autorizado, incluso al 0 %. Verifica el reparto efectivo y actualiza `expectedDeployment` tras cada cambio de porcentaje. Sigue los umbrales de rendimiento y los criterios de detención aprobados para la publicación.

El generador rechaza las acciones reclamadas por más de un artefacto y los UUID ausentes del despliegue activo. En los dos dominios de la tienda, Cloudflare elimina las cabeceras de selección enviadas por el cliente. Solo aplica un UUID literal del manifiesto a solicitudes POST HTTPS de mismo origen con una sola cabecera `Next-Action`. Next.js y los handlers conservan sus controles de sesión, permisos, CSRF e idempotencia.

## Retirar una versión

Ejecuta `node scripts/cloudflare/apply-server-action-rules.mjs <config> <recibo> <uuid-a-retirar>`. El script restaura el respaldo al 100 %, confirma que el UUID afectado salió del despliegue activo y elimina sus reglas. Confirma mediante Ray IDs que las acciones del UUID retirado dejan de llegar a esa versión. Si la actualización de reglas falla, conserva el respaldo como única versión activa, verifica el reparto y ejecuta el publicador con una configuración que contenga solo ese respaldo.

En las versiones que incluyen el aviso de actualización, una acción retirada ofrece abrir la página actualizada con un GET. El operador revisa el pedido, carrito o cambio administrativo antes de repetir una operación cuyo resultado desconozca. Las pestañas que cargaron un build anterior al aviso pueden requerir que el usuario recargue manualmente.

## Versiones del editor de Historia

El bloque `product_comparison` se guarda como un tipo propio dentro de una revisión de Historia. El editor anterior rechaza una revisión activa con un tipo desconocido en lugar de cargar una copia incompleta. Los identificadores esperados de borrador y publicación impiden que una pestaña abierta antes de esos cambios sustituya el documento. El servicio actualizado también rechaza acciones sin `storyEditorVersion: 2` si hay una comparación en cualquiera de las revisiones activas.

El respaldo del PR #17 es `1dd41b1` en `codex/respaldo-comparacion-productos`, basado en `23612bf`. Durante un rollback, la tienda conserva los bloques manuales y oculta temporalmente la comparación dinámica. Las historias con una comparación en cualquiera de sus revisiones activas quedan en modo de solo lectura. El servidor rechaza guardar, descartar, publicar o retirar esas revisiones, incluso cuando una pestaña anterior envía los identificadores vigentes. Las comparaciones reaparecen al volver al build actualizado.

Antes de habilitar el bloque en producción, verifica ambos artefactos y sus manifiestos al 0 % con datos de prueba. Retira del enrutamiento las acciones de versiones incompatibles al activar el respaldo o la candidata. Usa el respaldo indicado para los rollbacks de esta publicación.

[Version Overrides de Cloudflare](https://developers.cloudflare.com/workers/versions-and-deployments/version-overrides/) · [Reglas de cabeceras de solicitud](https://developers.cloudflare.com/rules/transform/request-header-modification/)
