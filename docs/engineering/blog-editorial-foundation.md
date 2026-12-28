# Blog GamerPerú · Persistencia y seguridad

La fase 2.1 incorpora el modelo editorial, los permisos y la protección de referencias. La fase 2.2 añade el flujo administrativo. Las rutas públicas, la navegación de la tienda y el sitemap se prepararán en su fase correspondiente. La migración 0032 crea tablas vacías. Los artículos usados para verificarla pertenecen a las pruebas aisladas.

## Fase 2.2 · Administración

El editor, el listado y la previsualización se sirven bajo `/admin/blog`. La previsualización requiere `blog:edit`, usa la última revisión guardada y responde con directivas privadas de caché y de indexación. La revisión pública queda separada de los cambios en borrador. Publicar o archivar requiere `blog:publish`.

El selector editorial solo consulta imágenes públicas y aptas para reutilización. Elegir desde Multimedia guarda una referencia en la revisión, con su texto alternativo. El selector de catálogo permite fijar una variante o resolver una opción vigente al presentar la comparación.

Los productos archivados conservan sus referencias y se identifican en el editor. Los selectores y las tarjetas comerciales de la vista previa excluyen productos y variantes fuera del catálogo. La eliminación definitiva de un producto referenciado se bloquea y muestra el motivo, incluso cuando la referencia pertenece a una revisión histórica.

La comprobación de preintegración del PR #30 confirmó en modo de lectura que Hyperdrive usa la identidad PostgreSQL `postgres`, que tiene acceso al esquema público y puede registrar auditorías. La misma capacidad se probó tras la migración en Supabase aislado. Los tests de Multimedia comprueban que un archivo huérfano sigue llegando al almacenamiento para su borrado y que un medio usado por el blog queda protegido antes de tocar R2. La migración seguía sin aplicar en producción al terminar esta verificación.

## Ciclo editorial

- `blog_articles` conserva el slug y los punteros de borrador y publicación. `blog_article_revisions` almacena el contenido, sus datos SEO y la firma pública del autor. Cada guardado añade una revisión. La fecha pública de actualización cambia al publicar una revisión.
- `blog:edit` habilita el guardado y la lectura editorial. `blog:publish` habilita publicar y archivar. La migración asigna edición a `ADMIN_CATALOG` y ambos permisos a `SUPER_ADMIN` a través de RBAC. Las cuatro tablas tienen RLS y quedan fuera de la Data API.
- Para crear, generar un UUID de artículo y usar `expectedVersion: 0`. Cada intento conserva su `requestId` hasta resolverlo. Un guardado posterior pasa la versión recibida. El bloqueo de la fila serializa las operaciones y la auditoría guarda el resultado sin el cuerpo del artículo. Reusar un identificador con otra solicitud produce un conflicto.
- El slug es editable antes de publicar. Archivar corta la lectura pública y conserva las revisiones. Los productos relacionados y las comparativas almacenan IDs, con la variante ligada a su producto. La fase pública resolverá en lote los datos del catálogo vigente.

## Multimedia y rollback

La portada y las imágenes de los bloques solo aceptan imágenes públicas reutilizables. Las referencias a medios y productos se guardan en la misma transacción que la revisión y el evento de auditoría. Las revisiones históricas conservan sus referencias.

Aplicar 0032 antes de habilitar un Worker que lea el blog. En un rollback de código, conservar la migración. El flujo anterior de Multimedia debe marcar el archivo como pendiente antes de enviar una eliminación a R2. El trigger de 0032 bloquea esa operación para los medios del blog, incluso cuando el Worker anterior desconoce la referencia. El bloqueo de fila también evita guardar una referencia a un archivo cuyo borrado se inició primero. El ensayo de compatibilidad debe verificar ambos órdenes y constatar cero llamadas de borrado al almacenamiento en el flujo anterior.

## Contrato para las rutas públicas

- Las fichas y el sitemap deben leer exclusivamente revisiones publicadas. Los listados y artículos relacionados que se almacenen en caché llevarán `blog:index`. Los datos cacheados por ficha llevarán `blog:article:<slug>`. La invalidación posterior a la publicación o el archivado expira ambas etiquetas y revalida la ficha, el índice, la categoría afectada y el sitemap.
- Cuando se creen las rutas, validar HTTP y caché del HTML y RSC con la candidata y su respaldo. Archivar una ficha precalentada debe retirarla de esas variantes de caché, del listado, de los relacionados y del sitemap. Si falla la invalidación tras guardar en la base, reintentar con el mismo `requestId` para repetir la invalidación sin duplicar la escritura ni la auditoría.
- Mientras se carezca de publicaciones editoriales reales, el blog presentará un estado vacío, permanecerá fuera del sitemap y enviará `noindex`. La navegación principal incorporará el acceso tras la autorización de lanzamiento.
