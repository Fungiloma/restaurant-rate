# Restaurant Rater v4

PWA para puntuar restaurantes en grupo. Sustituirá a la v3 (`/index.html`, Firebase), que sigue en producción hasta el cambio.

| Carpeta | Contenido |
|---|---|
| `shared/` | Cálculo de notas y contrato de datos, comunes a servidor y navegador |
| `worker/` | API en Cloudflare Workers (Hono) y sesión con Google |
| `migrations/` | Esquema de D1 |
| `src/` | Interfaz en React |
| `scripts/` | Importación desde Firebase, iconos y service worker |
| `old-address/` | Los dos archivos que el día del cambio sustituyen a los de la v3 |
| `tests/` | Cálculo, API sobre D1 local y recorrido en navegador |

## Desarrollo

`npm ci`, `npm run dev` y http://localhost:8787. En local hay un acceso sin Google; exige `DEV_LOGIN` y un host local.

`npm run check` ejecuta tipos, pruebas y build. `npm run e2e` recorre la app en Chromium (requiere Playwright y un build previo): `tests/e2e.mjs` es el uso normal; `tests/e2e-fallos.mjs`, lo que pasa cuando algo falla; `tests/e2e-tactil.mjs`, los deslizadores y el «atrás» con toques reales, y `tests/e2e-versiones.mjs`, varias versiones publicadas seguidas con mala red y el día del cambio en un móvil con la v3. Con `PORT` se lanzan a la vez y con `CONFIG=.inline/wrangler.json` prueban el empaquetado.

## Decisiones

