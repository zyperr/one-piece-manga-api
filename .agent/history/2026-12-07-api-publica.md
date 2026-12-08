# Plan de Implementación — Iteración: preparar la API para ser pública

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-07  
**Arquitecto:** Claude | **Implementador:** Antigravity o `/implementar`

> Iteraciones anteriores archivadas en `.agent/history/`.

---

## 1. Contexto de esta iteración
> Reglas permanentes en `.agent/rules/` y `CLAUDE.md`.

- **Objetivo:** versionar las rutas, permitir que sitios web consuman la API desde el navegador, agregar cabeceras de seguridad, un endpoint de salud y caché HTTP.
- **Paso previo del usuario (antes de `/implementar`):** `pnpm add cors helmet`. El implementador no instala dependencias.
- **Decisiones ya tomadas:**
  - Todas las rutas de datos pasan de `/api/...` a **`/api/v1/...`**. Las rutas viejas **no** se mantienen (la API todavía no tiene usuarios): responden 404 con el `notFound` actual.
  - `/` (bienvenida) y `/health` quedan **sin** versión.
  - CORS abierto (`*`) solo para `GET`, `HEAD` y `OPTIONS`. Los endpoints que escriben (`POST /api/v1/chapters`) **no** se habilitan para otros orígenes: se revisa en la iteración de autenticación.
  - Express ya genera `ETag` débil en cada respuesta y contesta `304` si el cliente manda `If-None-Match`: no hace falta otra librería, solo `Cache-Control`.
- **Próximas iteraciones (NO en esta):** filtros cruzados en personajes → tripulaciones → búsqueda global; OAuth y API keys; rate limit; OpenAPI; despliegue y actualización automática semanal (los domingos, cuando la API esté desplegada).
- **Fuera de alcance:** autenticación, rate limit, OpenAPI, logs estructurados, cambios en los datos o en los scrapers.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: Versionado `/api/v1`**
  - **Archivos a modificar:** `src/routes/index.js`, `test/api.test.js`, `ReadMe.md`
  - **Especificación:** montar todos los routers de datos bajo `/api/v1` (chapters, volumes, arcs, characters, devil-fruits). La bienvenida de `/` lista las URLs con `/api/v1` y agrega `version: "v1"`. Actualizar todas las rutas de los tests y del README.
  - **Criterio de aceptación:** `pnpm test` pasa; test de que `GET /api/chapters` (sin versión) responde 404 y `GET /api/v1/chapters` responde 200.

- [x] **T2: CORS y cabeceras de seguridad**
  - **Dependencia:** paso previo del usuario.
  - **Archivos a crear/modificar:** `src/middlewares/security.js`, `src/app.js`, `test/api.test.js`
  - **Especificación:**
    - `helmet()` con `crossOriginResourcePolicy: { policy: "cross-origin" }` (sin eso, el navegador bloquea las imágenes y respuestas en otros sitios) y `contentSecurityPolicy` por defecto. Se aplica antes que todo lo demás.
    - `cors({ origin: "*", methods: ["GET", "HEAD", "OPTIONS"] })` solo sobre `/api/v1` y `/health`. El `POST` de capítulos no debe devolver `Access-Control-Allow-Origin`.
    - Mantener `app.disable("x-powered-by")`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: `GET /api/v1/arcs` trae `Access-Control-Allow-Origin: *` y `X-Content-Type-Options: nosniff`; `OPTIONS /api/v1/arcs` con `Origin` responde 204 con los métodos permitidos; un `POST /api/v1/chapters` con `Origin` no trae `Access-Control-Allow-Origin`.

- [x] **T3: Endpoint `GET /health`**
  - **Archivos a crear/modificar:** `src/routes/health.routes.js`, `src/routes/index.js`, `src/app.js`, `src/server.js`, `src/repositories/postgres/health.js` (o donde encaje según las capas), `test/api.test.js`
  - **Especificación:**
    - `createApp` recibe `healthCheck` inyectado: función `async () => void` que lanza si la fuente de datos no responde.
    - Con Postgres: ejecuta `select 1` con la plantilla `sql` de Kysely (SQL fijo, sin datos externos; dejar el comentario). Con JSON: lee la clave `Chapters` del store.
    - Respuesta `200`: `{ "status": "ok", "database": "postgres" | "json", "uptime": <segundos enteros>, "version": "v1" }`. Si `healthCheck` falla o tarda más de 2 s: `503` con `{ "status": "error", "database": ... }` **sin** el mensaje del error (va solo al log del servidor).
    - `Cache-Control: no-store`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: 200 con `healthCheck` que resuelve; 503 con uno que lanza; 503 con uno que tarda más de 2 s (usar un tiempo de espera inyectable para que el test no tarde 2 s reales); ningún 503 incluye el texto del error.

