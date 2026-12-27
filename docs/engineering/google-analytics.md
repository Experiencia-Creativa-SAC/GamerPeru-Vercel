# GA4 en GamerPerú

## Activación

- Configura `NEXT_PUBLIC_GA4_MEASUREMENT_ID=G-QE4QC03W0Z` al compilar la versión autorizada de producción. Deja la variable vacía para compilar sin Analytics. La etiqueta requiere HTTPS en `gamerperu.com` o `www.gamerperu.com` y una aceptación explícita de cookies analíticas. Mantén vacía la variable en entornos de prueba y preview. Si validas una candidata por Version Override en el dominio oficial, intercepta las solicitudes de Google en el navegador de pruebas.
- En la propiedad GA4, entra en **Administrar → Flujos de datos → Web** y desactiva **Medición mejorada** antes de publicar. El sitio emite las vistas manualmente. Desactivar también las interacciones automáticas evita que se recojan textos de búsqueda, URL de enlaces externos o datos de formularios.
- Consulta los orígenes de intención con una dimensión personalizada de evento basada en `whatsapp_source`. Los valores son `product`, `cart` (botón flotante en el carrito), `checkout` y `general`. No configures ese evento o su valor como ingreso. La integración envía `whatsapp_click` sin importe ni datos del mensaje.

## Comprobación después de una publicación autorizada

1. Abre la tienda sin preferencias almacenadas. Verifica en la red del navegador que no se soliciten `gtag.js` ni los endpoints de GA4. Rechaza y navega de nuevo. Acepta desde **Preferencias de cookies** y comprueba que se carga una etiqueta. Retira el consentimiento y verifica que las interacciones posteriores dejan de enviarse sin recargar.
2. Abre **Informes → En tiempo real** en GA4. Con las cookies analíticas aceptadas, visita una ficha, cambia de variante, añade un producto y abre el checkout. Comprueba `page_view`, `view_item`, `add_to_cart` y `begin_checkout`. Prueba el botón de WhatsApp sin enviar el mensaje y confirma `whatsapp_click`. Evita generar un pedido real para esta comprobación.
3. Para inspeccionar una sesión propia, habilita la depuración con **Google Tag Assistant** y abre **Administrar → DebugView**. Revisa el evento y sus parámetros. Confirma los SKU, productos, variantes, precios y moneda PEN de los eventos de comercio. Comprueba que `whatsapp_click` solo identifica el origen y que las rutas privadas, parámetros, búsquedas y datos del comprador quedan fuera. Utiliza un filtro de tráfico de desarrolladores si necesitas excluir estas sesiones de los informes habituales.
4. Repite la navegación en móvil y en la PWA instalada. Las vistas se cuentan una vez por navegación pública. Los cambios de parámetros de búsqueda, variantes o filtros conservan la vista actual. Las fichas emiten `view_item` para la variante seleccionada. Se usan títulos y rutas genéricas por tipo de página para que los parámetros de rutas desconocidas no lleguen a GA4.

## Prueba aislada

Usa Supabase local con el producto de prueba `mouse-cart-e2e`. Compila con `NEXT_PUBLIC_GA4_MEASUREMENT_ID=G-TESTGA4` y ejecuta `pnpm exec playwright test --config=playwright.ga4.config.ts`. El navegador dirige el dominio oficial al servidor local, intercepta la descarga de la etiqueta y bloquea los demás destinos externos. La prueba móvil simula el modo standalone. No envía eventos a Google ni genera pedidos.

### Comprobar las solicitudes de la etiqueta real

En una máquina de pruebas, descarga el JS público del flujo con una petición GET independiente del navegador. Compila el sitio para el entorno local con el ID del flujo. Indica la ruta absoluta del archivo mediante `GA4_SDK_PATH` y ejecuta `pnpm exec playwright test --config=playwright.ga4.config.ts` con la base de pruebas local. La suite sirve ese JS desde disco y responde localmente a los colectores, incluidos sus envíos por lotes. Registra el hash del SDK en la evidencia. Repite con el artefacto OpenNext y el mismo archivo en Workers local.

Un evento generado con consentimiento puede terminar de enviarse después de revocar. Las pruebas comparan los comandos y la red: solo se admite el evento anterior, como máximo una vez y con sus dimensiones originales saneadas. Una interacción posterior debe quedar fuera de ambos. Antes de aceptar, todos los destinos analíticos deben permanecer en silencio. Los permisos publicitarios permanecen denegados.

En el SDK ensayado, `www.googletagmanager.com/a` envía telemetría muestreada de ejecución de la etiqueta (versión, comandos y módulos). `/td` comunica diagnóstico de la etiqueta (configuración, secuencia y, en ciertas muestras, `dl`, formado con el host y la ruta del documento). Su finalidad se dedujo del código y de solicitudes interceptadas. Los campos de `/td` son independientes de la dimensión saneada de la vista manual. Los layouts raíz separados obligan a cambiar de documento al entrar o salir de confirmación, recuperación, cuenta, autenticación o administración. Solo el documento público monta la etiqueta. Las respuestas privadas aplican `Referrer-Policy: no-referrer`, también al volver a la tienda. Conserva estas dos barreras al añadir rutas privadas. Las pruebas ejercitan el App Router con la descarga activa y con el SDK ya cargado. Cualquier identificador privado en la URL, cabeceras, referencia o cuerpo saliente bloquea la publicación.

[Consentimiento básico](https://developers.google.com/tag-platform/security/guides/consent?consentmode=basic) · [Medición manual de vistas de página](https://developers.google.com/analytics/devguides/collection/ga4/views) · [DebugView](https://support.google.com/analytics/answer/7201382)
