# Restaurant Rater v4

PWA para puntuar restaurantes en grupo. Sustituirá a la v3 (`/index.html`, Firebase), que sigue en producción hasta el cambio.

| Carpeta | Contenido |
|---|---|
| `shared/` | Cálculo de notas y contrato de datos, comunes a servidor y navegador |
| `worker/` | API en Cloudflare Workers (Hono) y sesión con Google |
| `migrations/` | Esquema de D1 |
| `src/` | Interfaz en React |
| `scripts/` | Importación desde Firebase, iconos y service worker |
| `tests/` | Cálculo, API sobre D1 local y recorrido en navegador |

## Desarrollo

`npm ci`, `npm run dev` y http://localhost:8787. En local hay un acceso sin Google; exige `DEV_LOGIN` y un host local.

`npm run check` ejecuta tipos, pruebas y build. `npm run e2e` recorre la app en Chromium (requiere Playwright y un build previo): `tests/e2e.mjs` es el uso normal; `tests/e2e-fallos.mjs`, lo que pasa cuando algo falla; `tests/e2e-tactil.mjs`, los deslizadores y el «atrás» con toques reales, y `tests/e2e-versiones.mjs`, varias versiones publicadas seguidas con mala red. Con `PORT` se lanzan a la vez y con `CONFIG=.inline/wrangler.json` prueban el empaquetado.

## Decisiones

- **Permisos.** El grupo público, el ranking de los fundadores, lo ve cualquiera. Sus miembros son los fundadores: escriben en él y ven los demás grupos, sin poder cambiarlos. Un grupo ajeno responde igual que uno inexistente.
- **Visitas en JSON validado** (`visits.data`) con las columnas de búsqueda aparte: se guardan de forma atómica y el historial es una copia completa. A cambio, las estadísticas por plato se calculan en el cliente; con miles de visitas convendría separarlas en tablas.
- **Cada principal individual lleva `dinerId`.** En la v3 se asignaban por orden alfabético y cambiar la mesa descolocaba las notas.
- **Sin conexión.** Las visitas se guardan antes en el móvil y se suben por separado. El servidor es idempotente y rechaza los cambios sobre una versión antigua. Borrar sí exige conexión. Las pestañas comparten `localStorage`: cada visita pendiente y el borrador tienen su propia clave, así que lo que guarda una no lo borra otra que lea con retraso. Si algo falla se reintenta solo, con esperas de 5 segundos a 5 minutos. Con el móvil lleno, lo que sustituye a otra cosa se escribe antes de quitarla y, si hace falta sitio, se borran los datos descargados.
- **Una versión, entera o nada.** La app se abre siempre de la copia guardada, con el HTML y el JS de la misma versión, y la nueva se descarga aparte. Cuando está completa se abre la siguiente vez, o al dejar la app en segundo plano si no hay nada a medias; a quien está puntuando no se le recarga nunca. Se conserva también la versión anterior, por si hay una pantalla suya a medio cargar.
- **Los deslizadores leen el gesto ellos mismos.** El control del navegador no recibe el dedo, solo el teclado y el lector de pantalla. La nota se guarda al soltar, y solo si el gesto empezó en horizontal o fue un toque sin moverse. Si el navegador lo usa para desplazar la página, no cambia nada.
- **«Atrás» en el móvil.** Cierra la hoja abierta o vuelve al paso anterior del formulario; desde el primero sale y el borrador se queda. No añade entradas al historial: vuelve a la que había. Si se entró en el formulario con un enlace directo, sin otra pantalla antes, el navegador sale de la app sin preguntar.
- **iPhone con iOS 15.4 o posterior.** Antes faltan `crypto.randomUUID`, `<dialog>` y `Array.at`. `scripts/safari.mjs` para el build si se cuela algo más nuevo que impida arrancar.
- **Lo pendiente es de quien lo guardó.** Si en ese móvil entra otra cuenta, no se sube con ella sin preguntar, y cerrar sesión no lo borra. El borrador, igual: antes de seguirlo dice de quién es y pregunta. De lo guardado por versiones antiguas con la sesión caducada no se sabe el dueño: también se pregunta.
- **Lo que no se pudo subir no se pierde.** Aunque el grupo desaparezca, la visita y el borrador se pueden abrir, descargar y descartar.
- **Una edición recuerda cómo era la visita.** Si no se ha cambiado nada no queda borrador y se abre la versión actual (tampoco queda de una visita nueva sin nada escrito); si se ha cambiado y la visita también, se avisa antes de seguir.
- **Repetir no duplica.** Al crear un grupo o un comensal, el móvil envía el identificador y lo repite si no le llega la respuesta. El del grupo se deriva de la cuenta, así que no puede coincidir con el de otra. Una visita que se vuelve a editar antes de que llegue la respuesta guarda también lo ya enviado: si al subirla choca, lo reenvía para saber si el choque es consigo misma. En una edición solo se da por propio si es la versión siguiente y la guardó la misma cuenta. Si lo último que se envió ya entró y otra persona lo ha cambiado después, no hay conflicto: se da por subido y se carga la versión actual. Pasar por la papelera y volver sin cambios tampoco es un conflicto.
- **Importar solo añade.** Si una visita no vale, dice cuál y no importa nada. Acepta copias de la v3 y de la v4, no cambia lo que ya existe y repetirla no duplica.
- **Ranking por plato.** Se calcula en el móvil con lo ya descargado (`src/dishes.ts`), sin tocar la base. Los platos se agrupan por familias según cómo empieza el nombre, sin contar cantidades ni presentaciones: «Media ración de croquetas» son croquetas y «Pimientos rellenos de arroz», nada. Hay núcleos seguros («hamburguesa», «paella»), que admiten lo que siga salvo unas pocas excepciones, y delicados («costillas», «jamón», «raviolis», «tarta»), en los que cada palabra que sigue tiene que ser conocida: «Costillas de maíz» no son costillas, y unos «Tacos de atún» solo son tacos si el nombre o la cocina dicen que son mexicanos. En la duda, ninguna familia. Lo comprueban las listas de `tests/tandas.ts` y el cruce de cada núcleo con los alimentos de `tests/alimentos.ts`. Al buscar, una palabra abre la familia si la nombra («pasta»); si es más concreta («paella»), se busca lo escrito. Primero sale el ranking de lo buscado y debajo, aparte y sin puesto, lo que solo lo lleva en el nombre; basta el principio de cada palabra, salvo que lo escrito ya sea una palabra entera de algún plato («pan» no trae «Panceta»). En una hamburguesería o una pizzería, un principal que no encaja en ninguna otra cuenta como hamburguesa o pizza, y también el que se llama como un ingrediente o una salsa («Carbonara», «Gambas y ajo»). Cada restaurante tiene un puesto, con su mejor plato. No entra lo que nadie probó ni los nombres automáticos: «Principal de …» nunca, lleve el nombre que lleve.
- **Todo por restaurante.** Restaurantes, GeoRanking y «Mejor» usan la media de las visitas de cada sitio, y cada sitio cuenta una vez. Los filtros eligen sitios, no visitas: no cambian su nota.
- **Redondeo.** Las notas se guardan enteras y solo se redondean al enseñarlas. Un empate va hacia arriba: 6,925 se ve como 6,93, aunque la v3 enseñaba 6,92.
- **Nada se borra de verdad.** Hay papelera y `visit_history` guarda cada versión con su autor.

