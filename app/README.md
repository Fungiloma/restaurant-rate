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

`npm run check` ejecuta tipos, pruebas y build. `npm run e2e` recorre la app en Chromium (requiere Playwright y un build previo): `tests/e2e.mjs` es el uso normal y `tests/e2e-fallos.mjs`, lo que pasa cuando algo falla. Con `PORT` se lanzan a la vez y con `CONFIG=.inline/wrangler.json` prueban el empaquetado.

## Decisiones

- **Permisos.** El grupo público, el ranking de los fundadores, lo ve cualquiera. Sus miembros son los fundadores: escriben en él y ven los demás grupos, sin poder cambiarlos. Un grupo ajeno responde igual que uno inexistente.
- **Visitas en JSON validado** (`visits.data`) con las columnas de búsqueda aparte: se guardan de forma atómica y el historial es una copia completa. A cambio, las estadísticas por plato se calculan en el cliente; con miles de visitas convendría separarlas en tablas.
- **Cada principal individual lleva `dinerId`.** En la v3 se asignaban por orden alfabético y cambiar la mesa descolocaba las notas.
- **Sin conexión.** Las visitas se guardan antes en el móvil y se suben por separado. El servidor es idempotente y rechaza los cambios sobre una versión antigua. Borrar sí exige conexión. Las pestañas comparten `localStorage`: cada cambio se aplica sobre lo último guardado, no sobre lo que tenga en memoria esa pestaña. Si algo falla se reintenta solo, con esperas de 5 segundos a 5 minutos.
- **Lo que no se pudo subir no se pierde.** Aunque el grupo desaparezca, la visita y el borrador se pueden abrir, descargar y descartar.
- **Una edición recuerda cómo era la visita.** Si no se ha cambiado nada no queda borrador y se abre la versión actual (tampoco queda de una visita nueva sin nada escrito); si se ha cambiado y la visita también, se avisa antes de seguir.
- **Repetir no duplica.** Al crear un grupo o un comensal, el móvil envía el identificador y lo repite si no le llega la respuesta. El del grupo se deriva de la cuenta, así que no puede coincidir con el de otra. Una visita que se vuelve a editar antes de que llegue la respuesta guarda también lo ya enviado: si al subirla choca, lo reenvía para saber si el choque es consigo misma. En una edición solo se da por propio si es la versión siguiente y la guardó la misma cuenta.
- **Importar solo añade.** Si una visita no vale, dice cuál y no importa nada. Acepta copias de la v3 y de la v4, no cambia lo que ya existe y repetirla no duplica.
- **Nada se borra de verdad.** Hay papelera y `visit_history` guarda cada versión con su autor.

## Migración desde Firebase

`node scripts/import-legacy.ts copia.json fundadores.import.sql --owner=… --founders=… --base-url=…` genera el SQL y se detiene si cambia alguna nota. La salida contiene datos personales e invitaciones: está en `.gitignore` y no se sube.

Con `--accept-changes` sigue aunque cambie alguna nota («No probó» en un principal individual contaba en la v3 y aquí no). Con `--fix` se corrigen datos de visitas concretas, antes de comparar las notas; un campo que no existe o un valor que no vale lo detienen.

### El día del cambio

`--replace` vuelve a copiarlo todo sobre el grupo que ya existe. Conserva cuentas, miembros, comensales vinculados y los demás grupos, pero **lo hecho en la app nueva dentro de este grupo se pierde**: borra las visitas creadas o editadas en ella, anula las invitaciones sin usar, vuelve a mostrar a los comensales ocultos y deshace los cambios de nombre. El script no consulta la base, así que antes de aplicar el SQL hay que mirar cuánto es:

```sql
SELECT
  (SELECT count(*) FROM visits v WHERE v.group_id = 'fundadores' AND NOT EXISTS (SELECT 1 FROM visit_history h WHERE h.visit_id = v.id AND h.action = 'import')) AS visitas_nuevas,
  (SELECT count(*) FROM visits v WHERE v.group_id = 'fundadores' AND v.version > 1 AND EXISTS (SELECT 1 FROM visit_history h WHERE h.visit_id = v.id AND h.action = 'import')) AS visitas_cambiadas,
  (SELECT count(*) FROM invites WHERE group_id = 'fundadores' AND used_at IS NULL AND expires_at > unixepoch() * 1000) AS invitaciones_sin_usar,
  (SELECT count(*) FROM people WHERE group_id = 'fundadores' AND deleted_at IS NOT NULL) AS comensales_ocultos;
```

Los cambios de nombre no se pueden contar, porque no queda el anterior: se comparan con la copia los de `SELECT id, name FROM people WHERE group_id = 'fundadores'`.

1. **Cerrar la v3.** Todos los que puntúan pulsan «Sincronizar» y dejan de usarla. Después, las reglas de Firebase pasan a solo lectura. Lo que se guarde en ella más tarde no llegaría aquí.
2. **Sacar la copia de Firebase**, ya cerrada, y generar el SQL con `--replace`. Vale la exportación de la base entera, no el fichero del botón «Exportar» de la v3. Hay que leer lo que dice el script: las notas y las ciudades que cambian, y las que no están en la lista.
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
- **Escrito de otra forma.** Lo que no está se puede escribir a mano con su país, y el servidor lo cambia por el nombre de la lista si no hay duda. Las formas que también podrían ser otro sitio van marcadas con «~» en los datos: sirven para buscar, no para renombrar. Un nombre a medias solo renombra si nadie más empieza así o si es de una ciudad diez veces mayor que las demás: «Jerez» sí, «Mollet» no.
- **Las islas también valen.** «Menorca» o «La Palma» son un sitio propio, distinto de sus municipios. «Ibiza» y «Formentera» llevan al municipio.
- **La lista no se mueve.** Lo del móvil sale al momento y lo del servidor se añade detrás.

`scripts/cities.ts` genera las dos cosas a partir de GeoNames, el INE, el IGN y Natural Earth; su cabecera dice de dónde sale cada fichero y con qué versión. Los nombres en castellano que faltan ahí vienen de es.wikipedia (`scripts/datos/wikipedia.json`) y lo corregido a mano está en `scripts/datos/correcciones.ts`. `ciudades.sql` no se sube al repositorio: se carga con `wrangler d1 execute DB --remote --file ciudades.sql`. Sin esa carga la app funciona, pero solo con la lista del móvil.

## Despliegue

1. `wrangler d1 create restaurant-rater --location weur` y copiar el `database_id` a `wrangler.jsonc`.
2. `wrangler d1 migrations apply DB --remote`, cargar `ciudades.sql` e importar el SQL.
3. Cliente OAuth de Google con la redirección `https://<host>/auth/callback`; `GOOGLE_CLIENT_ID` en `vars` de `wrangler.jsonc` (es público) y `wrangler secret put GOOGLE_CLIENT_SECRET`.
4. `npm run check && wrangler deploy`.

Si la subida de assets devuelve 401 (pasa detrás de un proxy que sustituye `Authorization`): `npm run build && node scripts/inline.mjs && npx wrangler deploy -c .inline/wrangler.json`.

## Pendiente

- **Ranking por plato.** Buscar la mejor hamburguesa o el mejor tiramisú: una pestaña «Platos» en el ranking, con las familias más repetidas y un buscador.
  - Se agrupa por familia, no por nombre exacto: «Cheeseburger» y «Hamburguesa pollo» son hamburguesas; «Croqueta de jamón» y «Croquetas de marisco», croquetas. Hace falta una lista de familias con sus sinónimos, sin tocar los nombres guardados.
  - Se ordena por la nota del plato, no la del restaurante. Si en una visita hay varios de la misma familia, o se repite sitio, se enseña el mejor y se puede desplegar el resto.
  - No cuenta «No probó» ni salen los nombres automáticos («Entrante 1»).
  - Se calcula en el móvil con lo ya descargado: funciona sin conexión, no cambia la base y vale también para los grupos privados.