- **Permisos.** El grupo público, el ranking de los fundadores, lo ve cualquiera. Sus miembros son los fundadores: escriben en él y ven los demás grupos, sin poder cambiarlos. Un grupo ajeno responde igual que uno inexistente.
- **Visitas en JSON validado** (`visits.data`) con las columnas de búsqueda aparte: se guardan de forma atómica y el historial es una copia completa. A cambio, las estadísticas por plato se calculan en el cliente; con miles de visitas convendría separarlas en tablas.
- **Cada principal individual lleva `dinerId`.** En la v3 se asignaban por orden alfabético y cambiar la mesa descolocaba las notas.
- **Sin conexión.** Las visitas se guardan antes en el móvil y se suben por separado. El servidor es idempotente y rechaza los cambios sobre una versión antigua. Borrar sí exige conexión. Lo que aún no ha subido se puede descartar desde su ficha, salvo a medias de una subida, que podría entrar igual; si ya había llegado al servidor, allí sigue. Con ello se quita la edición a medias de esa visita, y se avisa. Las pestañas comparten `localStorage`: cada visita pendiente y el borrador tienen su propia clave, así que lo que guarda una no lo borra otra que lea con retraso. Si algo falla se reintenta solo, con esperas de 5 segundos a 5 minutos. Con el móvil lleno, lo que sustituye a otra cosa se escribe antes de quitarla y, si hace falta sitio, se borran los datos descargados.
- **Guardar y recargar van aparte.** Cuando el servidor acepta un cambio se ve al momento y se confirma. Lo nuevo se descarga después: si eso falla no ha fallado la acción, y se reintenta solo. Lo que se pidió antes de un cambio y llega después se vuelve a pedir, para que no lo tape. Si una acción falla también se mira otra vez cómo está todo, porque pudo llegar sin que llegara la respuesta. Una respuesta que tarda no cambia la pantalla ni el grupo que se haya elegido mientras.
- **Lo que se está viendo, al día.** Se descargan el grupo elegido y, si es otro, el de la visita o el borrador abiertos: al abrirlos, al volver a la app y al volver la red. Si la visita que se edita ha cambiado o la han borrado, se dice en ese momento y no al guardar.
- **Una versión, entera o nada.** La app se abre siempre de la copia guardada, con el HTML y el JS de la misma versión, y la nueva se descarga aparte. Cuando está completa se abre la siguiente vez, o al dejar la app en segundo plano si no hay nada a medias; a quien está puntuando no se le recarga nunca. Se conserva también la versión anterior, por si hay una pantalla suya a medio cargar.
- **Los deslizadores leen el gesto ellos mismos.** El control del navegador no recibe el dedo, solo el teclado y el lector de pantalla. La nota se guarda al soltar, y solo si el gesto empezó en horizontal o fue un toque sin moverse. Si el navegador lo usa para desplazar la página, no cambia nada.
- **«Atrás» en el móvil.** Cierra la hoja abierta o vuelve al paso anterior del formulario; desde el primero sale y el borrador se queda. No añade entradas al historial: vuelve a la que había. Si se entró en el formulario con un enlace directo, sin otra pantalla antes, el navegador sale de la app sin preguntar. Lo mismo con una hoja abierta en la primera pantalla: en Android es el propio diálogo del navegador el que debe atender el gesto. Cerrarla nosotros obligaría a añadir entradas.
- **iPhone con iOS 15.4 o posterior.** Antes faltan `crypto.randomUUID`, `<dialog>` y `Array.at`. `scripts/safari.mjs` para el build si se cuela algo más nuevo que impida arrancar.
- **Lo pendiente es de quien lo guardó.** Si en ese móvil entra otra cuenta, no se sube con ella sin preguntar, y cerrar sesión no lo borra. Solo se ofrece a quien puede guardarlo en ese grupo, y sigue siendo de quien era hasta que el servidor lo acepta. El borrador, igual: antes de seguirlo dice de quién es, pregunta y comprueba que se podrá guardar. De lo guardado por versiones antiguas con la sesión caducada no se sabe el dueño: también se pregunta.
- **Borrar la cuenta.** Un grupo pasa a su miembro más antiguo y, si no hay nadie más, se borra con ella: el diálogo dice cuáles son.
- **Sesión.** Dura 180 días desde el último uso: se renueva sola, una vez al día como mucho. Al caducar o cerrarla, el móvil recuerda el grupo elegido por esa cuenta.
- **Lo que no se pudo subir no se pierde.** Aunque el grupo desaparezca, la visita y el borrador se pueden abrir, descargar y descartar.
- **Una edición recuerda cómo era la visita.** Si no se ha cambiado nada no queda borrador y se abre la versión actual (tampoco queda de una visita nueva sin nada escrito); si se ha cambiado y la visita también, se avisa antes de seguir.
- **Repetir no duplica ni da error.** Lo que ya está hecho se da por hecho: eliminar o expulsar a un comensal, salir de un grupo y borrarlo. Que un grupo está borrado solo lo sabe quien lo administraba, y salir responde lo mismo a quien no está en él, exista o no. Si al borrar la cuenta o cerrar la sesión se pierde la respuesta, lo de esa cuenta se quita del móvil cuando el servidor dice que ya no hay sesión. Al crear un grupo o un comensal, el móvil envía el identificador y lo repite si no le llega la respuesta. El del grupo se deriva de la cuenta, así que no puede coincidir con el de otra. Una visita que se vuelve a editar antes de que llegue la respuesta guarda también lo ya enviado: si al subirla choca, lo reenvía para saber si el choque es consigo misma. En una edición solo se da por propio si es la versión siguiente y la guardó la misma cuenta. Si lo último que se envió ya entró y otra persona lo ha cambiado después, no hay conflicto: se da por subido y se carga la versión actual. Pasar por la papelera y volver sin cambios tampoco es un conflicto.
- **Importar solo añade.** Lo que ya está en el grupo, también en la papelera, se salta sin mirar cómo viene en la copia. Si una visita nueva no vale, dice cuál y no importa nada. Acepta copias de la v3 y de la v4, no cambia lo que ya existe y repetirla no duplica. Lo que está en la papelera se queda en ella, y dice cuántas son. Una grande se envía de 25 en 25 visitas, porque el plan gratuito de Cloudflare da 10 ms de CPU por petición y validar cien los agota (medido en local). Antes de guardar la primera parte se comprueban todas; si se corta la red a mitad, la app dice cuántas han entrado y al repetirla sigue donde estaba. Las consultas no limitan: caben 50 por petición y un lote cuenta como una.
- **Ranking por plato.** Se calcula en el móvil con lo ya descargado (`src/dishes.ts`), sin tocar la base. Los platos se agrupan por familias según cómo empieza el nombre, sin contar cantidades ni presentaciones: «Media ración de croquetas» son croquetas y «Pimientos rellenos de arroz», nada. Lo que sigue solo la cambia si dice que está hecho de otra cosa: `src/foods.ts` reparte los alimentos en clases y `src/families.ts` dice de cuáles puede ser cada familia. «Costillas de maíz» no son costillas; «Costillas Smoke» y «Costillas de la abuela», sí, porque un nombre propio, un lugar, un adjetivo o una marca no cambian nada. En los núcleos que engañan («tacos», «jamón», «raviolis», «tarta», «presa»…) tampoco vale un «de» con una palabra desconocida, y unos «Tacos de atún» solo son tacos si el nombre o la cocina dicen que son mexicanos. Hay nombres que en cada cocina son una cosa: los tallarines, los fideos, los vermicelli y la bavette solo son pasta en una italiana o una pizzería, o si lo dice la salsa («al pesto»); las empanadillas y los raviolis, solo gyozas en una cocina asiática, si el nombre dice de dónde son o, fuera de una italiana, si van al vapor o a la plancha; y a secas, unos «Macarrones» de pastelería o una «Tortilla» francesa no van a ninguna. En la duda, ninguna familia. Lo comprueban las listas de `tests/tandas.ts`, el cruce de cada núcleo con los alimentos de `tests/alimentos.ts` y, al revés, con las palabras que no cambian nada de `tests/inocuas.ts`. En una italiana, un principal con un nombre que solo tiene una pizza («Margherita», «Diavola») también lo es. Al buscar, una palabra abre la familia si la nombra («pasta»), y si la familia tiene dos nombres vale cualquiera («jamón» o «cecina»); si es más concreta («paella»), se busca lo escrito. Primero sale el ranking de lo buscado y debajo, aparte y sin puesto, lo que solo lo lleva en el nombre, aunque no haya ninguno para el ranking. Lo escrito puede repartirse entre el plato y el restaurante («croquetas pepe»): es el resultado si no hay platos que lo lleven todo, y si los hay va debajo. Basta el principio de cada palabra, salvo que lo escrito ya sea una palabra entera de algún plato («pan» no trae «Panceta»). En una hamburguesería o una pizzería, todo principal cuenta como hamburguesa o pizza aunque no se conozca su nombre, salvo que diga claramente que es otro plato, un postre, una guarnición o una forma de cocinar que no les va («Salmón al horno», «Onion rings»). No lo dicen un ingrediente o una salsa sueltos («Berenjena», «Carbonara», «Gambas y ajo») ni un artículo delante («La Teriyaki», «La Raclette»). Sus entrantes y postres van como en cualquier otro sitio. La fideuá se compara con los arroces, en «Arroces y fideuás», que se abre buscando cualquiera de los dos. Cada restaurante tiene un puesto, con su mejor plato. No entra lo que nadie probó ni los nombres automáticos: «Principal de …» nunca, lleve el nombre que lleve.
- **Todo por restaurante.** Restaurantes, GeoRanking y «Mejor» usan la media de las visitas de cada sitio, y cada sitio cuenta una vez. Los filtros eligen sitios, no visitas: no cambian su nota.
- **Un nombre para cada ciudad.** Si una que no está en la lista se ha escrito de varias formas, el ranking enseña la más usada, la misma en GeoRanking y en los filtros (`groupBy` en `src/lib.ts`).
- **El precio es un campo de texto.** El de números del navegador depende del idioma: en inglés, «12,5» era 125. Vale con coma o con punto, y lo que no es un precio se queda escrito y no deja guardar.
- **Redondeo.** Las notas se guardan enteras y solo se redondean al enseñarlas. Un empate va hacia arriba: 6,925 se ve como 6,93, aunque la v3 enseñaba 6,92.
- **Nada se borra de verdad.** Hay papelera y `visit_history` guarda cada versión con su autor.

