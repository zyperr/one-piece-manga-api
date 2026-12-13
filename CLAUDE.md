# One Piece manga API

API REST (Express, JavaScript ESM) con capítulos, volúmenes y arcos del manga de One Piece. Los datos salen de la wiki oficial por su API y se guardan en `data/data.json`.

## API
- Rutas de datos bajo `/api/v1` (las rutas sin versión responden 404); `/` y `/health` sin versión.
- CORS abierto solo para `GET`/`HEAD`/`OPTIONS` (los endpoints que escriben no se habilitan); helmet en todo; `Cache-Control` según el código final de la respuesta (`src/middlewares/cache.js`), `CACHE_MAX_AGE` (por defecto 300 s).
- Documentación OpenAPI 3.1: `GET /openapi.json` y `GET /docs` (Swagger UI propio, "Try it out" solo para GET, sin CDN ni scripts en línea). Se arma una vez al arrancar en `src/docs/` (`openapi.js`, `schemas.js`, `joiToOpenApi.js`): parámetros y cuerpos salen de los esquemas Joi; las respuestas se escriben a mano. `test/openapi.test.js` falla si una ruta de Express no está documentada (o al revés) o si una respuesta real no cumple su esquema. **Todo endpoint nuevo se documenta en OpenAPI** (`src/docs/openapi.js` y, si devuelve una entidad nueva, `src/docs/schemas.js`).
- `GET /health` usa un `healthCheck` inyectado en `createApp` (`select 1` con Postgres, lectura de `Chapters` con JSON) y responde 503 sin el mensaje del error.
- `GET /api/v1/search?q=&types=&limit=`: búsqueda global en memoria (sin SQL) sobre los `findAll` de los repositorios; lógica pura en `src/utils/search.js`, servicio en `src/services/search.service.js`. Difusa (`fuzzy: true`) solo si la búsqueda normal no halla nada en ningún tipo.

- Rate limit (`src/rateLimit/`, `src/middlewares/rateLimit.js`): dos capas. Escudo por IP en memoria (ventana fija, `RATE_LIMIT_IP`) en todas las rutas después de CORS y antes de validar la key; después, por identidad (`key:<keyId>` o `ip:<ip>`) y `/auth` (`auth:ip:<ip>`, solo el flujo de login; las acciones de `/account` van por usuario `account:<userId>`) con Redis (ventana deslizante en Lua) y respaldo en memoria si falla, con cortacircuitos de 10 s (`REDIS_URL` opcional). Almacenes, límites y `trustProxy` se inyectan en `createApp` (los tests usan `test/helpers/rateLimits.js` o límites chicos con reloj falso). `TRUST_PROXY` solo con el número exacto de proxies, nunca `true`. `/health` guarda su resultado 5 s y muestra `rateLimit` (`redis` solo si el cliente está listo y el cortacircuitos cerrado; `isPrimaryReady` en `createFallbackStore`). Nombres en Redis: nunca la key ni su hash.
- Login con GitHub (`/auth/*`, `DELETE /account`): OAuth + PKCE sin scopes, sesiones por cookie `op_session` (en la base solo el hash), solo con PostgreSQL (503 si falta). Dependencias inyectadas en `createApp` (`authConfig`, `usersRepository`, `sessionsRepository`, `githubClient`); GitHub se simula con `fetchImpl` en los tests. Reglas obligatorias: `.agent/rules/05-autenticacion.md`.
- API keys (`/account/keys`, página estática `public/account/`): `op_live_` + 32 bytes, en la base solo `HMAC-SHA256(API_KEY_PEPPER, key)`; `apiKeyAuth` (`src/middlewares/apiKeyAuth.js`) lee `x-api-key` en `/api/v1` y deja `req.auth`; `requireAdmin` protege `POST /api/v1/chapters`. No existe la `API_KEY` global (`src/middlewares/auth.js` quedó sin uso). `server.js` exige `API_KEY_PEPPER` (>= 32) con base y sincroniza roles con `ADMIN_GITHUB_IDS` al arrancar. La página no usa `innerHTML` ni web storage (hay un test).

