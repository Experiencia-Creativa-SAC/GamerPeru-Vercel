# Despliegue y rollback de imágenes

## Antes de publicar las ramas

1. En [Workers & Pages](https://dash.cloudflare.com/), abre `gamerperu-vercel → Settings → Builds`.
   Con GitHub conectado, confirma **Production → Disable builds** activado y **Previews Base →
   Builds for Preview branches** desactivado. Comprueba que no haya **Deploy Hooks** ni builds
   en cola o en ejecución. Mantén pausadas ambas clases de builds durante la publicación y la
   observación. El panel indica que **Disable builds** impide los builds por push de producción.
   Los builds manuales y los Deploy Hooks siguen siendo vías independientes.
2. En **Workers & Pages**, revisa si algún proyecto Pages o Worker adicional está conectado a
   este repositorio. Desconecta los que puedan publicar automáticamente. Si queda un proyecto de
   Vercel conectado, revisa **Project → Settings → Git** y desconecta el repositorio de ese
   proyecto. En GitHub revisa **Settings → Webhooks** y las aplicaciones autorizadas para
   detectar otros mecanismos de despliegue. Conserva la evidencia de estas comprobaciones.
3. Tras confirmar que ningún push genera una versión pública, publica únicamente las ramas de
   trabajo y abre PRs contra `main` y `feat/cloudflare-workers` desde sus candidatas respectivas.
   En cada PR confirma que aparece el check de GitHub Actions **Image delivery safety**, incluso con cambios solo en documentación.
4. En GitHub abre **Settings → Rules → Rulesets → New ruleset → Import a ruleset** e importa
   [image-delivery-ruleset.json](./image-delivery-ruleset.json). Revisa **Active**, las dos ramas
   objetivo, el check de GitHub Actions, **Require branches to be up to date**, una aprobación,
   conversaciones resueltas y lista de bypass vacía. Guarda y verifica que la regla quede activa
   en las dos ramas antes de fusionar. Si se cargan vía API, aplica el mismo JSON por el endpoint
   de reglas del repositorio y verifica las reglas efectivas de cada rama.
5. Limita **Workers Scripts Edit** y el acceso al rollback del panel a los responsables de la
   operación. Retira credenciales antiguas de despliegue que ya no se usen, incluidas las de
   Workers Builds si son exclusivas de este proyecto. El flujo **Cloudflare Production** de
   GitHub solo consulta y registra despliegues de Workers Builds. Mantén la variable del
   repositorio `CLOUDFLARE_PUSH_BUILDS_ENABLED` en `0` o sin valor mientras los builds por push
   estén pausados. Si se reactivan en el futuro, verifica los controles antes de ponerla en `1`.

Véanse [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/),
[Deploy Hooks](https://developers.cloudflare.com/workers/ci-cd/builds/deploy-hooks/) y
[reglas de GitHub](https://docs.github.com/en/rest/repos/rules).

## Cloudflare Images y URLs antiguas

1. En el panel de la cuenta, abre **Images → Transformations**, selecciona **gamerperu.com** y
   coloca **Transformations** en **Off**. Si ya está apagado, registra el estado. Recarga y
   verifica que siga en **Off**. La comprobación equivalente es
   `GET /zones/<ZONE_ID>/settings/transformations` con resultado `value: "off"`.
2. El Worker tiene un interruptor independiente. Un operador autorizado puede inspeccionar y
   fijar el valor explícito con la API oficial. Usa un token de edición autorizado, suministrado
   por el gestor de secretos de la estación bajo `CLOUDFLARE_API_TOKEN`. Guarda los tokens fuera
   del historial, los logs y el repositorio.

   ```powershell
   $endpoint = "https://api.cloudflare.com/client/v4/accounts/$env:CLOUDFLARE_ACCOUNT_ID/settings/transformations/workers/gamerperu-vercel"
   $headers = @{ Authorization = "Bearer $env:CLOUDFLARE_API_TOKEN" }
   (Invoke-RestMethod -Method Get -Uri $endpoint -Headers $headers).result
   (Invoke-RestMethod -Method Put -Uri $endpoint -Headers $headers -ContentType "application/json" -Body '{"enabled":false}').result
   (Invoke-RestMethod -Method Get -Uri $endpoint -Headers $headers).result
   ```

   Comprueba `enabled: false`. `null` indica que el Worker no tiene una configuración
   explícita. Repite para cualquier otro nombre de Worker o entorno de este proyecto que sirva
   imágenes. El comando `versions upload` por sí solo no aplica ese ajuste remoto.

3. Abre **Workers & Pages → gamerperu-vercel → Settings → Domains & Routes** y desactiva las
   **Version URLs**. Comprueba `previews_enabled: false` en
   `GET /accounts/<ACCOUNT_ID>/workers/scripts/gamerperu-vercel/subdomain`.
   Comprueba que los dominios actuales `gamerperu.com` y `www.gamerperu.com` sigan asignados.
   Revisa las reglas de reescritura y redirección de la zona y elimina cualquier destino de
   transformación de imágenes que pertenezca a GamerPerú. Consulta el contador en
   **Images → Transformations** antes y después del lanzamiento, sin invocar una URL de
   transformación para probarlo.
4. `/_next/image` y `/fotos` seguirán atendiendo HTML antiguo. Una página que ya contenga una
   URL absoluta de `media.gamerperu.com` requiere conservar ese host mientras haya cachés
   antiguas. Si sigue sin resolver, configura un alias autorizado en
   **R2 Object Storage → gamerperu-public-media → Settings → Custom Domains → Add** para
   `media.gamerperu.com`. Espera estado **Active** y valida `GET` sobre una foto pública
   conocida, la misma ruta en `cdn.gamerperu.com` y los headers de caché. El código nuevo
   sigue emitiendo `cdn.gamerperu.com`. El bucket de comprobantes queda fuera de estos dominios.

Véanse [Transform via URL](https://developers.cloudflare.com/images/optimization/transformations/url/),
[Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/)
y [R2 Custom Domains](https://developers.cloudflare.com/r2/buckets/public-buckets/#connect-a-bucket-to-a-custom-domain).

## Credenciales e índice inicial

1. En **R2 Object Storage → Overview → Manage API Tokens → Create Account API token**, usa
   **Object Read & Write → Apply to specific buckets only → gamerperu-public-media**. Nombra la
   credencial `gamerperu-public-variants` y registra vencimiento y responsable. El token no
   administra buckets y no tiene acceso a comprobantes, staging, copias, ni al Worker. Para
   inventario o exportación local basta un segundo token con **Object Read** sobre ese bucket.
2. En GitHub crea **Settings → Environments → public-image-publisher**. En **Deployment
   branches and tags** selecciona **Selected branches and tags** y permite únicamente la rama
   de producción vigente `feat/cloudflare-workers`. Guarda como secretos del entorno
   `IMAGE_R2_ACCOUNT_ID`, `IMAGE_R2_ACCESS_KEY_ID` y `IMAGE_R2_SECRET_ACCESS_KEY`. Conserva
   `PUBLIC_IMAGE_VARIANTS_ENABLED` sin valor o en `0` durante la preparación. No reutilices las
   credenciales R2 de la aplicación o del operador de despliegue.
3. Desde la revisión validada se puede exportar un binario local con credenciales **Object Read**.

   ```powershell
   node scripts/catalog/prepare-responsive-images.mjs --limit=5000 --export-existing=./index-inicial-candidato.bin
   Get-FileHash ./index-inicial-candidato.bin -Algorithm SHA256
   ```

   Comprueba `indexed`, `remaining`, `failures`, `missingVariants` y SHA-256. La exportación
   comprueba dimensiones y ETags y omite originales que todavía no tienen todas sus variantes.
   Es solo evidencia. El publicador es el que escribe variantes y actualiza el índice y el
   registro de estado, con sus respectivas condiciones de escritura.

4. Tras autorizar **la escritura en R2**, y antes de promover el Worker, desde esa misma
   revisión ejecuta `node scripts/catalog/prepare-responsive-images.mjs --upload --limit=5000`
   con el token acotado. Deja el cron deshabilitado durante esta siembra. Comprueba
   `failures: 0` y repite si quedan tandas por procesar. Comprueba en
   `https://cdn.gamerperu.com/responsive/v1/index.bin` la respuesta 200, tipo
   `application/octet-stream`, un tamaño positivo múltiplo de 16 y SHA-256 coherente con el
   inventario preparado. Comprueba cabeceras y dimensiones de muestras de ambos anchos, y
   que el HTML de la candidata selecciona el original si falta una variante.
5. Tras el lanzamiento y con autorización, activa `PUBLIC_IMAGE_VARIANTS_ENABLED=1` en
   **Settings → Secrets and variables → Actions → Variables**. Ejecuta el flujo manual para
   comprobarlo. El programado reutiliza los objetos comprobados y procesa por tandas. Para
   reemplazar una imagen sube una clave nueva. No borres objetos históricos durante la ventana
   de rollback.

Véase [credenciales de R2](https://developers.cloudflare.com/r2/api/tokens/).

## Promoción y rollback

1. Confirma el check obligatorio de CI, las pruebas de Playwright, el índice de R2, la
   compatibilidad con la base de datos y la autorización explícita de producción. Desde un
   checkout limpio de la revisión validada, con las variables públicas correctas:

   ```powershell
   pnpm install --frozen-lockfile
   pnpm cf:build
   pnpm exec wrangler deploy --dry-run
   ```

2. Identifica la versión activa y verifica sus bindings. Registra un UUID de rollback cuyo
   código se haya probado y etiquetado con el SHA completo. Si no existe uno, prepara y etiqueta
   una candidata con código anterior que tenga el guard y una configuración sin binding. Un
   binario histórico con el binding queda descartado aunque haya funcionado en producción.
3. Tras la autorización, con las URLs de versión ya desactivadas y los builds por push pausados,
   carga el artefacto validado con `pnpm exec opennextjs-cloudflare upload -- --tag <SHA_COMPLETO>`.
   OpenNext puede preparar las entradas de caché en R2 al cargar. Registra el UUID que devuelve
   Cloudflare. Cargar una versión no la promueve a tráfico. Comprueba con un token de lectura
   en `CLOUDFLARE_API_TOKEN` y la cuenta en `CLOUDFLARE_ACCOUNT_ID`:

   ```powershell
   node scripts/check-cloudflare-image-release.mjs <UUID> <SHA_COMPLETO>
   ```

4. Para promover o restaurar, usa `pnpm cf:deploy <UUID> <SHA_COMPLETO>`. La comprobación de
   Cloudflare se ejecuta otra vez antes de tocar tráfico. El token de escritura de despliegue
   solo se usa en Wrangler y se obtiene en la estación del operador mediante
   `CLOUDFLARE_RELEASE_TOKEN`. Wrangler solicita confirmación y mueve el 100 % al UUID
   explícito. Evita los rollbacks automáticos y el botón de restaurar la revisión anterior en
   el panel. Administra por separado quién puede usar el panel y llamar a la API directamente.
5. Confirma todas las versiones con porcentaje activo mediante
   `pnpm exec wrangler deployments status --name gamerperu-vercel --json`. Revisa homepage,
   catálogo, detalle, megamenú, búsqueda, favoritos, carrito y administración. Comprueba
   solicitudes directas al CDN, compatibilidad con enlaces heredados, errores de render y de
   red, y cero transformaciones en el intervalo posterior. Si aparece tráfico de transformación,
   una regresión crítica del catálogo, errores de imágenes sostenidos o pérdida de acceso
   privado, restaura el UUID aprobado con la misma comprobación, detén el workflow de variantes
   si causó el incidente y vuelve a confirmar tráfico y métricas. Conserva objetos e índice de R2.
