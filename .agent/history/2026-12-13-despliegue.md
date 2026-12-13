# Plan de Implementación — Iteración: despliegue (Render + Neon + Upstash + CI)

**Estado general:** `IMPLEMENTADO - PENDIENTE DE AUDITORÍA` | **Última actualización:** 2026-12-12
**Arquitecto:** Claude | **Implementador:** `/implementar` (subagente Sonnet) | **Rama:** `chore/deploy`

> Iteraciones anteriores archivadas en `.agent/history/`. Regla nueva: `.agent/rules/06-ramas.md` (nunca trabajar sobre `main`).

---

## 1. Contexto y decisiones (usuario + arquitecto)

- **Objetivo:** dejar la API publicada y que `main` = producción, con una red de seguridad (CI) que impida que un cambio roto llegue a producción.
- **Topología (gratuita):** API en **Render** (instancia Free, subdominio `*.onrender.com`), PostgreSQL en **Neon**, Redis en **Upstash** (`rediss://`, TLS). Repo **público** (minutos de GitHub Actions ilimitados).
- **Migraciones desde GitHub Actions, no desde Render.** En Render Free no existe el pre-deploy command; meter la migración en el build obligaría a guardar la URL del **dueño** de la base (con permisos DDL) en el entorno del servicio web, donde la app corriendo también la tendría. En su lugar:
  1. Render tiene el **auto-deploy apagado**.
  2. En cada push a `main`, el workflow `deploy` corre los tests → `pnpm db:migrate` con la URL del dueño (secreto del environment `production` de GitHub) → llama al **deploy hook** de Render (otro secreto).
  3. Si fallan los tests o la migración, no se despliega. El servicio web solo tiene `DATABASE_URL` del rol `onepiece_app` (sin DDL).
- **`TRUST_PROXY` se mide, no se supone.** Render no limpia el `X-Forwarded-For` del cliente (solo agrega), y no documenta cuántos proxies hay. Endpoint temporal de diagnóstico, apagado por defecto y solo para admin; el usuario mide y fija el número; después se apaga con la variable (el código queda, inofensivo).
- **Fuera de alcance (decisión del usuario):** el scrap programado semanal queda para otra iteración. También la búsqueda tolerante a transposiciones ("ussop" → "usopp").
- **Lo hace el usuario, no el implementador:** crear cuentas (Neon, Upstash, Render), crear el rol `onepiece_app` en Neon, cargar variables y secretos, agregar la callback de producción a la OAuth App, proteger `main`, el seed inicial y medir `TRUST_PROXY`. El implementador lo deja escrito en la guía (T8).
- **Versiones:** Node 22 (local `v22.23.5`), pnpm `12.23.0` (según `node_modules/.modules.yaml`). En la VM no hay `pnpm`: los tests se corren con `node --test`.

---

## 2. Tareas

- [x] **T1: Endpoint temporal de diagnóstico de IP**
  - **Archivos:** `src/config/env.js`, `src/app.js` (o un router nuevo `src/routes/debug.routes.js` + controller), `test/`, `.env.example`.
  - **Especificación:** `GET /debug/ip` existe **solo** si `DEBUG_IP=1` (cualquier otro valor o ausente → la ruta no se monta y responde el 404 normal). Requiere API key de **admin** (mismo mecanismo `x-api-key` que `POST /api/v1/chapters`); sin key → 401, key no admin → 403. Responde `{ ip: req.ip, ips: req.ips, remoteAddress: req.socket.remoteAddress, xForwardedFor: <cabecera cruda o null>, trustProxy: <valor configurado> }` con `Cache-Control: no-store`. No loguea nada de esto. Pasa por el rate limit como cualquier ruta.
  - **OpenAPI:** NO se documenta (es temporal); agregarla a una lista explícita de exclusiones en el test de cobertura de rutas, con comentario que diga por qué.
  - **Aceptación:** tests: sin `DEBUG_IP` → 404; con `DEBUG_IP=1` sin key → 401; key de usuario normal → 403; admin → 200 con los cinco campos; con `trustProxy: 2` y `X-Forwarded-For: "1.1.1.1, 2.2.2.2"` el `ip` es el que corresponde según Express.

- [x] **T2: Arranque seguro en producción y apagado ordenado**
  - **Archivos:** `src/config/env.js`, `src/server.js`, tests.
  - **Especificación:**
    - Función pura `checkProductionConfig(config, env)` → lista de errores y advertencias. Con `NODE_ENV=production`: **error** (no arranca) si el login está habilitado y `APP_ORIGIN` no empieza con `https://`; **error** si falta `DATABASE_URL`; **advertencia** si falta `REDIS_URL` o `TRUST_PROXY`; **advertencia** si `DATABASE_MIGRATION_URL` está definida (en producción el servicio web no debería tenerla). Nunca imprime valores, solo nombres de variables.
    - `app.listen` escucha en todas las interfaces (verificar que no quede atado a `127.0.0.1`; Render necesita `0.0.0.0`) y el log no debe decir `localhost` si `APP_ORIGIN` está definido (mostrar el puerto).
    - Ante `SIGTERM`/`SIGINT` (Render manda `SIGTERM` en cada deploy): dejar de aceptar conexiones, esperar las en curso con un tope (10 s), cerrar el pool de Postgres y el cliente de Redis, salir con código 0. Guard clauses, sin anidar.
  - **Aceptación:** tests de `checkProductionConfig` para cada caso; en desarrollo (`NODE_ENV` ausente) no cambia nada del comportamiento actual.