## Migración desde Firebase

`node scripts/import-legacy.ts copia.json fundadores.import.sql --owner=… --founders=… --base-url=…` genera el SQL y se detiene si cambia alguna nota. La salida contiene datos personales e invitaciones: está en `.gitignore` y no se sube.

Con `--accept-changes` sigue aunque cambie alguna nota. Hay cuatro causas. Tres contaban en la v3 y aquí no: «No probó» en un principal individual, los ajustes de servicio y precio de alguien que ya no está en la mesa, y los principales compartidos cuando nadie probó ninguno, que contaban como un 5. La cuarta es al revés: alguien de la mesa que no tiene entrada en `adjustments` cuenta aquí como un 0 en la media de servicio y precio, y la v3 hacía la media sin esa persona. Con `--fix` se corrigen datos de visitas concretas, antes de recorrerlas, validarlas y comparar las notas: vale también para una lista estropeada. Un campo que no existe o un valor que no vale lo detienen. Si una visita no vale, dice cuál y qué campo, y avisa si lleva un comensal que no está en la copia: una visita compartida así se copia, pero no se podrá volver a guardar hasta quitarlo de la mesa. Se evita poniendo en `--fix` sus `diners`, solo con quienes sí están. También avisa si una visita está a la vez en `visits` y en `deleted_visits`: la copia, y quien lo lanza decide.