## Migración desde Firebase

`node scripts/import-legacy.ts copia.json fundadores.import.sql --owner=… --founders=… --base-url=…` genera el SQL y se detiene si cambia alguna nota. La salida contiene datos personales e invitaciones: está en `.gitignore` y no se sube.

Con `--accept-changes` sigue aunque cambie alguna nota. Hay dos causas, y las dos contaban en la v3 y aquí no: «No probó» en un principal individual, y los ajustes de servicio y precio de alguien que ya no está en la mesa. Con `--fix` se corrigen datos de visitas concretas, antes de recorrerlas, validarlas y comparar las notas: vale también para una lista estropeada. Un campo que no existe o un valor que no vale lo detienen. Si una visita no vale, dice cuál y qué campo, y avisa si lleva un comensal que no está en la copia.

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
2. **Sacar la copia de Firebase**, ya cerrada, y generar el SQL con `--replace`. Vale la exportación de la base entera, no el fichero del botón «Exportar» de la v3. Hay que leer lo que dice el script: las notas y las ciudades que cambian, y las que no están en la lista.
   El script solo mira `public/ciudades.json`, así que esas ciudades pueden estar en la tabla `cities`. Cada una se busca en la app nueva, como al puntuar, o en `/api/cities?q=…`:
   - si sale con otro nombre, se pone ese en `--fix`, en todas las visitas a esa ciudad, y se repite el script;
   - si sale igual, o no sale y está bien escrita, no hay que hacer nada;
   - si está mal escrita, se corrige también con `--fix`.

   Lo que se quede sin corregir no rompe nada: el servidor respeta la ciudad que ya tiene cada restaurante.