- [x] **T3: Conexiones con TLS (Neon y Upstash)**
  - **Archivos:** `src/db/connection.js`, `src/server.js` (cliente Redis), tests si aplica.
  - **Especificación:** verificar (leyendo el código de `pg` / `pg-connection-string` y de `redis` v6 en `node_modules`, no suponer) que:
    - `?sslmode=require` en la URL activa TLS **con verificación del certificado** (Neon tiene certificados válidos). Si la versión instalada trata `require` como verificación completa y avisa por consola, documentar en la guía el valor recomendado para que no haya advertencia (p. ej. `sslmode=verify-full`). Nunca `rejectUnauthorized: false`.
    - `rediss://` en `REDIS_URL` activa TLS en el cliente Redis sin configuración extra. Si hace falta algo (p. ej. `socket.tls`), agregarlo derivado de la URL.
    - El timeout de conexión de Postgres sea razonable para una base que "se duerme" (Neon Free suspende el cómputo): agregar `connectionTimeoutMillis` (p. ej. 10000) e `idleTimeoutMillis` al pool.
  - **Aceptación:** explicación breve en el log de la tarea de qué se verificó y en qué archivo de `node_modules`; tests existentes en verde.

- [x] **T4: Limpieza periódica de sesiones vencidas**
  - **Archivos:** `src/repositories/postgres/sessions.repository.js`, el repositorio en memoria de los tests (`test/helpers/memoryAuthRepositories.js`), `src/server.js`, tests.
  - **Especificación:** método `deleteExpired(now)` → cantidad borrada. En `server.js`, solo con Postgres: correr una vez al arrancar y luego cada 6 h con un `setInterval(...).unref()`; errores se loguean sin datos sensibles y no tumban el proceso; el intervalo se limpia en el apagado de T2.
  - **Aceptación:** test de integración Postgres (borra solo las vencidas) y test con el repositorio en memoria.

- [x] **T5: Pendientes chicos**
  - **Archivos:** `src/app.js`, `src/docs/openapi.js`, `public/`, tests.
  - **Especificación:**
    - **Caché de Swagger UI:** `/docs/assets/*` con `Cache-Control: public, max-age=86400` (los nombres no llevan hash; un día es el compromiso). Las páginas `/docs` y `/account` siguen como están.
    - **503 de `GET /account`:** documentarlo en OpenAPI (respuesta de error estándar) para que coincida con el comportamiento real.
    - **Favicon:** `public/favicon.svg` simple y propio (por ejemplo las letras "OP" o un sombrero de paja genérico; nada copiado de material oficial), servido en `GET /favicon.svg` con caché de un día, `<link rel="icon">` en `public/docs/index.html` y `public/account/index.html`, y `GET /favicon.ico` → `204` con la misma caché (los navegadores lo piden igual). Debe respetar la CSP actual. No se documentan en OpenAPI (agregarlos a la lista de exclusiones con comentario).
  - **Aceptación:** tests de cabeceras de caché, del 204 y del contrato OpenAPI en verde.

- [x] **T6: CI en cada Pull Request**
  - **Archivos:** `.github/workflows/ci.yml`, `package.json` (`"packageManager": "pnpm@12.23.0"`), `.node-version` (`22`).
  - **Especificación:**
    - `on: pull_request` y `workflow_call` (para reutilizarlo desde T7). `permissions: contents: read`. `concurrency` por rama con `cancel-in-progress: true`.
    - Servicios `postgres:17` y `redis:7-alpine` con health checks. Paso que crea el rol `onepiece_app` (reutilizar `docker/postgres/init.sql` con `psql`, o equivalente) **antes** de los tests, porque las migraciones le dan permisos.
    - `pnpm/action-setup` (versión tomada de `packageManager`) + `actions/setup-node` (`node-version-file: .node-version`, caché pnpm) + `pnpm install --frozen-lockfile` con `PUPPETEER_SKIP_DOWNLOAD=true` (verificar que ningún test necesite Chrome real).
    - `pnpm test` con `TEST_DATABASE_URL` y `TEST_REDIS_URL` apuntando a los servicios. **El job falla si hay tests saltados** (los de integración tienen que correr de verdad en CI): verificar el resumen de `node --test` o hacer que los tests de integración fallen cuando `CI=true` y falta la URL; elegir la opción más simple y explicar cuál.
    - Acciones fijadas por **SHA de commit** con el tag en comentario. Si no podés resolver los SHA desde la VM, usar el tag mayor y anotarlo en "Cosas que el plan no contempla".
  - **Aceptación:** YAML válido (revisarlo con un parser si hay alguno disponible); explicación de cómo se comprobó lo de los tests saltados.

