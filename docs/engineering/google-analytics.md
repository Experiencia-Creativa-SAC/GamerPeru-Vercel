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

[Consentimiento básico](https://developers.google.com/tag-platform/security/guides/consent?consentmode=basic) · [Medición manual de vistas de página](https://developers.google.com/analytics/devguides/collection/ga4/views) · [DebugView](https://support.google.com/analytics/answer/7201382)