## Comandos
- `pnpm dev` / `pnpm start`: servidor.
- `pnpm test`: todos los tests (`node --test`). Es la única verificación del proyecto: no hay linter, typecheck ni build.
- `pnpm scrap`, `pnpm scrap:chapters`, `pnpm scrap:arcs`, `pnpm scrap:characters`, `pnpm scrap:fruits`, `pnpm scrap:organizations`, `pnpm covers:missing`, `pnpm migrate:images`: scripts de datos (el usuario los corre; todos tienen `--dry-run`). `scrap:fruits` y `scrap:organizations` exigen haber corrido antes `scrap:characters`. Orden de las organizaciones: `scrap:characters` -> `scrap:organizations` -> `db:migrate` -> `db:seed`.
- `pnpm images:fruits` (`--dry-run` informa cantidad y MB sin subir nada; `--replace` vuelve a subir; `--wiki-urls` guarda las URL de la wiki sin subir): imágenes de las frutas a Cloudinary. Orden: `scrap:fruits` -> `images:fruits` -> `db:migrate` -> `db:seed`.
- `pnpm images:organizations` (mismos flags): imágenes de los grupos (`Image`, `OtherImages`) a Cloudinary; la lógica común está en `src/scripts/images/collectionImagesCore.js`. Orden: `scrap:organizations` -> `images:organizations` -> `db:migrate` -> `db:seed`.
- Base de datos (opcional, el usuario la levanta): `docker compose up -d`, `pnpm db:migrate` (`--down` revierte la última), `pnpm db:seed` (carga `data/data.json`). Sin `DATABASE_URL` el servidor usa `data/data.json`. Migración y semilla usan `DATABASE_MIGRATION_URL`. Integración: `TEST_DATABASE_URL=... pnpm test` (sin ella se saltea). Redis local en el mismo `docker compose`; integración: `TEST_REDIS_URL=... pnpm test`. Reglas obligatorias: `.agent/rules/04-base-de-datos.md`.

## Reglas
Las reglas completas están en `.agent/rules/` (proyecto y capas, estilo y tests, seguridad y datos, base de datos en `04-base-de-datos.md`, autenticación en `05-autenticacion.md`). Resumen:
- Capas `routes -> controllers -> services -> repositories`, dependencias inyectadas desde `src/server.js` y `src/app.js`.
- Validación con Joi y middleware `validate`; errores con `httpError`.
- Guard clauses, sin `if-else` anidados.
- Cada funcionalidad nueva: tests (con casos de error), sección en `ReadMe.md` y documentación en OpenAPI.
- Nunca tocar `.env` ni exponer credenciales; no editar `data/data.json` a mano.
- Scrapers solo con la API oficial de la wiki; nunca saltear Cloudflare.
- Los commits los hace el usuario.

## Flujo de trabajo en dos roles
1. Claude (arquitecto) escribe tareas en `TASKS.md` con archivos, especificación, fuera de alcance y criterio de aceptación.
2. Antigravity (implementador) las ejecuta (skill `.agent/skills/implementar`) y las marca `[x]`.
3. Claude audita el diff con el checklist de la skill `.agent/skills/auditar` y propone el mensaje de commit.
4. El usuario hace el commit antes de empezar la ronda siguiente, para que `git diff` muestre solo una ronda.

## Comandos de Claude Code
- `/implementar [tareas]`: ejecuta las tareas pendientes de `TASKS.md` en un subagente aparte con Sonnet (`.claude/skills/implementar`).
- `/auditar`: audita la ronda con el checklist de `.agent/skills/auditar` (`.claude/skills/auditar`).

## Ramas
`main` es producción. Todo trabajo nuevo va en una rama `feat/`, `fix/`, `docs/` o `chore/` y entra a `main` por Pull Request después de la auditoría (ver `.agent/rules/06-ramas.md`).

## Despliegue
Render (Free, `render.yaml`) + Neon + Upstash; guía paso a paso en `docs/DEPLOY.md`. Cada push a `main` corre `.github/workflows/deploy.yml`: tests (`ci.yml`) → `db:migrate` con la URL del dueño (secreto del environment `production`) → deploy hook de Render con `ref=<sha>`. Render tiene el auto-deploy apagado y solo conoce el rol `onepiece_app`. Las migraciones corren antes que el código nuevo: tienen que ser compatibles con la versión anterior.