Si alguien ha importado antes una copia de la v3 en otro grupo, sus visitas y comensales pueden tener ya esos identificadores. El SQL se para antes de tocar nada, los nombra todos y da, sola en una línea, la opción `--own-ids=…`: se repite el script añadiéndola tal cual y a esos se les da otro identificador, siempre el mismo y el que les daría «Importar copia». Lo del otro grupo no cambia. Hay que ponerlo también en las copias siguientes, y en `--fix` se siguen usando los de la copia.

### El día del cambio

`--replace` vuelve a copiarlo todo sobre el grupo que ya existe. Conserva cuentas, miembros, comensales vinculados y los demás grupos, pero **lo hecho en la app nueva dentro de este grupo se pierde**: borra las visitas creadas o editadas en ella, anula las invitaciones sin usar, vuelve a mostrar a los comensales ocultos y deshace los cambios de nombre. El script no consulta la base, así que antes de aplicar el SQL hay que mirar cuánto es:

```sql
SELECT
  (SELECT count(*) FROM visits v WHERE v.group_id = 'fundadores' AND NOT EXISTS (SELECT 1 FROM visit_history h WHERE h.visit_id = v.id AND h.action = 'import' AND json_type(h.snapshot, '$.data') IS NULL)) AS visitas_nuevas,
  (SELECT count(*) FROM visits v WHERE v.group_id = 'fundadores' AND v.version > (SELECT max(h.version) FROM visit_history h WHERE h.visit_id = v.id AND h.action = 'import' AND json_type(h.snapshot, '$.data') IS NULL)) AS visitas_cambiadas,
  (SELECT count(*) FROM invites WHERE group_id = 'fundadores' AND used_at IS NULL AND expires_at > unixepoch() * 1000) AS invitaciones_sin_usar,
  (SELECT count(*) FROM people WHERE group_id = 'fundadores' AND deleted_at IS NOT NULL) AS comensales_ocultos;
```

Las visitas metidas en la app con «Importar copia» cuentan como nuevas: también se borran. En el historial se distinguen porque llevan `data`, y las que copió este script, no.