3. **Poder volver atrás.** `wrangler d1 time-travel info DB` da el marcador de ese momento: se apunta. Además, `wrangler d1 export DB --remote --output=antes.import.sql` (lleva datos personales).
4. **La consulta de arriba.** Lo que no se pueda perder se pasa antes a la v3, y se vuelve al paso 1. Descargar el grupo desde la app e importarlo después solo sirve para visitas nuevas y quitando del fichero las demás: importar no cambia las que ya existen, así que las ediciones no volverían y sí las borradas en la v3.
5. **Copiar.** `wrangler d1 execute DB --remote --file fundadores.import.sql`. Si un comensal o una visita tiene el identificador de otro grupo, o quedarían dos comensales activos con el mismo nombre, se para con «PARADO: …» antes de tocar nada.
6. **Comprobar** el número de visitas, las notas y el ranking frente a la v3. Si algo no cuadra, volver atrás.
7. **Abrir.** Se envían las invitaciones nuevas y la dirección antigua lleva a la nueva. La v3 y su base se conservan, en solo lectura.

Para volver atrás: `wrangler d1 time-travel restore DB --bookmark=<marcador>`. Devuelve la base entera a ese momento, también lo que se haya hecho después en los demás grupos, y se puede deshacer. `antes.import.sql` es la segunda red: solo se puede cargar en una base vacía, cambiando luego el `database_id`.

## Ciudades

La ciudad se elige de una lista, para que cada una se escriba siempre igual. `public/ciudades.json` lleva España, las capitales y las ciudades grandes, y funciona sin conexión; la tabla `cities` de D1 tiene unas 227.500 de todo el mundo, agrupadas por prefijo para que cada búsqueda lea una sola fila.

- **Un nombre, un sitio.** Dentro de un país no hay dos con el mismo nombre: la mayor se lo queda y las demás llevan la región entre paréntesis. Tampoco se lo queda una pequeña si así se conoce a otra mucho mayor: «Figueras» es Figueres y la otra, «Figueras (Asturias)».
- **Cada punto, en su municipio.** Los sitios de GeoNames se sitúan en el mapa municipal del IGN. Solo se unen a un municipio si se llaman como él y están al lado; si no, son otra localidad, con la provincia que les toca.
- **Escrito de otra forma.** Lo que no está se puede escribir a mano con su país, y el servidor lo cambia por el nombre de la lista si no hay duda. Una copia importada pasa por lo mismo. Lo que ya está guardado manda: editar una visita sin tocar la ciudad no la renombra, y una visita nueva toma la ciudad de las demás de ese restaurante, para que no quede partido en dos. Las formas que también podrían ser otro sitio van marcadas con «~» en los datos: sirven para buscar, no para renombrar. Un nombre a medias solo renombra si nadie más empieza así o si es de una ciudad diez veces mayor que las demás: «Jerez» sí, «Mollet» no.
- **Las islas también valen.** «Menorca» o «La Palma» son un sitio propio, distinto de sus municipios. «Ibiza» y «Formentera» llevan al municipio.
- **La lista no se mueve.** Lo del móvil sale al momento y lo del servidor se añade detrás.

`scripts/cities.ts` genera las dos cosas a partir de GeoNames, el INE, el IGN y Natural Earth; su cabecera dice de dónde sale cada fichero y con qué versión. Los nombres en castellano que faltan ahí vienen de es.wikipedia (`scripts/datos/wikipedia.json`) y lo corregido a mano está en `scripts/datos/correcciones.ts`. `ciudades.sql` no se sube al repositorio: se carga con `wrangler d1 execute DB --remote --file ciudades.sql`. Sin esa carga la app funciona, pero solo con la lista del móvil.

## Despliegue

1. `wrangler d1 create restaurant-rater --location weur` y copiar el `database_id` a `wrangler.jsonc`.
2. `wrangler d1 migrations apply DB --remote`, cargar `ciudades.sql` e importar el SQL.
3. Cliente OAuth de Google con la redirección `https://<host>/auth/callback`; `GOOGLE_CLIENT_ID` en `vars` de `wrangler.jsonc` (es público) y `wrangler secret put GOOGLE_CLIENT_SECRET`.
4. `npm run check && wrangler deploy`.

Si la subida de assets devuelve 401 (pasa detrás de un proxy que sustituye `Authorization`): `npm run build && node scripts/inline.mjs && npx wrangler deploy -c .inline/wrangler.json`.