- [x] **T7: Deploy desde `main`**
  - **Archivos:** `.github/workflows/deploy.yml`, `render.yaml`.
  - **Especificación:**
    - `deploy.yml`: `on: push` a `main` y `workflow_dispatch`. Job `test` = `uses: ./.github/workflows/ci.yml`. Job `deploy` (`needs: test`, `environment: production`, `concurrency: production` sin cancelar en curso, `permissions: contents: read`): install → `pnpm db:migrate` con `DATABASE_MIGRATION_URL: ${{ secrets.DATABASE_MIGRATION_URL }}` → `curl -fsS -X POST` al deploy hook leído de `secrets.RENDER_DEPLOY_HOOK_URL` vía variable de entorno, **sin imprimirlo** (sin `set -x`, sin echo). Si el secreto falta, el paso falla con un mensaje claro.
    - `render.yaml` (Blueprint): un web service Node, plan free, región a elección del usuario (dejar la más cercana disponible a Sudamérica que Render ofrezca en Free, verificarlo en la doc de Render), build `corepack enable && pnpm install --frozen-lockfile --prod`, start `node src/server.js`, `healthCheckPath: /health`, **auto-deploy apagado** (verificar en la doc actual de Render el nombre exacto del campo: `autoDeploy` vs `autoDeployTrigger`), `NODE_ENV=production`, `PUPPETEER_SKIP_DOWNLOAD=true`, y el resto de variables con `sync: false` (secretas, se cargan en el panel): `DATABASE_URL`, `REDIS_URL`, `TRUST_PROXY`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `APP_ORIGIN`, `ADMIN_GITHUB_IDS`, `API_KEY_PEPPER`, `CLOUDINARY_URL`. **No** incluir `DATABASE_MIGRATION_URL`. Verificar que con `--prod` no falte ninguna dependencia de runtime (todo lo que importa `src/server.js` debe estar en `dependencies`).
  - **Aceptación:** YAML válidos; la guía (T8) explica cómo obtener el deploy hook.

- [x] **T8: Guía de despliegue y `.env.example`**
  - **Archivos:** `docs/DEPLOY.md` (en inglés, como el resto del repo), sección corta en `ReadMe.md` que la enlace, `.env.example` (`NODE_ENV`, `DEBUG_IP`, `PUPPETEER_SKIP_DOWNLOAD`, nota de `sslmode` según T3).
  - **Especificación — pasos en orden, cada uno verificable:**
    1. **Neon:** crear proyecto; usar el rol dueño por defecto para migraciones; crear `onepiece_app` **por SQL** (no desde el panel: los roles del panel heredan privilegios de administración de Neon) con contraseña fuerte, `GRANT CONNECT` sobre la base y `GRANT USAGE ON SCHEMA public` (adaptar `init.sql` al nombre de base de Neon). El rol debe existir **antes** de la primera migración. Las dos URLs con el `sslmode` de T3; para la app, la URL *pooled* de Neon si corresponde.
    2. **Primera migración y seed** desde la máquina del usuario (shell **fish**: `env DATABASE_MIGRATION_URL='…' pnpm db:migrate` y luego `db:seed`), y comprobación de que `onepiece_app` no puede crear tablas.
    3. **Upstash:** crear base Redis, copiar la URL `rediss://`.
    4. **Render:** crear el servicio desde el Blueprint, cargar las variables `sync: false`, dejar `TRUST_PROXY` vacío al principio, copiar el deploy hook.
    5. **GitHub:** environment `production` restringido a la rama `main` con los secretos `DATABASE_MIGRATION_URL` y `RENDER_DEPLOY_HOOK_URL`; protección de `main` exigiendo el check de CI y PR.
    6. **OAuth App:** agregar `https://<servicio>.onrender.com/auth/github/callback` como segunda redirect URI; `APP_ORIGIN` y `GITHUB_CALLBACK_URL` de producción.
    7. **Medir `TRUST_PROXY`:** `DEBUG_IP=1`, consultar `/debug/ip` con la key de admin, comparar con la IP real (p. ej. la que muestra un servicio de "cuál es mi IP"), cómo calcular el número a partir de `remoteAddress` + `xForwardedFor`, probar mandando un `X-Forwarded-For` falso y confirmar que **no** cambia `ip`; luego `DEBUG_IP` vacío.
    8. **Comprobaciones finales:** `/health` (`database: postgres`, `rateLimit: redis`), login, crear y revocar una key, `/docs`, 429 tras el límite. Mencionar el arranque en frío (~1 min tras 15 min sin tráfico).
  - **Aceptación:** la guía no contiene ningún secreto real ni URL de ejemplo con contraseña verosímil (usar `<password>`).

- [x] **T9: Verificación final del implementador**
  - Correr `node --test` completo (y con `TEST_DATABASE_URL`/`TEST_REDIS_URL` si Docker está levantado), reportar números exactos. Revisar que no queden archivos temporales en la raíz (`git status`). No hacer commits.

