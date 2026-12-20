# Eliminación desde Multimedia

La acción requiere el permiso `catalog:manage`. La selección se limita a la página actual, con hasta 24 imágenes por confirmación. Un lote puede completar algunas eliminaciones y devolver los usos o errores de las demás.

PostgreSQL bloquea el activo y vuelve a verificar sus referencias. Los triggers coordinan ese bloqueo con los cambios en galerías, imágenes principales, marcas, portada, variantes, reseñas, historias y archivos de pago. Una solicitud confirmada queda registrada antes de llamar a R2. Las imágenes pendientes ya no pueden asignarse y se encuentran con el filtro **Eliminación pendiente**. Reintentar el mismo activo no duplica la auditoría ni descuenta el espacio dos veces.

R2 elimina el original del bucket público y las copias WebP que puede producir el publicador del catálogo. El presupuesto de subidas se actualiza cuando se confirman todos los borrados. Los comprobantes, las instrucciones de pago y los respaldos quedan fuera de la operación. El espacio mostrado es el de los medios públicos contabilizados por PostgreSQL. El borrado en el origen no vacía las cachés de navegador o CDN ya existentes.

Antes de eliminar una subida reciente debe vencer su URL firmada y el margen para transferencias en curso. Multimedia muestra la hora a partir de la cual se puede reintentar. El publicador manual `prepare-responsive-images.mjs --upload` necesita `DATABASE_URL` de la misma instalación para comprobar las solicitudes de eliminación con el mismo bloqueo por clave.

## Publicación y recuperación

Aplica la migración Drizzle `0030_media_library_deletion` antes de activar la versión que presenta el botón. Si se revierte el Worker, conserva la migración y las solicitudes. Una operación pendiente puede terminar al volver a ejecutar la acción desde Multimedia. Borrar un producto o quitar una asociación nunca activa este procedimiento.