- [x] **T4: Caché HTTP**
  - **Archivos a crear/modificar:** `src/middlewares/cache.js`, `src/app.js`, `src/config/env.js`, `.env.example`, `test/api.test.js`, `ReadMe.md`
  - **Especificación:**
    - `config.cacheMaxAge` desde `CACHE_MAX_AGE` (segundos, por defecto `300`), documentado en `.env.example`.
    - En `GET`/`HEAD` de `/api/v1` con respuesta 2xx: `Cache-Control: public, max-age=<cacheMaxAge>, stale-while-revalidate=86400`. Cualquier error (4xx/5xx), cualquier método que escribe y `/health`: `Cache-Control: no-store`. La cabecera se decide al responder, según el código final (no antes de saber si hubo error).
    - El `ETag` de Express queda activo (no desactivarlo).
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: `GET /api/v1/volumes` → `Cache-Control` público y `ETag`; repetir el pedido con `If-None-Match` igual al `ETag` → 304; un 404 → `no-store`; un `POST` → `no-store`.

- [x] **T5: Documentación**
  - **Dependencia:** T1–T4.
  - **Archivos a modificar:** `ReadMe.md`, `CLAUDE.md`
  - **Especificación:** todas las URLs con `/api/v1`; sección `/health`; sección corta "Caching and CORS" (qué cabeceras manda la API, `CACHE_MAX_AGE`, que solo los GET se pueden consumir desde otros sitios).
  - **Criterio de aceptación:** no queda ninguna URL `/api/<recurso>` sin versión en el README.

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Iteración planificada el 2026-12-07. Paso previo del usuario: `pnpm add cors helmet`. El implementador no instala dependencias, no levanta servicios y no hace commits.
- `[Sonnet]` (implementación, 2026-12-07): T1: `src/routes/index.js` (routers bajo `/api/v1`, `version: "v1"` en `/`), `test/api.test.js` (URLs por reemplazo scriptado + test 404 viejo/200 nuevo), `ReadMe.md`. T2: `src/middlewares/security.js` (helmet con CORP cross-origin; cors `*` GET/HEAD/OPTIONS), `src/app.js`, tests. T3: `src/controllers/health.controller.js`, `src/routes/health.routes.js`, `src/repositories/health.js` (JSON, lee `Chapters`), `src/repositories/postgres/health.js` (`select 1` con plantilla `sql`), `src/routes/index.js`, `src/app.js` (`healthCheck`, `healthDatabase`, `healthTimeoutMs` inyectables), `src/server.js`, tests. T4: `src/middlewares/cache.js` (decide `Cache-Control` en `res.writeHead` según el código final; 304 de un GET de `/api/v1` conserva el público), `src/config/env.js` (`cacheMaxAge`), `.env.example`, `src/app.js`, tests, `ReadMe.md`. T5: `ReadMe.md` (/health, "Caching and CORS"), `CLAUDE.md`. Tests: `node --test` 132 tests, 125 pass, 0 fail, 7 skipped (integración Postgres sin `TEST_DATABASE_URL`). Desviaciones: (1) `cors` con `methods` solo limita el preflight y igual pondría `Access-Control-Allow-Origin` en un POST, así que `readOnlyCors` solo aplica cors a GET/HEAD/OPTIONS; (2) `createApp` usa por defecto `healthCheck = async () => {}` para no romper los tests que no lo pasan (server.js siempre lo inyecta); (3) los tests de 304 mandan `Cache-Control: max-age=0` porque `fetch` agrega `no-cache` con `If-None-Match` y Express nunca contesta 304; (4) comentarios viejos con `/api/chapters` en `src/schemas/chapters.schema.js` y `src/controllers/arcs.controller.js` quedan sin tocar (fuera del alcance); (5) `/` (bienvenida) responde `no-store`.
- `[Claude]` (auditoría, 2026-12-07): **Aprobada.** `pnpm test` corrido por el auditor: 132 tests, 125 pasan, 7 en `skip`, 0 fallan. Revisado: `helmet` primero, caché decidida en `writeHead` según el código final (errores, escrituras, `/health` y `/` con `no-store`), CORS solo para lecturas (el desvío 1 de Sonnet es correcto: la opción `methods` de `cors` solo limita el preflight), `/health` con tiempo límite inyectable y sin exponer el error, `select 1` con SQL fijo. El auditor actualizó a `/api/v1` los comentarios que quedaban con rutas viejas (solo comentarios). Pendiente del usuario: borrar la carpeta vacía `x/` que creó el implementador por error.
