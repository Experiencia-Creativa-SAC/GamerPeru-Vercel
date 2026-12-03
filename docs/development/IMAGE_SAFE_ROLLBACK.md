# Despliegue y rollback de imágenes

`gamerperu-vercel` sirve fotos públicas desde R2. Ningún entorno de la tienda debe tener un binding
de Cloudflare Images. La interfaz de transformaciones por URL debe quedar desactivada tanto en el
Worker como en la zona. Apps que usen el mismo nombre de Worker deben pasar el mismo control.
Wrangler debe entender `images.url_transformations.enabled: false`; la versión fijada en el lockfile
lo aplica en un despliegue real. Un `--dry-run` verifica el bundle y los bindings sin cambiar ese
ajuste remoto.

1. Antes de habilitar despliegues, exigir `Image delivery safety` en las reglas de `main` y
   `feat/cloudflare-workers`. Requerir cambios vía PR y limitar bypasses. El build de OpenNext ejecuta
   el control estático aunque el despliegue se inicie desde Workers Builds. Estas reglas de GitHub y
   la revisión de la zona se aplican por separado en sus paneles.
2. Antes de restaurar una versión, consultar el despliegue y el candidato con `pnpm exec wrangler
deployments status --name gamerperu-vercel --json` y `pnpm exec wrangler versions view <ID>
--name gamerperu-vercel --json`. Revisar localmente `resources.bindings`; el nombre `IMAGES` o
   cualquier binding de tipo `images` invalida el candidato. Si no se pueden leer los bindings,
   detenerse. Confirmar también que el código del candidato pasa el control de este repositorio y
   que el esquema vigente y los archivos de R2 son compatibles.
3. Usar una versión aprobada sin binding. Si el código anterior solo existe en una versión con
   binding o carece del control, reconstruirlo en una rama con este control y con las
   transformaciones explícitamente desactivadas, probarlo antes de desplegar y usar esa versión
   como candidata. Evitar seleccionar ciegamente la versión anterior en el panel.
4. Tras una restauración autorizada, verificar todas las versiones con porcentaje activo, el
   estado de Transformations en zona y Worker, las URLs de versión, y una captura de red de la
   tienda. Revisar la métrica Images Transformations y confirmar que permanezca en cero. No probar
   URLs para transformar una imagen real: tratar cualquier solicitud detectada como regresión.

## Publicación de variantes

- Configurar el entorno de GitHub Actions `public-image-publisher` para permitir únicamente la
  rama predeterminada protegida. Sus tres secretos `IMAGE_R2_*` deben pertenecer a una credencial
  con acceso de lectura y escritura limitado a `gamerperu-public-media`. El generador no acepta
  otro bucket. Confirmar que `NEXT_PUBLIC_CDN_URL` sea `https://cdn.gamerperu.com`.
- Tras autorizar escrituras y habilitar `PUBLIC_IMAGE_VARIANTS_ENABLED=1`, ejecutar el flujo
  manual con límite 5.000 para registrar las variantes históricas. Verificar
  `/responsive/v1/index.bin` en el CDN antes de mover el tráfico al nuevo renderizado. Si hace
  falta sembrar antes de publicar el código, ejecutar el mismo script desde la revisión validada,
  primero sin `--upload`. El flujo programado procesa por tandas cada treinta minutos.
- El script usa Sharp en el runner, registra anchos efectivos y reutiliza variantes comprobadas.
  Los objetos de imagen son inmutables. Para reemplazar un original, subirlo con una clave nueva.
  El índice publica únicamente identificadores hash y anchos. Si no hay entrada, todavía no llegó
  al CDN o falla la descarga de una variante, el navegador usa el original. Las URLs antiguas
  continúan funcionando durante la transición.
