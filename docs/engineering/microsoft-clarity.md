# Microsoft Clarity · Evaluación previa a Fase 1

Base `8b60794`. Proyecto `zzjvfkqnx4`. Este borrador aporta pruebas de diagnóstico. La integración de producción permanece desactivada.

## Bloqueos de la etiqueta alojada

- La etiqueta oficial y su runtime se probaron interceptando todos los destinos externos. No se envió ninguna grabación ni se ejecutó el píxel de Clarity contra Microsoft. La prueba usa el ID real y datos sintéticos.
- En la versión examinada, el atributo `data-clarity-mask` oculta el texto de la página. El POST a `/collect` todavía contiene parámetros de la URL y el referente original. Cargar la etiqueta solo en una URL inicialmente limpia tampoco protege un cambio de query dentro de la SPA.
- La configuración de enmascaramiento de parámetros que documenta Microsoft exige declarar nombres concretos. Los nombres distinguen mayúsculas y minúsculas. Una lista así no cubre parámetros desconocidos ni identificadores dentro de rutas.
- `ConsentV2` denegado permite recopilación sin cookies. Se observó emisión después de denegar. En el ensayo reducido, `stop` por separado detuvo las interacciones nuevas, pero el último lote todavía arrastraba la URL. También se observó `/c.gif` del cargador tras el consentimiento con `ad_Storage` denegado. Su efecto sobre publicidad no se da por verificado.

[Enmascaramiento en Microsoft Learn](https://learn.microsoft.com/en-us/clarity/clarity-masking) · [ConsentV2](https://learn.microsoft.com/en-us/clarity/clarity-consent-api-v2) · [Comportamiento de consentimiento](https://learn.microsoft.com/clarity/consent-management)

## Alternativas para decisión

1. **Piloto con cobertura reducida.** Limitar la grabación a un conjunto fijo de documentos públicos sin datos de usuario, por ejemplo el inicio. Carga condicionada a una URL y referencia aprobadas y a una preferencia nueva exclusiva de Clarity. Separar esos documentos de cualquier navegación que pueda introducir datos variables. Probar terminación del SDK, descargas pendientes, ventanas y navegación de regreso. La cobertura se reduce y el límite entre documentos requiere aprobación de alcance.
2. **Cobertura pública amplia.** Evaluar si Microsoft ofrece una interfaz compatible para sanear URL, referente y el sobre completo antes de transmitir, además de detener grabación. Si requiere controlar transporte o el runtime, tratarlo como una solución aparte con pruebas de compatibilidad y mantenimiento. No es equivalente a instalar el tag directo.
3. **Mantener Clarity desactivado.** Aplicable si no se acepta reducir el alcance o no se puede validar el control del payload con la etiqueta real.

En cualquier implementación autorizada, la variable `NEXT_PUBLIC_CLARITY_PROJECT_ID` debe quedar vacía por defecto. Una aceptación existente de GA4 no autoriza la grabación. Mantener checkout, confirmaciones, recuperación, cuentas, autenticación y administración fuera de los documentos grabados. Denegar publicidad en ConsentV2. Los eventos que salen al detener deben estar formados solo por datos permitidos y ya consentidos.

## Reproducción aislada

Guardar el JavaScript público del proyecto en `tag.js` y el runtime referenciado en `runtime.js`, fuera del repositorio. El ensayo verifica el loader del proyecto `zzjvfkqnx4` y el runtime `0.8.81-beta`. Requiere OpenSSL para el origen HTTPS de bucle local. Compilar la base estable con `NEXT_PUBLIC_GA4_MEASUREMENT_ID=G-QE4QC03W0Z` y Supabase de pruebas. Indicar el directorio con `CLARITY_TEST_ASSETS` y ejecutar `pnpm exec playwright test --config=playwright.clarity.config.ts`. Para Workers local, iniciar OpenNext en el mismo puerto de pruebas y permitir reutilizar ese servidor en una copia local de la configuración.

Estos casos diagnósticos pasan cuando reproducen un bloqueo. Su resultado no autoriza activar Clarity. Solo la etiqueta de Clarity usa JavaScript real en esta suite. La petición de GA4 se intercepta con un stub para comprobar que el consentimiento anterior no carga Clarity en el código estable.