---

## 3. Registro de ejecución

*(El implementador anota aquí cada tarea: qué hizo, archivos, resultado de tests.)*

### T1
- Nuevos: `src/routes/debug.routes.js`, `src/controllers/debug.controller.js`, `test/debug-ip.test.js`. Editados: `src/routes/index.js` (monta `/debug` solo si `debugIp`), `src/app.js` (param `debugIp`, pasa `trustProxy` al router), `src/config/env.js` (`parseDebugIp`, solo el valor exacto `1`; `config.debugIp`), `src/server.js`, `.env.example`, `test/openapi.test.js` (lista `UNDOCUMENTED_ROUTES` con comentario + test).
- Orden de middlewares de la ruta: `apiKeyAuth` (sin key -> req.auth null), rate limit de identidad, `requireAdmin` (401/403). El escudo por IP es global. Sin CORS y con `Cache-Control: no-store`. No se loguea nada.
- Con `trustProxy: 2` y `X-Forwarded-For: 1.1.1.1, 2.2.2.2` Express da `ip = 1.1.1.1` (test).
- Tests: `node --test` -> 350 total, 330 pass, 20 skipped, 0 fail (base previa: 342/322/20/0).

### T2
- Nuevos: `src/utils/shutdown.js` (`createShutdown`, `registerShutdown`, tope 10 s), `test/production-config.test.js`. Editados: `src/config/env.js` (`checkProductionConfig(config, env)` -> `{errors, warnings}`, solo nombres de variables; `listenMessage`), `src/server.js` (chequeo antes de armar repositorios: errores -> exit 1, advertencias -> warn; lista `closers` para pool de Postgres y cliente Redis; `listen` sin host = todas las interfaces, no atado a 127.0.0.1; log con puerto y `APP_ORIGIN`, sin `localhost` si hay origen).
- Apagado: SIGTERM/SIGINT -> `server.close()` + `closeIdleConnections()`; si pasan 10 s `closeAllConnections()`; luego closers (cada uno en try/catch con mensaje fijo, sin texto del error) y `exit(0)`. Una segunda señal no hace nada. Redis: `client.close()` (v6.4.0, espera comandos pendientes) y si falla `destroy()`.
- Verificado a mano arrancando `server.js` (cwd fuera del repo, `env -i`, sin `.env`): con SIGTERM imprime el mensaje y sale con código 0; con `NODE_ENV=production` sin `DATABASE_URL` sale con 1 y solo imprime nombres de variables.
- Decisión: el código de salida es 0 incluso si hubo que forzar el cierre por el tope (como pide el plan); queda un warn en el log.
- Tests: `node --test` -> 364 total, 344 pass, 20 skipped, 0 fail.

### T3
- Código: `src/db/connection.js` (`buildPoolConfig`, `createPool`, `createDb`): `connectionTimeoutMillis: 10000`, `idleTimeoutMillis: 30000` (constantes exportadas) y un listener `pool.on('error')` con mensaje fijo (ver sección 4). `src/server.js` no cambió en T3 (el cliente Redis ya no necesita nada extra). Tests: `test/db-connection.test.js`. `.env.example` actualizado (`sslmode=verify-full`).
- **Verificado en node_modules (no supuesto):**
  - `node_modules/.pnpm/pg-connection-string@2.14.1/node_modules/pg-connection-string/index.js` (función `parse`, líneas ~77-160): cualquier `sslmode` en la URL deja `config.ssl = {}` (TLS activo, sin `rejectUnauthorized`, o sea Node verifica certificado y nombre). `require`, `prefer` y `verify-ca` se tratan como alias de `verify-full` y llaman a `deprecatedSslModeWarning`, que imprime por `process.emitWarning` un `SECURITY WARNING` (una vez por proceso). `verify-full` no avisa. Solo `no-verify` pone `rejectUnauthorized: false`. Lo confirmé ejecutando `ConnectionParameters` de `pg@8.23.1` con URLs falsas (`require` -> `{}` + aviso; `verify-full` -> `{}` sin aviso). Aviso del propio módulo: en pg 9 `require` pasará a semántica libpq (más débil), otra razón para fijar `verify-full`. **Recomendación para la guía: `?sslmode=verify-full`** (la regla 04 dice `sslmode=require`, ver sección 4).
  - `pg/lib/connection.js` (~l.100-125): el objeto `ssl` se pasa a `tls.connect` con `servername` = host (SNI), así que Neon valida bien.
  - `@redis/client@6.4.0` `dist/lib/client/index.js` (`parseURL`, l.~207): `socket.tls = protocol === 'rediss:'`, y `socket.js` (l.~79-98) usa `tls.connect` (verificación por defecto). Mezclar `socket: {connectTimeout, reconnectStrategy}` con la URL no rompe nada (solo falla si `socket.tls` contradice el protocolo). **No hace falta configuración extra.** Test que lo fija.
  - `pg-pool@3.14.0` (`index.js`): `connectionTimeoutMillis` por defecto 0 (espera infinita); `idleTimeoutMillis` por defecto 10000.
