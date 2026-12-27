# Microsoft Clarity en la tienda pública

PR #23. Base `8b60794`. Proyecto `zzjvfkqnx4`.

## Configuración y alcance

- `NEXT_PUBLIC_CLARITY_PROJECT_ID` se deja vacía por defecto. La etiqueta oficial se carga de forma asíncrona en el dominio de producción, tras aceptar las grabaciones. Las pruebas usan ese mismo dominio resuelto a un servidor local.
- Conservar las cookies por defecto desactivadas en el proyecto de Microsoft Clarity. La aplicación concede `analytics_Storage` mediante ConsentV2 solo al aceptar grabaciones y mantiene `ad_Storage` denegado. La preferencia de GA4 es independiente.
- Las grabaciones cubren inicio, catálogo, fichas, categorías, marcas y carrito. Se conservan los parámetros públicos de variantes, orden, paginación y filtros reconocidos. Las URLs con parámetros ajenos al catálogo o referencias sensibles no se graban. Los navegadores sin Navigation API conservan la tienda sin activar grabaciones.
- El documento se enmascara antes de cargar el SDK. Búsquedas y checkout usan otra raíz de Next.js y conservan GA4. Confirmaciones, recuperación, cuentas, autenticación y administración mantienen sus límites de documento existentes. Las páginas públicas elegibles comparten navegación SPA.
- Al revocar, se descarta el arranque pendiente o se detiene el SDK ya cargado. El SDK puede completar el último lote de interacciones capturadas antes de revocar. Una nueva aceptación en el mismo documento arranca con una recarga limpia.

[ConsentV2](https://learn.microsoft.com/en-us/clarity/clarity-consent-api-v2) · [Enmascaramiento](https://learn.microsoft.com/en-us/clarity/clarity-masking) · [Cookies de Clarity](https://learn.microsoft.com/en-gb/clarity/setup-and-installation/cookie-list)

## Aviso unificado y contenido público

El aviso se abre al cargar la tienda cuando queda una medición por decidir. La ventana permite aceptar ambas mediciones, rechazarlas o personalizarlas. Cerrar con el botón o con Escape oculta el aviso en la pestaña durante la sesión sin registrar una decisión. Se conservan las preferencias independientes guardadas en el navegador. Aceptar GA4 anteriormente no concede permiso para Clarity. «Preferencias de cookies» permite cambiar ambas opciones desde el pie de página. Las cookies necesarias permanecen activas.

Se conserva la máscara del documento. Los atributos `data-clarity-unmask="true"` se reservan para nodos hoja en tarjetas y fichas de producto. Se pueden ver nombres, marcas, precios, atributos técnicos, fotos de catálogo con claves públicas reconocidas y etiquetas de botones comerciales. El contenido de reseñas, formularios, cuentas y mensajes conserva la máscara o la exclusión de ruta correspondiente.

El SDK real puede enviar el destino de un enlace al registrar un clic, aunque el enlace esté enmascarado. «Ver todos los resultados» envía el formulario existente de búsqueda y conserva el destino `/buscar?q=…` sin escribir el término en un enlace del documento grabado.

## Cambio en la etiqueta oficial

Con la configuración anterior, el loader observado `0.8.81-beta` solicitaba el píxel `/c.gif` pese a denegar publicidad. Una consulta aislada devolvió una redirección hacia Bing y cookies `MUID` y `SM`. La nueva descarga del proyecto, con cookies por defecto desactivadas, sirve el runtime `0.8.78` y respeta la denegación publicitaria en los ensayos. La grabación sigue funcionando con consentimiento.

## Reproducción aislada

1. Guarda fuera del repositorio la etiqueta oficial en `tag.js`, el runtime que referencia en `runtime.js` y el JavaScript público de GA4 en `gtag.js`. Usa descargas recientes para detectar cambios del proveedor.
2. Compila con `NEXT_PUBLIC_CLARITY_PROJECT_ID=zzjvfkqnx4` y `NEXT_PUBLIC_GA4_MEASUREMENT_ID=G-QE4QC03W0Z`. Configura Supabase local y las fixtures de catálogo de carrito existentes, que incluyen `mouse-cart-e2e`, `cart-qa` y `gamer-peru-cart-qa`.
3. Indica el directorio de los scripts mediante `CLARITY_TEST_ASSETS` y ejecuta `pnpm exec playwright test --config=playwright.clarity.config.ts`. El origen HTTPS de bucle local usa OpenSSL. Para Workers local, ejecuta OpenNext en el puerto 3419 y habilita `reuseExistingServer` en una copia local de la configuración.
4. Playwright ejecuta el JavaScript real y captura las solicitudes a los proveedores antes de enviarlas. Comprueba los cuerpos y cabeceras, incluida la reproducción, y utiliza marcadores sintéticos para búsqueda, pedidos y parámetros sensibles.