Los cambios de nombre no se pueden contar, porque no queda el anterior: se comparan con la copia los de `SELECT id, name FROM people WHERE group_id = 'fundadores'`.

Las visitas copiadas toman un número de versión que parte de la hora en que se aplica el SQL y es mayor que cualquiera anterior del grupo, así que no se repite aunque se vuelva atrás y se copie otra vez. Así, una edición o un borrador que se quedara en un móvil avisa de un conflicto en vez de pisar lo corregido en la v3.

1. **Vaciar la app nueva y cerrar la v3.** En la app nueva, cada uno la abre con red hasta que no quede ninguna visita sin subir, y termina o descarta el borrador que tenga. En la v3, todos los que puntúan pulsan «Sincronizar» y dejan de usarla. Después, las reglas de Firebase pasan a solo lectura. Lo que se guarde en ella más tarde no llegaría aquí.
2. **Sacar la copia de Firebase**, ya cerrada, y generar el SQL con `--replace` y `--base-url`, que con él es obligatorio: es a donde llevan las invitaciones. Vale la exportación de la base entera, no el fichero del botón «Exportar» de la v3. Hay que leer lo que dice el script: las notas y las ciudades que cambian, y las que no están en la lista.
   El script solo mira `public/ciudades.json`, así que esas ciudades pueden estar en la tabla `cities`. Cada una se busca en la app nueva, como al puntuar, o en `/api/cities?q=…`:
   - si sale, con ese u otro nombre, no hay que hacer nada: la app enseña el de la lista. Si el nombre también puede ser otro sitio, sale pero no se cambia: se comprueba el día de la copia y, si hace falta, se pone el bueno en `--fix`;
   - si no sale y está bien escrita, tampoco;
   - si está mal escrita, se corrige con `--fix`, en todas las visitas a esa ciudad.

   Si se queda alguna sin corregir no se pierde nada, pero esa ciudad saldrá en la app con el nombre de la copia, y con dos si se puntúa allí otro restaurante eligiéndola en la lista.
3. **Poder volver atrás.** `wrangler d1 time-travel info DB` da el marcador de ese momento: se apunta. Además, `wrangler d1 export DB --remote --output=antes.import.sql` (lleva datos personales).
4. **La consulta de arriba.** Lo que no se pueda perder se pasa antes a la v3, y se vuelve al paso 1. Descargar el grupo desde la app e importarlo después solo sirve para visitas nuevas y quitando del fichero las demás: importar no cambia las que ya existen, así que las ediciones no volverían y sí las borradas en la v3.
5. **Copiar.** `wrangler d1 execute DB --remote --file fundadores.import.sql`. Si comensales o visitas tienen el identificador de otro grupo (arriba se explica la salida, `--own-ids`), o quedarían dos comensales activos con el mismo nombre, se para con «PARADO: …» antes de tocar nada.
6. **Comprobar** el número de visitas, las notas y el ranking frente a la v3. Si algo no cuadra, volver atrás.
7. **Abrir.** Se envían las invitaciones nuevas y la dirección antigua lleva a la nueva. En la raíz del repositorio, `sw.js` e `index.html` se sustituyen **a la vez** por los de `app/old-address/`; lo demás de la raíz no se toca. Cambiar solo `index.html` no llega a quien ya usa la v3, porque su `sw.js` sirve siempre lo guardado. Los dos se quedan ahí para siempre: hay móviles que tardarán meses en volver.

   Lo que se verá: quien abra la v3 puede verla un momento, hasta que el navegador recoge el `sw.js` nuevo, y la pestaña cambia sola a «Restaurant Rater ha cambiado de dirección»; también las demás que tuviera abiertas. Si en ese móvil quedan visitas de la v3, la página espera y ofrece «Descargar copia», que se puede abrir con «Importar copia»; si no, pasa directa a la app nueva. No se borra nada de lo guardado, solo las cachés `rater-v…`. Sin red puede salir un error del navegador hasta que vuelva. GitHub Pages tarda unos minutos en publicar y su caché dura diez.

   La v3 y su base se conservan, en solo lectura. Para volver a ella se restauran los dos archivos con otro número en `CACHE`.

