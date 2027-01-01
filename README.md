# Portfolio Website with Nextjs, Tailwind CSS and Framer-motion

## Previsualización de borradores

El Studio integrado en `/studio` incluye Presentation. Al abrir un documento guardado, Presentation activa Next.js Draft Mode mediante un secreto temporal y muestra su borrador en el sitio. Los cambios guardados se actualizan dentro de Presentation; una pestaña externa puede requerir recarga. La vista previa ofrece navegación, clic para editar y un enlace visible para salir.

Para habilitarla en un entorno:

1. Crear en Sanity un token con permiso **Viewer** y configurar `SANITY_API_READ_TOKEN` como variable **solo del servidor** en ese entorno. No usar el token de escritura ni una variable `NEXT_PUBLIC_*`.
2. Confirmar que el origen exacto del sitio está autorizado en CORS de Sanity con credenciales para el Studio integrado. Agregar también el origen local si se probará allí. La configuración de origen y token debe estar lista antes del primer despliegue de esta integración.
3. Desplegar y abrir `/studio`, entrar en Presentation y seleccionar un documento. El acceso compartido a borradores debe permanecer desactivado; la entrada se limita al secreto temporal de una sesión del Studio.

Con `ENGLISH_ENABLED=false`, `/en` solo se abre con Draft Mode válido. El build omite la generación estática inglesa en ese caso; al cambiar la bandera se necesita un nuevo build. La vista pública usa contenido publicado y mantiene sus rutas estáticas y caché. Los borradores nuevos necesitan un slug para abrir su detalle; mientras falta, Presentation envía al listado y muestra un aviso.

Antes de dar por terminada la puesta en marcha, probar con dos sesiones separadas (editora y anónima): cambios guardados y clic para editar, proyectos y artículos nuevos, traducciones presentes y ausentes, salida y retorno al contenido publicado, `/en` bloqueado en público, ausencia de borradores en sitemap/HTML público, y cabeceras `noindex` y `private, no-store` en preview.

## Alcance del índice de búsqueda de Bug

Sanity actualiza los embeddings automáticamente al publicar o editar. La proyección versionada en [`scripts/site-search-embeddings.groq`](scripts/site-search-embeddings.groq) define qué campos entran en el índice.

Usa la CLI de Sanity con acceso al proyecto solo cuando cambie el alcance de la proyección. Confirma el dataset del entorno, compara la proyección activa con el archivo y, si difieren, aplica el archivo completo. Por ejemplo, en PowerShell, para el dataset `production` del sitio:

```powershell
npx sanity datasets embeddings status production
$siteSearchProjection = Get-Content -Raw scripts/site-search-embeddings.groq
npx sanity datasets embeddings enable production --projection $siteSearchProjection
npx sanity datasets embeddings status production
```

Comprueba que el estado llegue a `ready` y verifica búsquedas de artículos, proyectos y Sobre mí. Durante el procesamiento, el chat puede recurrir a los resultados por palabras clave.

## Currículum de Bug

La función `index-resume` del Blueprint extrae texto cuando cambia el PDF de un perfil publicado. El chat lee el índice privado con `SANITY_API_READ_TOKEN` y comprueba que corresponde al archivo vigente del idioma. El enlace público `/{locale}/curriculum` resuelve el adjunto publicado. Las citas del chat conservan el identificador del PDF consultado y muestran un aviso si esa versión ya no está publicada.

Desde un clon limpio, usa `npm run sanity:deploy` para instalar y verificar las dependencias aisladas antes de desplegar el Blueprint. Usa `npm run sanity:prepare` si solo necesitas preparar el paquete local.

Para inicializar el índice de los PDF ya publicados, instala las dependencias de la función y ejecuta la comprobación. Usa `--write` con `SANITY_API_WRITE_TOKEN` solo para guardar el índice en el dataset configurado.

```powershell
npm run sanity:prepare
node --env-file=.env.local functions/index-resume/backfill.js
node --env-file=.env.local functions/index-resume/backfill.js --write
```
