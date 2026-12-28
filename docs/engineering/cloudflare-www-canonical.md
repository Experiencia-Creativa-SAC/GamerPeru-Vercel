# Consolidación del host público de GamerPerú

La portada declara canonical a `https://gamerperu.com/` en esta rama. Las fichas, marcas, categorías, sitemap y feed ya favorecen el host sin `www`. En la auditoría, `https://www.gamerperu.com/` y las fichas en ese host devolvieron HTTP 200. [Cómo consolidar URLs duplicadas en Google](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)

La [regla candidata](./cloudflare-www-redirect.example.json) es una configuración de revisión con `enabled: false`. Corresponde a **Rules → Redirect Rules → Single Redirect** de la zona `gamerperu.com`, fase `http_request_dynamic_redirect`. Redirige solo GET y HEAD de rutas públicas listadas. Conserva la ruta y los parámetros de variante, filtros o campaña. La regla mantiene fuera de su alcance las acciones POST, API, acceso privado, checkout, carrito, manifest y recursos estáticos. [Configuración de Single Redirects](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/settings/)

## Ensayo antes de una activación definitiva

1. Registrar las reglas y el orden de evaluación de la zona. Verificar que el identificador de la regla candidata sea único y conservar la configuración vigente para rollback. La plantilla no forma parte del despliegue de Workers.
2. Con autorización separada, probar con HTTP 307 y una cabecera privada de validación. Comprobar una sola redirección hacia HTTPS sin `www` a la misma ruta, conservación de parámetros y compatibilidad con la política HTTPS de la zona. Probar una PWA instalada desde cada host. Si una PWA instalada desde `www` pierde su modo independiente al ir al host canónico, detener el cambio y documentar la compatibilidad de esas instalaciones.
3. Comparar el consentimiento existente en cada host con el comportamiento tras la redirección. Validar cookies aceptadas, rechazadas y revocadas, más una sesión nueva. Probar navegación, carrito, checkout y autenticación mediante lectura, sin transferir cookies ni credenciales entre orígenes y sin crear pedidos. Comprobar GA4 y Clarity con su consentimiento correspondiente.
4. Confirmar que el sitemap y las URLs del feed mantienen el host canónico y que no se alteraron políticas ni fuentes de Merchant Center. Comprobar y registrar caché ISR, latencia, Web App Manifest, CDN directo y ausencia de transformaciones de imágenes.
5. Solo tras aprobar el ensayo y el estado de las PWA, solicitar autorización para pasar a 308 sin la cabecera de prueba. Si aparece una regresión, retirar la regla candidata y recuperar el orden anterior. Mantener el canonical válido en HTML y considerar que un navegador puede haber almacenado el 308.

| Entrada                                                                    | Resultado esperado al finalizar la activación                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `https://www.gamerperu.com/`                                               | 308 a `https://gamerperu.com/`                                      |
| `http://www.gamerperu.com/productos/atk-sky-xsoft?color=naranja`           | 308 a `https://gamerperu.com/productos/atk-sky-xsoft?color=naranja` |
| `https://www.gamerperu.com/marcas/atk?sort=precio-menor`                   | 308 al mismo path y query en el host canónico                       |
| `https://www.gamerperu.com/feeds/google-merchant.xml`                      | 308 al feed canónico                                                |
| `https://gamerperu.com/`                                                   | 200 con canonical propio                                            |
| GET de `/cuenta`, `/checkout`, `/manifest.webmanifest` y `/_next/static/*` | La regla candidata no aplica                                        |
| POST de una Server Action                                                  | La regla candidata no aplica                                        |

Los cambios de cuenta Cloudflare requieren autorización explícita, aparte del merge o despliegue del código de esta rama.