Para volver atrás: `wrangler d1 time-travel restore DB --bookmark=<marcador>`. Devuelve la base entera a ese momento, también lo que se haya hecho después en los demás grupos, y se puede deshacer. `antes.import.sql` es la segunda red: solo se puede cargar en una base vacía, cambiando luego el `database_id`.

## Ciudades

La ciudad se elige de una lista, para que cada una se escriba siempre igual. `public/ciudades.json` lleva España, las capitales y las ciudades grandes, y funciona sin conexión; la tabla `cities` de D1 tiene unas 227.500 de todo el mundo, agrupadas por prefijo para que cada búsqueda lea una sola fila.

- **Un nombre, un sitio.** Dentro de un país no hay dos con el mismo nombre: la mayor se lo queda y las demás llevan la región entre paréntesis. Tampoco se lo queda una pequeña si así se conoce a otra mucho mayor: «Figueras» es Figueres y la otra, «Figueras (Asturias)».
- **Cada punto, en su municipio.** Los sitios de GeoNames se sitúan en el mapa municipal del IGN. Solo se unen a un municipio si se llaman como él y están al lado; si no, son otra localidad, con la provincia que les toca.
- **Escrito de otra forma.** Lo que no está se puede escribir a mano con su país. En la base queda lo que escribió cada cual, también en una copia importada, y el servidor pone el nombre de la lista al leer, si no hay duda. Así un restaurante no queda partido en dos porque su ciudad esté escrita de varias formas, y guardar una visita nunca cambia las demás. A una ciudad que no está en la lista se le deja el nombre de cada visita; al agrupar no cuentan tildes, mayúsculas ni signos. Cuesta dos consultas más al abrir un grupo: unas mil filas con sesenta ciudades distintas, de los cinco millones diarios del plan gratuito. Las formas que también podrían ser otro sitio van marcadas con «~» en los datos: sirven para buscar, no para renombrar. Un nombre a medias solo renombra si nadie más empieza así o si es de una ciudad diez veces mayor que las demás: «Jerez» sí, «Mollet» no.
- **Las islas también valen.** «Menorca» o «La Palma» son un sitio propio, distinto de sus municipios. «Ibiza» y «Formentera» llevan al municipio.
- **Portugal antes que Brasil.** Muchas ciudades se llaman igual en los dos: después de España va la portuguesa.
- **La lista no se mueve.** Lo del móvil sale al momento y lo del servidor se añade detrás.

`scripts/cities.ts` genera las dos cosas a partir de GeoNames, el INE, el IGN y Natural Earth; su cabecera dice de dónde sale cada fichero y con qué versión. Los nombres en castellano que faltan ahí vienen de es.wikipedia (`scripts/datos/wikipedia.json`) y lo corregido a mano está en `scripts/datos/correcciones.ts`. `ciudades.sql` no se sube al repositorio: se carga con `wrangler d1 execute DB --remote --file ciudades.sql`. Sin esa carga la app funciona, pero solo con la lista del móvil.

## Despliegue

1. `wrangler d1 create restaurant-rater --location weur` y copiar el `database_id` a `wrangler.jsonc`.
2. `wrangler d1 migrations apply DB --remote`, cargar `ciudades.sql` e importar el SQL.
3. Cliente OAuth de Google con la redirección `https://<host>/auth/callback`; `GOOGLE_CLIENT_ID` en `vars` de `wrangler.jsonc` (es público) y `wrangler secret put GOOGLE_CLIENT_SECRET`.
4. `npm run check && wrangler deploy`.

Si la subida de assets devuelve 401 (pasa detrás de un proxy que sustituye `Authorization`): `npm run build && node scripts/inline.mjs && npx wrangler deploy -c .inline/wrangler.json`.
