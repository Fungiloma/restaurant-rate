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

Para volver a copiarlo todo sobre un grupo que ya existe, se añade `--replace`: cambia sus visitas por las de la copia y conserva cuentas, miembros, comensales vinculados y los demás grupos. Antes, `wrangler d1 export DB --remote`. Con `--accept-changes` sigue aunque cambie alguna nota («No probó» en un principal individual contaba en la v3 y aquí no) y con `--fix` se corrigen datos de visitas concretas.

## Ciudades

La ciudad se elige de una lista, para que cada una se escriba siempre igual. `public/ciudades.json` lleva España y las ciudades grandes, y funciona sin conexión; la tabla `cities` de D1 tiene unas 228.000 de todo el mundo, agrupadas por prefijo para que cada búsqueda lea una sola fila. Dentro de un país no hay dos con el mismo nombre: la mayor se lo queda y las demás llevan la región entre paréntesis. Lo que no está se puede escribir a mano con su país, y el servidor lo cambia por el nombre de la lista si lo reconoce.

`scripts/cities.ts` genera las dos cosas a partir de GeoNames (CC BY 4.0), el INE y Natural Earth. `ciudades.sql` no se sube al repositorio: se carga con `wrangler d1 execute DB --remote --file ciudades.sql`. Sin esa carga la app funciona, pero solo con la lista del móvil.

## Despliegue

1. `wrangler d1 create restaurant-rater --location weur` y copiar el `database_id` a `wrangler.jsonc`.
2. `wrangler d1 migrations apply DB --remote`, cargar `ciudades.sql` e importar el SQL.
3. Cliente OAuth de Google con la redirección `https://<host>/auth/callback`; `GOOGLE_CLIENT_ID` en `vars` de `wrangler.jsonc` (es público) y `wrangler secret put GOOGLE_CLIENT_SECRET`.
4. `npm run check && wrangler deploy`.

Si la subida de assets devuelve 401 (pasa detrás de un proxy que sustituye `Authorization`): `npm run build && node scripts/inline.mjs && npx wrangler deploy -c .inline/wrangler.json`.