- Tests: `node --test` -> 368 total, 348 pass, 20 skipped, 0 fail.

### T4
- Nuevos: `src/utils/sessionCleanup.js` (`startSessionCleanup`, intervalo 6 h, `setInterval().unref()`, errores con solo `err.code`), `test/session-cleanup.test.js`. Editados: `src/repositories/postgres/sessions.repository.js` (`deleteExpired(now)` -> cantidad borrada, `DELETE ... WHERE expires_at <= $1`, usa el índice `sessions_expires_at_idx`), `test/helpers/memoryAuthRepositories.js` (`deleteExpired`), `src/server.js` (solo si hay `sessionsRepository`, es decir con Postgres; el cierre del timer va con `unshift` para que pare antes de cerrar el pool en el apagado de T2), `test/postgres.integration.test.js` (test que compara memoria vs Postgres).
- **No pude ejecutar el test de integración de Postgres** (la VM no tiene Docker ni Postgres; `TEST_DATABASE_URL` no está definida): queda saltado. Solo verifiqué que la consulta compila a `delete from "sessions" where "expires_at" <= $1`. El permiso `DELETE` sobre `sessions` para `onepiece_app` ya lo da la migración 005. El usuario debería correrlo con `TEST_DATABASE_URL`.
- Tests: `node --test` -> 373 total, 352 pass, 21 skipped, 0 fail (20 saltados previos + el nuevo de integración).

### T5
- `src/app.js`: `/docs/assets/*` (solo los dos archivos permitidos) con `Cache-Control: public, max-age=86400` (se fija antes de `sendFile` con `cacheControl: false`; los 404 siguen en `no-store`; `/docs`, `/docs/docs.js` y `/account` siguen `no-store`). `GET /favicon.svg` (`public/favicon.svg`, mismo caché de un día, HEAD funciona) y `GET /favicon.ico` -> 204 con el mismo caché; otros métodos -> 404. `<link rel="icon" href="/favicon.svg">` en `public/docs/index.html` y `public/account/index.html`; la CSP de helmet ya permite `img-src 'self'` (sin cambios). El SVG es propio: rectángulo azul con las letras "OP" (sin script ni referencias externas; un test lo verifica).
- `src/docs/openapi.js`: `GET /account` documenta el 503 (`loginUnavailable`, el mismo de `/auth` y el resto de `/account`); un test hace la petición real sin login y valida el cuerpo contra el esquema `Error`.
- `test/openapi.test.js`: `UNDOCUMENTED_ROUTES` suma `GET /favicon.svg` y `GET /favicon.ico` (con comentario) y un test comprueba que cada exclusión exista de verdad y no esté documentada; tests nuevos de caché, favicon, link y 503.
- Tests: `node --test` -> 377 total, 356 pass, 21 skipped, 0 fail.

### T6
- Nuevos: `.github/workflows/ci.yml`, `.node-version` (`22`). Editado: `package.json` (`"packageManager": "pnpm@12.23.0"`; confirmé que existe en el registro de npm, `engines.node >=18`, y coincide con `node_modules/.modules.yaml`).
- Workflow: `on: pull_request` + `workflow_call`, `permissions: contents: read`, `concurrency` `ci-${{ github.ref }}` con `cancel-in-progress: true`, servicios `postgres:17` y `redis:7-alpine` con health checks (credenciales falsas y efímeras), paso `psql -f docker/postgres/init.sql` para crear `onepiece_app` antes de los tests, `pnpm/action-setup` (toma la versión de `packageManager`) + `setup-node` (`node-version-file`, `cache: pnpm`), `pnpm install --frozen-lockfile` con `PUPPETEER_SKIP_DOWNLOAD=true`.
- **Acciones fijadas por SHA** resueltas desde la VM con `git ls-remote --tags` (no de memoria): `actions/checkout` v7.0.1 = `3d3c42e5…`, `pnpm/action-setup` v6.1.1 = `73e46992…` (SHA del commit, tag anotado pelado con `^{}`), `actions/setup-node` v7.2.0 = `8fccf151…`. Son las últimas versiones estables que listaba cada repositorio en este momento.
- **Tests saltados:** elegí la opción más simple: el paso de tests hace `pnpm test 2>&1 | tee test-output.txt` (`shell: bash` => `pipefail`) y un paso siguiente falla si el resumen de `node --test` no contiene `skipped 0` (regex `^(# |ℹ )skipped 0$`, vale para el reporter TAP y el spec). Cubre cualquier salto, no solo los de integración. Comprobado: la regex acepta `# skipped 0` y `ℹ skipped 0`, y rechaza `# skipped 21` (la salida real local sin DB), `ℹ skipped 3` y una salida vacía (falta el resumen). Revisé que los únicos `skip` del repo dependen de `TEST_DATABASE_URL` / `TEST_REDIS_URL`, así que con ambas definidas deberían ser 0. **No pude ejecutar el workflow ni los tests de integración** (sin Docker/Postgres/Redis en la VM): el primer run en GitHub es la prueba real.
- **Chrome:** ningún test lanza un navegador: corrí toda la suite con `PUPPETEER_EXECUTABLE_PATH=/nonexistent/chrome PUPPETEER_SKIP_DOWNLOAD=true` y dio el mismo resultado (377 total, 356 pass, 21 skipped, 0 fail). Ojo: `pnpm-workspace.yaml` tiene `allowBuilds: puppeteer: true`, por eso hace falta la variable en el install.
- YAML validado con PyYAML (parsea; `on` = `pull_request` + `workflow_call`). `node --test` -> 377 total, 356 pass, 21 skipped, 0 fail.

