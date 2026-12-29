# Blog GamerPerú · Persistencia y seguridad

La fase 2.1 incorpora el modelo editorial, los permisos y la protección de referencias. La fase 2.2 añade el flujo administrativo y la 2.3 añade las rutas públicas y el sitemap. La migración 0032 crea tablas vacías. Los artículos usados en las validaciones pertenecen a las pruebas aisladas.

## Fase 2.2 · Administración

El editor, el listado y la previsualización se sirven bajo `/admin/blog`. La previsualización requiere `blog:edit`, usa la última revisión guardada y responde con directivas privadas de caché y de indexación. La revisión pública queda separada de los cambios en borrador. Publicar o archivar requiere `blog:publish`.

El selector editorial solo consulta imágenes públicas y aptas para reutilización. Elegir desde Multimedia guarda una referencia en la revisión, con su texto alternativo. El selector de catálogo permite fijar una variante o resolver una opción vigente al presentar la comparación.

Los productos archivados conservan sus referencias y se identifican en el editor. Los selectores y las tarjetas comerciales de la vista previa excluyen productos y variantes fuera del catálogo. La eliminación definitiva de un producto referenciado se bloquea y muestra el motivo, incluso cuando la referencia pertenece a una revisión histórica.

La comprobación de preintegración del PR #30 confirmó en modo de lectura que Hyperdrive usa la identidad PostgreSQL `postgres`, que tiene acceso al esquema público y puede registrar auditorías. La misma capacidad se probó tras la migración en Supabase aislado. Los tests de Multimedia comprueban que un archivo huérfano sigue llegando al almacenamiento para su borrado y que un medio usado por el blog queda protegido antes de tocar R2. La migración seguía sin aplicar en producción al terminar esta verificación.

## Ciclo editorial

- `blog_articles` conserva el slug y los punteros de borrador y publicación. `blog_article_revisions` almacena el contenido, sus datos SEO y la firma pública del autor. Cada guardado añade una revisión. La fecha pública de actualización cambia al publicar una revisión.
- `blog:edit` habilita el guardado y la lectura editorial. `blog:publish` habilita publicar y archivar. La migración asigna edición a `ADMIN_CATALOG` y ambos permisos a `SUPER_ADMIN` a través de RBAC. Las cuatro tablas tienen RLS y quedan fuera de la Data API.
- Para crear, generar un UUID de artículo y usar `expectedVersion: 0`. Cada intento conserva su `requestId` hasta resolverlo. Un guardado posterior pasa la versión recibida. El bloqueo de la fila serializa las operaciones y la auditoría guarda el resultado sin el cuerpo del artículo. Reusar un identificador con otra solicitud produce un conflicto.
- El slug es editable antes de publicar. Archivar corta la lectura pública y conserva las revisiones. Los productos relacionados y las comparativas almacenan IDs, con la variante ligada a su producto. La presentación pública resuelve esos datos en un solo lote con el lector de comparativas del catálogo.

## Multimedia y rollback

La portada y las imágenes de los bloques solo aceptan imágenes públicas reutilizables. Las referencias a medios y productos se guardan en la misma transacción que la revisión y el evento de auditoría. Las revisiones históricas conservan sus referencias.

Aplicar 0032 antes de habilitar un Worker que lea el blog. En un rollback de código, conservar la migración. El flujo anterior de Multimedia debe marcar el archivo como pendiente antes de enviar una eliminación a R2. El trigger de 0032 bloquea esa operación para los medios del blog, incluso cuando el Worker anterior desconoce la referencia. El bloqueo de fila también evita guardar una referencia a un archivo cuyo borrado se inició primero. El ensayo de compatibilidad debe verificar ambos órdenes y constatar cero llamadas de borrado al almacenamiento en el flujo anterior.

## Fase 2.3 · Experiencia pública

- La portada y categorías vacías tienen `noindex`. El sitemap incorpora exclusivamente URLs de artículos publicados. El buscador conserva `noindex` con o sin resultados. Las fichas incluyen canonical, OpenGraph y un grafo JSON-LD de `BlogPosting` y `BreadcrumbList` basado en la revisión visible. La navegación principal queda sin acceso al blog hasta la autorización de lanzamiento.
- La portada elige la publicación con menor posición destacada y, entre iguales, la más reciente. Si nadie tiene posición destacada, usa la publicación más reciente. La paginación usa enlaces rastreables con canonical individual. Las comparativas y tarjetas enlazan a las variantes seleccionadas cuando su URL identifica una sola opción.
- La portada, los artículos, las categorías y sus páginas usan ISR de una hora. Publicar o archivar expira de inmediato las etiquetas de artículo, portada, categorías anterior y nueva y sitemap. Los artículos relacionados comparten la etiqueta de su categoría. Los precios e inventario dependen también de la etiqueta de catálogo existente. El archivado debe retirar HTML y RSC precalentados. Si falla la invalidación después de la transacción, se puede reintentar con el mismo `requestId` sin duplicar la escritura ni la auditoría.
- El buscador acepta de 3 a 80 caracteres, consulta título y resumen de hasta 1.000 publicaciones recientes y permite hasta 20 páginas de 9 resultados. Escapa comodines y ejecuta una consulta paginada sin guardar búsquedas en la caché. Los listados editoriales admiten hasta 200 páginas; el sitemap y las URLs directas conservan acceso a los demás artículos publicados.
- El blog usa un documento separado, sin cargas de GA4 ni Clarity, y política `no-referrer`. La tienda conserva su consentimiento e instrumentación. La vista previa sigue autenticada, sin caché pública ni indexación. Las imágenes editoriales usan URLs del CDN y no pasan por optimizadores en tiempo de solicitud.

Antes de una futura publicación, aplicar primero 0032 según el procedimiento autorizado y verificar el HTML y RSC al 0 % en Cloudflare. El ensayo local no sustituye la comprobación de propagación entre puntos de presencia.
