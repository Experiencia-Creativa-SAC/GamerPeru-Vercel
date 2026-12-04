# Despliegue y rollback de imágenes

## Antes de publicar las ramas

1. En [Workers & Pages](https://dash.cloudflare.com/), abre `gamerperu-vercel → Settings → Builds`.
   Con GitHub conectado, confirma **Production → Disable builds** activado y **Previews Base →
   Builds for Preview branches** desactivado. Comprueba que no haya **Deploy Hooks** ni builds
   en cola o en ejecución. Mantén pausadas ambas clases de builds durante la publicación y la
   observación. El panel indica que **Disable builds** impide los builds por push de producción.
   Los builds manuales y los Deploy Hooks siguen siendo vías independientes.
2. Confirma que Cloudflare Workers sea el único alojamiento de producción. Revisa que este
   repositorio tenga una sola integración de despliegue. Para retirar la instalación anterior de
   Vercel, limita el cambio al repositorio `Experiencia-Creativa-SAC/GamerPeru-Vercel` dentro de
   GitHub Apps o al vínculo Git del proyecto correspondiente en Vercel. Conserva las demás
   integraciones de la organización. Revisa también **Settings → Webhooks**.
3. En **GitHub → Settings → Rules → Rulesets**, verifica que
   [la regla de entrega de imágenes](./image-delivery-ruleset.json) esté activa en
   `main` y `feat/cloudflare-workers`. Confirma el check **Image delivery safety** de GitHub
   Actions, la rama al día, una aprobación, conversaciones resueltas y lista de bypass vacía.
4. Una vez verificados los disparadores externos, publica solo las ramas candidatas y abre
   PRs contra sus ramas base respectivas. Confirma que se ejecute **Image delivery safety** en
   ambos PRs, incluso con cambios solo en documentación.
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
4. Conserva `/_next/image` y `/fotos` para el HTML antiguo. Identifica primero los enlaces
   absolutos a `media.gamerperu.com` que estén en datos públicos y comprueba que los objetos
   existan en `cdn.gamerperu.com`. Migra únicamente esas referencias tras revisar el inventario.
   Las claves de objeto relativas ya usan el CDN actual. Si hay enlaces externos o HTML en
   caché con el host antiguo, propone añadirlo como dominio del bucket ya público
   `gamerperu-public-media`. Aplica el cambio de DNS solo tras la aprobación. Comprueba
   HTTPS activo, la misma imagen en ambos hosts y los headers de caché. Mantén los buckets
   privados fuera de ambos dominios y deja desactivadas las transformaciones.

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

## Despliegue gradual de imágenes

- Carga el commit integrado y revisado con el comando de Workers Builds que solo ejecuta
  `versions upload`. Compara la etiqueta SHA completa y los nombres y tipos de los bindings
  de la candidata con la versión activa. Verifica la presencia de las variables requeridas,
  el valor público `NEXT_PUBLIC_CDN_URL=https://cdn.gamerperu.com` y la ausencia de `IMAGES`
  sin imprimir valores de secretos. Confirma que el índice contiene los identificadores de
  las 4.503 entradas iniciales y registra el resultado de la primera corrida de Sharp.
- Antes de mover tráfico, ejecuta la comprobación de solo lectura de la candidata y del
  respaldo. Verifica también los bindings de la versión que ya sirve producción. Mantén
  los builds por push y las URLs públicas de versión desactivados.
- Tras la autorización de producción, conserva la versión activa como control y asigna
  a la candidata **5 %, 25 %, 50 % y 100 %**, una etapa a la vez. Ejemplo para la primera
  etapa, después de los controles anteriores:

  ```powershell
  pnpm exec wrangler versions deploy <VERSION_ACTIVA>@95% <CANDIDATA>@5% --name gamerperu-vercel
  ```

  Usa la credencial autorizada para modificar tráfico solo en este comando. Consulta
  `wrangler deployments status` tras cada cambio y registra porcentaje, hora y UUID.
  Mide la línea base en los 30 minutos anteriores. Mantén cada etapa parcial al menos
  20 minutos y espera al menos 100 solicitudes dinámicas de la candidata para comparar
  métricas por versión. En el 100 %, observa al menos 60 minutos. Con muestra insuficiente
  o métricas atrasadas, mantén la etapa y completa una prueba sintética del catálogo.

- Avanza cuando los 5xx de la candidata se mantengan por debajo de **0,5 %** y no excedan
  a la versión de control en más de **0,2 puntos porcentuales**. La latencia p95 del Worker
  y el tiempo p95 de las imágenes de la muestra deben quedar dentro de **20 %** de la
  línea base. Comprueba que catálogo y ficha muestren las imágenes, que las rutas antiguas
  respondan como se espera y que el contador de transformaciones siga en **0** en el
  intervalo observado.
- Si aparece una transformación, una regresión crítica de imágenes o acceso privado,
  restaura inmediatamente el respaldo autorizado con `pnpm cf:deploy <UUID_RESPALDO> <SHA_RESPALDO>`.
  Ante errores o latencia por encima de los límites durante dos ventanas consecutivas
  de cinco minutos, restaura el respaldo y repite las comprobaciones de red y métricas.
  Si el publicador causó el incidente, pausa su variable de activación y conserva el
  índice y los objetos para la investigación.

Véase [despliegues graduales de Workers](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/).