### T7
- Nuevos: `.github/workflows/deploy.yml`, `render.yaml`.
- `deploy.yml`: `on: push` a `main` + `workflow_dispatch`; job `test` = `uses: ./.github/workflows/ci.yml`; job `deploy` (`needs: test`, `environment: production`, `concurrency: production` con `cancel-in-progress: false`, `permissions: contents: read`): install, paso que **falla con mensaje claro si falta** `DATABASE_MIGRATION_URL` (sin él, `db:migrate` caería a `DATABASE_URL`), `pnpm db:migrate` con el secreto, y `curl -fsS --max-time 30 -X POST -o /dev/null` al hook leído de `secrets.RENDER_DEPLOY_HOOK_URL` vía variable de entorno (sin `set -x`, sin echo de la URL; falla con mensaje claro si falta). Probé la lógica del shell con URLs falsas (con y sin `?`, y vacía -> exit 1).
- **Decisión extra:** el hook se llama con `&ref=<github.sha>` (parámetro `ref` de los deploy hooks) para que Render despliegue exactamente el commit testeado y no lo que sea `main` cuando empiece el build.
- **Verificado en la documentación de Render** (WebFetch a render.com/docs/blueprint-spec, /node-version, /deploy-hooks): el campo es `autoDeployTrigger` (`commit`/`checksPass`/`off`); `autoDeploy` está deprecado (`false` = `off`). `off` va **entre comillas** en el YAML (sin comillas YAML 1.1 lo lee como booleano; comprobado con PyYAML). Regiones permitidas: `oregon`, `ohio`, `virginia`, `frankfurt`, `singapore`: no hay Sudamérica; elegí `virginia` (la más cercana). **No pude verificar** en la doc que todas esas regiones admitan el plan Free (la página del spec no lo dice). `plan: free`, `runtime: node`, `healthCheckPath`, `buildCommand` y `startCommand` según el spec. `sync: false`: Render pide el valor solo al crear el servicio; los cambios posteriores y las variables nuevas se hacen en el panel. Node: Render lee `.node-version` (precedencia: `NODE_VERSION` > `.node-version` > `.nvmrc` > `engines`); el default para servicios nuevos es 24.x, por eso el `.node-version` de T6 importa. Deploy hook: GET o POST, secreto, se encuentra en Settings > Deploy > Deploy Hook, `ref=<sha>` deploya ese commit. **La doc no dice si el hook funciona con auto-deploy apagado**: hay que comprobarlo en el primer deploy real.
- **Dependencias de runtime con `--prod`:** recorrí el grafo de imports desde `src/server.js` (98 archivos) con un script y cada paquete importado está en `dependencies` (cloudinary, cookie-parser, cors, express, helmet, joi, joi-to-json, kysely, multer, pg, redis, uuid) más `swagger-ui-dist` (cargado con `createRequire`, también en `dependencies`). `ajv` y `@readme/openapi-parser` (devDependencies) solo los usan los tests. No instalé nada para probarlo con un `--prod` real.
- `DATABASE_MIGRATION_URL` no está en `render.yaml`; tampoco `DEBUG_IP` (se agrega en el panel solo mientras se mide, ver T8). YAML de los tres archivos parsea con PyYAML. `node --test` -> 377 total, 356 pass, 21 skipped, 0 fail (sin cambios de código).

### T8
- Nuevos/editados: `docs/DEPLOY.md` (inglés; 8 pasos en el orden del plan + arranque en frío, apagado ordenado y tabla de problemas comunes), `ReadMe.md` (sección corta `## Deployment` que enlaza la guía, filas `NODE_ENV`, `DEBUG_IP`, `PUPPETEER_SKIP_DOWNLOAD` en la tabla de variables y `sslmode=verify-full` en lugar de `require`), `.env.example` (`NODE_ENV`, `PUPPETEER_SKIP_DOWNLOAD`; `DEBUG_IP` ya estaba desde T1; nota de `sslmode` desde T3).
- Decisiones de la guía: URLs de Neon con **host directo (no pooled)** y `sslmode=verify-full` (ver sección 4: el plan decía "pooled si corresponde"); creación de `onepiece_app` por SQL con la contraseña como `<password>`; comprobación de que no puede `CREATE TABLE` (esperado `permission denied for schema public`; si fuera Postgres viejo, `REVOKE CREATE ON SCHEMA public FROM PUBLIC`); la guía avisa de que el rol debe existir **antes** de la primera migración porque `001_initial` y `006` solo saltan los GRANT con un NOTICE si no existe; paso de OAuth App con varias redirect URI (el changelog de GitHub del 2026-08-14 dice hasta 10 y que el comodín conviene apagarlo: lo verifiqué leyendo el changelog); método para contar proxies (direcciones a la derecha de la IP real, contando `remoteAddress`) coherente con el test de T1 (`trustProxy: 2` y `1.1.1.1, 2.2.2.2` -> `ip = 1.1.1.1`); prueba con `X-Forwarded-For` falso; apagar `DEBUG_IP` al final; shell fish con `env VAR='…' pnpm db:migrate`.
- Aceptación: busqué con regex en la guía cadenas con forma de credencial (`postgres://usuario:clave@`, `rediss://…:clave@`, `op_live_…`) y no hay ninguna; todo son `<placeholders>`.
- Tests: `node --test` -> 377 total, 356 pass, 21 skipped, 0 fail (sin cambios de código).

