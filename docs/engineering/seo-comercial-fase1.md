# SEO comercial, fase 1

La rama añade títulos a las fichas prioritarias, un resumen SEO por párrafo con recorte por palabra, textos originales para ATK, MCHOSE y X-Raypad, enlaces y breadcrumbs en la ficha, y encabezados técnicos de nivel 2. Los enlaces editoriales a fichas se resuelven con el lector público existente. Los accesos directos por query conservan la variante solicitada.

La primera página de una marca o categoría con orden predeterminado muestra primero los productos con una variante vendible, dentro de los filtros de precio aplicados. La prioridad se calcula antes de paginar y se usa una sola cuadrícula. El filtro de cantidad disponible usa la misma fórmula que la ficha y el feed. Las consultas de conteo, los órdenes explícitos, el criterio de precio desde, el ISR y las invalidaciones existentes conservan su comportamiento.

El Sky XSoft se verificó en el feed y en la URL pública `/productos/atk-sky-xsoft?color=naranja`, SKU `ATK-SKY-XSOFT-ORANGE-LARGE`, vendible en la comprobación. Para la URL base, esta ficha elige una variante activa vendible cuando existe, con el orden habitual entre las elegibles. Los enlaces explícitos conservan su selección y una variante agotada conserva su disponibilidad. Esta decisión solo aplica a este producto.

## Cambios de contenido preparados

[Paquete para revisar](./seo-comercial-fase1-contenido.json). Contiene el slug, los SKU activos esperados y los cambios de descripción o subtítulo. Estos textos también actualizan la descripción usada por JSON-LD y por el XML cuando se aprueben y guarden en el catálogo. El paquete no es una migración ni se ejecuta por CI o por el despliegue.

- **ATK A9 Plus 2.0.** Las variantes Negro y Blanco muestran 59 g en los datos del catálogo. Se retiran 56 g y 56 ± 3 g del texto propuesto. El peso registrado permanece como referencia de la ficha. La página del fabricante para la serie A9 incluye varias revisiones, por lo que sus valores no se usan para reemplazar los del SKU local. [Serie ATK A9](https://www.atk.store/products/atk-dragonfly-a9-series-lightweight-wireless-mouse)
- **MCHOSE A7 V3 Pro+ White.** El texto se basa en la columna Pro+ del fabricante, con sensor PAW3950 TI, Omron, batería de 500 mAh, USB-C, 2.4 GHz y Bluetooth. Los 8.000 Hz se expresan para cable o 2.4 GHz. [Tabla de la serie A7 V3](https://www.mchose.store/products/mchose-a7-v3-series-lightweight-wireless-gaming-mouse)
- **MCHOSE K7 V2 Ultra+.** La Ficha técnica de ambos registros tenía `bateria = 300` en el respaldo. Se propone reemplazarla por el máximo anunciado de 385 horas, preservando la capacidad de batería y dejando explícita la dependencia de los ajustes en cada descripción. Las dos referencias White Gold mantienen sus SKU, URL y contenido editorial por separado. [Ficha del K7 V2 Ultra+](https://www.mchose.store/products/mchose-k7-v2-series-wireless-gaming-mouse)

Tras la autorización específica de contenido, contrastar cada SKU y texto vigente con el paquete y guardar desde el editor de productos para mantener la auditoría y la revalidación del catálogo. En los dos K7, revisar el valor anterior de Autonomía antes de guardar y comprobar unidad, texto, tabla y FAQ en la ficha publicada. Registrar el contenido anterior para reversión editorial. Precios, inventario, SKU, políticas comerciales, configuración de Merchant Center y redirecciones de host están fuera del paquete.