### T9
- `node --test` completo: **377 total, 356 pass, 21 skipped, 0 fail, 0 cancelled** (base antes de empezar: 342 / 322 / 20 / 0; +35 tests nuevos, todos en verde).
- Docker no está disponible en la VM y no hay `TEST_DATABASE_URL`/`TEST_REDIS_URL`: los 21 saltados son los de integración de Postgres (incluido el nuevo de `deleteExpired`) y Redis; **no se ejecutaron**. El usuario debería correrlos con `docker compose up -d` y las dos variables, o dejar que lo haga la CI.
- `git status`: solo los archivos esperados (nuevos: `.github/`, `.node-version`, `docs/`, `render.yaml`, `public/favicon.svg`, `src/controllers/debug.controller.js`, `src/routes/debug.routes.js`, `src/utils/{sessionCleanup,shutdown}.js`, 4 archivos de test; modificados los listados arriba). `CLAUDE.md` y `.agent/` ya estaban modificados/sin seguir antes de empezar. Ningún archivo temporal en la raíz (los de prueba quedaron en `$HOME/tmp`, fuera del repo). Rama: `chore/deploy`. Sin commits, sin tocar `.env`, sin instalar dependencias.

### Auditoría del arquitecto (2026-12-12) — APROBADO
- Tests corridos por el arquitecto: 377 total / 356 pass / 21 skipped / 0 fail (los 21 son integración: la VM no alcanza Docker; el primer run de CI en GitHub los ejecuta y falla si alguno se salta).
- Revisado: workflows (permisos mínimos, acciones por SHA, `persist-credentials: false`, secretos solo en el job `deploy` con environment `production`, hook sin imprimir), `render.yaml` (sin `DATABASE_MIGRATION_URL`, auto-deploy off), `/debug/ip` (no montado sin `DEBUG_IP=1`, admin), apagado ordenado, limpieza de sesiones, listener `error` del pool, `checkProductionConfig`.
- Verificado en la doc de Render: el deploy hook acepta `ref=<sha>` y Render recomienda auto-deploy apagado al desplegar commits específicos.
- Ajustes del arquitecto: región de Neon y Upstash (us-east-1, junto a Render Virginia) en `docs/DEPLOY.md`; regla 04 actualizada a `sslmode=verify-full`; sección "Despliegue" en `CLAUDE.md`.
- Pendiente opcional del usuario: mover `puppeteer` a `devDependencies` (solo lo usan los scrapers).

## 4. Cosas que el plan no contempla

*(El implementador anota aquí todo lo que encontró y el plan se saltó.)*

1. **Caída del proceso por conexión ociosa (corregido).** `pg` emite `error` en el pool cuando el servidor cierra una conexión ociosa (Neon suspende el cómputo a los pocos minutos; Upstash/Render reinician). Sin listener, Node tira una excepción no capturada y **el proceso muere**. Agregué `pool.on("error", ...)` con mensaje fijo en `src/db/connection.js` (test incluido). Con Neon Free habría ocurrido seguido. El plan no lo mencionaba.
2. **`.agent/rules/04-base-de-datos.md` dice `sslmode=require`** (y el ReadMe lo decía; ya lo cambié a `verify-full` en ReadMe y `.env.example`). Con `pg` 8.23 `require` funciona (verifica certificado) pero imprime un `SECURITY WARNING` y en pg 9 cambia a semántica libpq (más débil). **No toqué las reglas**: conviene que el arquitecto las actualice a `verify-full`.
3. **Neon pooled vs. `statement_timeout`.** `pg` envía `statement_timeout` como *startup parameter*; PgBouncer (modo transacción, el de Neon pooled) puede rechazarlo. No pude confirmarlo en la doc de Neon (solo vi que `SET` no se soporta en pooled). Por eso la guía manda el host **directo** en vez de "pooled si corresponde". Si se quiere pooled hay que probarlo.
4. **Nada de CI/deploy/integración se pudo ejecutar acá.** La VM no tiene Docker, Postgres ni Redis: los 21 tests saltados (20 de Postgres/Redis previos + el nuevo `deleteExpired`) no corrieron y el workflow no se ejecutó. El primer run de CI en GitHub es la verificación real (en especial: el paso `psql`, el detector de `skipped 0` y los nombres de checks para la protección de `main`).
5. **El deploy hook devuelve antes de que termine el build.** El workflow queda verde aunque el build de Render falle; no hay chequeo posterior (p. ej. consultar `/health` hasta ver el commit nuevo). Además la doc de Render **no dice si el hook funciona con auto-deploy apagado**: comprobarlo en el primer deploy real.
6. **Migración antes del código.** El workflow migra y luego despliega: durante unos minutos el código viejo corre contra el esquema nuevo (y si el hook falla, la base queda adelantada). Las migraciones deben ser compatibles hacia atrás (agregar, no renombrar/borrar en el mismo paso). Tampoco hay reintento si Neon está dormida: el `connectionTimeoutMillis` de 10 s alcanza normalmente, pero no es seguro.
7. **`puppeteer` está en `dependencies`** y `pnpm-workspace.yaml` tiene `allowBuilds: puppeteer: true`: el `pnpm install --prod` de Render lo instala (pesado, lento, memoria del build Free) y solo se usa en `src/scripts/`. Con `PUPPETEER_SKIP_DOWNLOAD=true` no baja Chromium, pero convendría moverlo a `devDependencies`. No lo hice (toca `package.json`/lockfile y el plan decía no instalar).
8. **`sync: false` y `TRUST_PROXY` vacío.** No pude verificar si el panel de Render acepta dejar vacía una variable `sync: false` al crear el Blueprint. Si exige un valor, poner uno inválido (p. ej. `0`) sirve: `parseTrustProxy` lo ignora con un aviso. Tampoco pude verificar que las cinco regiones admitan el plan Free (solo que `virginia` es la más cercana a Sudamérica).
9. **`/health` y Neon dormida.** El health check tiene tope de 2 s (`healthTimeoutMs`) y una base suspendida tarda más en despertar: la primera consulta tras un rato sin tráfico puede dar 503 (la guía lo menciona). Al arrancar no pasa porque `syncRoles` despierta la base antes de escuchar. Además, si Render consulta `/health` periódicamente, la base de Neon quedará despierta casi siempre (consumo de horas de cómputo del plan Free): a observar.
10. **Timeout de conexión a Redis fijo en 2 s** (`REDIS_CONNECT_TIMEOUT_MS` en `server.js`): con TLS a Upstash en otra región puede quedar justo. Si falla el servidor sigue con memoria (`/health` muestra `rateLimit: memory`), pero no es obvio; no lo cambié (fuera de T3).
11. **El workflow CI se cancela a sí mismo en `main`.** `concurrency` con `cancel-in-progress: true` también aplica cuando `deploy.yml` lo reutiliza: un segundo push a `main` cancela el job `test` del primero y ese deploy no ocurre (el segundo sí, y contiene al primero). Es aceptable pero conviene saberlo.
12. **Código de salida del apagado = 0 incluso si se forzó el cierre por el tope de 10 s** (como pide T2); queda un `warn` en el log.
13. **`CLAUDE.md` no menciona lo nuevo** (CI/deploy, `docs/DEPLOY.md`, `NODE_ENV=production` con chequeos, `DEBUG_IP`, apagado ordenado, limpieza de sesiones, favicon). No lo toqué porque el arquitecto lo tiene modificado sin commitear. Tampoco el aviso de "todo endpoint nuevo se documenta" refleja la lista `UNDOCUMENTED_ROUTES` (3 rutas excluidas con motivo).
14. **Hallazgo previo, no tocado:** los tests que importan `src/config/env.js` ejecutan `process.loadEnvFile()` y por tanto leen el `.env` local del desarrollador (ya ocurría antes). No lo leí ni lo toqué; solo lo anoto porque en CI no hay `.env` y en local sí puede alterar resultados.
15. **GitHub OAuth App:** varias redirect URI y comodín (wildcard) se verificaron en el changelog de GitHub (2026-08-14); una app con una sola URI tiene el comodín **activado por defecto** (herencia): la guía pide apagarlo. No pude comprobar cómo compara GitHub `redirect_uri` cuando el comodín está apagado (la página no lo explica): se verá en el primer login de producción.


---

## Cierre (2026-12-13)
- En producción: Render (`TRUST_PROXY=3` medido, `DEBUG_IP` apagado), Neon (`onepiece_app` sin DDL, comprobado desde terminal) y Upstash (`/health` → postgres + redis).
- El primer CI destapó 3 fallos de integración que nunca habían corrido (fixture sin `HasBounty`, conteo de miembros del modo JSON, test de sesiones sin aislar). Corregidos en `fix/ci` (PR #3). Deploy #3 completo y en verde de punta a punta.
- Regla nueva: no se aprueba ni se mergea sin el CI del PR en verde (`.agent/skills/auditar`, `.agent/rules/06-ramas.md`).
