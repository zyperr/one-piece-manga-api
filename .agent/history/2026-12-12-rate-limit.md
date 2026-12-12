# Plan de Implementación — Iteración: rate limit con Redis

**Estado general:** `COMPLETADO` — T1–T11 hechas. | **Última actualización:** 2026-12-12  
**Arquitecto:** Claude | **Implementador:** Antigravity o `/implementar`

> Iteraciones anteriores archivadas en `.agent/history/` (la última: login con GitHub y API keys, aprobada y probada por el usuario).

---

## 1. Decisiones ya tomadas (usuario + arquitecto)

- **Límites (configurables por variable de entorno):** 30 pedidos por minuto sin key (por IP) y 120 por minuto con key (por key). El usuario los ajustará cuando pruebe.
- **Ventana deslizante con contador (sliding window counter):** dos contadores por cliente en Redis (ventana actual y anterior); el consumo se estima ponderando la anterior según el tiempo transcurrido. Leer, calcular e incrementar en **un script Lua** (atómico: dos pedidos simultáneos no pueden pasar el límite).
- **Si Redis se cae o no responde:** la API sigue funcionando (no se corta con 503) y se usa un **respaldo en memoria con ventana fija** por proceso. Se registra un aviso con mensaje fijo, como mucho una vez por minuto.
- **Respuesta al pasar el límite:** `429` con `Retry-After`, cuerpo `{ "error": "Too many requests" }` y `Cache-Control: no-store`. En todas las respuestas limitadas: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`.
- **También cubre `/auth/*`** contra intentos repetidos (límite propio por IP, más bajo).
- **Redis:** local en `docker-compose` (nuevo servicio); en producción, administrado (Upstash, plan gratuito: 256 MB y 500 mil comandos por mes) con URL `rediss://` (TLS). El despliegue es otra iteración.

## 2. Decisiones confirmadas el 2026-12-12 (con cambios surgidos de las preguntas del usuario)

- **Dos capas:**
  1. **Capa por IP en memoria** (sin Redis), antes de validar la key, con un límite amplio (`RATE_LIMIT_IP`, 300/min, ventana fija). Es el **escudo**: quien la supera recibe 429 sin tocar Redis ni la base. Evita: probar keys, rotar varias keys o cuentas para multiplicar el límite, bajarse todo de golpe, martillar endpoints caros (búsqueda difusa, consultas por keys inválidas) y **gastar la cuota de Upstash** (el limitador gasta comandos incluso cuando responde 429: a 1000 pedidos/s la cuota gratuita de 500 mil comandos se agotaría en unos 8 minutos).
  2. **Capa por identidad con Redis** (ventana deslizante, Lua), después de validar la key: `key:<keyId>` 120/min o `ip:<ip>` 30/min.
- El rate limit no frena ataques distribuidos (muchas IP): eso se resuelve en el hosting o un CDN (iteración de despliegue).
- **Nombres en Redis:** el `keyId` (uuid), nunca la key ni su hash. *(Confirmado.)*
- **`/auth/*`:** 10 por minuto por IP (`auth:ip:<ip>`). *(Confirmado.)*
- **`/` y `/health` NO quedan libres** *(cambio por la pregunta del usuario)*: no cuentan en la capa por identidad, pero **sí en la capa por IP en memoria**. Además, `/health` **guarda su resultado 5 segundos**: con muchos pedidos, a la base llega como mucho una consulta cada 5 s (antes, spam a `/health` podía ocupar las 10 conexiones del pool en segundos).
- **`TRUST_PROXY`:** sin configurar en desarrollo (IP directa). En el despliegue se fija con el número exacto de proxies de Render (verificar en su documentación y mirando qué IP registra el servidor). Un valor mayor al real, o activarlo sin proxy, permite falsificar la IP con `X-Forwarded-For` y saltarse el rate limit: documentarlo en el README.
- **Cliente de Redis:** paquete oficial `redis`, lo instala el usuario (`pnpm add redis`). *(Confirmado.)*
- **Tiempo máximo por operación de Redis:** 100 ms; si se pasa, respaldo en memoria para ese pedido.
- **`/health`:** agrega `rateLimit: "redis" | "memory"`.

## 3. Tareas (habilitadas el 2026-12-12)

> **Pedido del usuario al implementador:** si encontrás algo que el plan no contempla (un caso, un riesgo, una contradicción), **no lo resuelvas por tu cuenta en silencio**: anotalo en la bitácora bajo un título "Cosas que el plan no contempla" y mencionalo en tu respuesta final.

- [x] **T1: Configuración y Docker**
  - **Archivos:** `src/config/env.js`, `.env.example`, `docker-compose.yml`, `src/app.js`, test de configuración (en `test/rate-limit.test.js`)
  - **Especificación:**
    - `config.rateLimit`: `windowSeconds` (`RATE_LIMIT_WINDOW_SECONDS`, 60), `anonymous` (`RATE_LIMIT_ANONYMOUS`, 30), `apiKey` (`RATE_LIMIT_API_KEY`, 120), `ip` (`RATE_LIMIT_IP`, 300), `auth` (`RATE_LIMIT_AUTH`, 10), `redisUrl` (`REDIS_URL`, opcional), `redisTimeoutMs` (100), `healthCacheSeconds` (5). Valores no enteros positivos → valor por defecto con aviso de mensaje fijo.
    - `config.trustProxy` desde `TRUST_PROXY`: sin definir → `false`; entero ≥ 1 → ese número; cualquier otro valor → `false` con aviso. `createApp` recibe `trustProxy` y, si es número, hace `app.set("trust proxy", n)`. **Nunca** `true` (confiaría en cualquier cantidad de proxies).
    - `docker-compose.yml`: servicio `redis` con `redis:7-alpine`, puerto `6379`, sin persistencia (`--save "" --appendonly no`: los contadores no necesitan sobrevivir a un reinicio).
    - `.env.example`: todas las variables, `REDIS_URL=redis://localhost:6379` de ejemplo, nota de que en producción la URL es `rediss://` (TLS), y la explicación del riesgo de `TRUST_PROXY` (no configurarlo sin proxy; el número debe ser exacto).
  - **Criterio de aceptación:** `pnpm test` pasa con tests de `config.rateLimit` y `trustProxy` (sin definir, `1`, `true`, `abc`, `0`).

- [x] **T2: Almacenes del limitador**
  - **Archivos:** `src/rateLimit/slidingWindow.js`, `src/rateLimit/memoryStore.js`, `src/rateLimit/redisStore.js`, `src/rateLimit/fallbackStore.js`, `test/rate-limit.test.js`
  - **Especificación:** todos exponen `hit(name, limit, windowMs)` → `{ allowed, limit, remaining, resetSeconds }` (`remaining` ≥ 0 entero; `resetSeconds` ≥ 1 entero). Reloj inyectable (`now`).
    - `slidingWindow.js` (pura): `estimateSliding({ previous, current, elapsedMs, windowMs })` = `previous * (windowMs - elapsedMs) / windowMs + current`. La misma fórmula que el Lua.
    - `memoryStore` (ventana fija): ventana = `floor(now / windowMs)`. **Tope de memoria:** máximo 50 000 nombres; al superarlo, borra los vencidos y, si sigue excedido, los más viejos (orden de inserción del `Map`). Así alguien con muchas IP no puede agotar la memoria.
    - `redisStore` (ventana deslizante): claves `rl:<name>:<índice de ventana>` (actual y anterior). Script Lua que, atómicamente, lee los dos contadores, calcula la estimación con la fórmula de arriba y, si `estimación + 1 > limit`, rechaza **sin incrementar**; si no, `INCR` de la actual y `PEXPIRE` de `2 * windowMs`. Ejecutar con el hash del script (`EVALSHA`) y, ante `NOSCRIPT`, cargarlo o usar `EVAL`. Verificar en el paquete instalado (`redis` v6) los nombres exactos de los métodos. Cada llamada con tiempo máximo `redisTimeoutMs`.
    - `fallbackStore({ primary, fallback })`: usa `primary`; ante error o tiempo agotado usa `fallback` para ese pedido. Expone `mode()` → `"redis"` o `"memory"` según el último resultado. Aviso con mensaje fijo como mucho una vez por minuto. Sin `primary` (no hay `REDIS_URL`) → siempre `fallback`, `mode() = "memory"`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests (cliente de Redis falso que ejecuta la lógica equivalente y simula `NOSCRIPT`, errores y demoras) de: fórmula en el borde entre ventanas (ej. anterior llena al 100 % y 30 % transcurrido), rechazo sin incrementar, tope de 50 000 entradas en memoria, paso a memoria ante error y ante demora, aviso limitado a uno por minuto.

- [x] **T3: Middleware y orden en la app**
  - **Archivos:** `src/middlewares/rateLimit.js`, `src/app.js`, `src/routes/index.js`, `test/rate-limit.test.js` (y ajustes en `test/api.test.js`/`test/auth.test.js` si hace falta pasar límites altos)
  - **Especificación:**
    - `rateLimit({ store, limit, windowMs, nameFor, skip })`: llama a `store.hit`, agrega `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; si no está permitido → `429` `{ "error": "Too many requests" }` con `Retry-After` (segundos) y `Cache-Control: no-store`. Los nombres nunca contienen la key ni su hash.
    - Orden en `createApp`: `helmet` → caché → **escudo por IP en memoria** (`ip-shield:<ip>`, `RATE_LIMIT_IP`, para **todas** las rutas, incluidas `/` y `/health`) → CORS → … → en `/auth`: límite `auth:ip:<ip>` (`RATE_LIMIT_AUTH`, con el almacén con respaldo) → en `/api/v1`: `apiKeyAuth` → límite por identidad (`key:<keyId>` con `RATE_LIMIT_API_KEY`, o `ip:<ip>` con `RATE_LIMIT_ANONYMOUS`; los `OPTIONS` de CORS no cuentan en esta capa).
    - `createApp` recibe los almacenes y los límites inyectados (los tests usan límites chicos y reloj falso).
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: sin key se corta al pasar el límite anónimo y con key al pasar el de key (contadores separados); cabeceras presentes; `429` con `Retry-After` y `no-store`; una key inválida responde 401 pero cuenta en el escudo por IP; `/health` y `/` no cuentan en la capa por identidad pero sí en el escudo; `/auth/github` se corta en su límite; preflight `OPTIONS` no consume la capa por identidad; con `trust proxy = 1`, `X-Forwarded-For` de un cliente no cambia el contador si el proxy de confianza agrega la IP real (simular la cabecera con dos IP).

- [x] **T4: `/health` y conexión a Redis**
  - **Archivos:** `src/controllers/health.controller.js`, `src/app.js`, `src/server.js`, `test/api.test.js`
  - **Especificación:**
    - `/health` guarda su resultado (éxito o falla) `healthCacheSeconds`: con muchos pedidos, `healthCheck` se ejecuta como mucho una vez por período, y pedidos simultáneos comparten la misma ejecución en curso. Agrega `rateLimit: store.mode()`.
    - `server.js`: con `REDIS_URL`, crea el cliente con tiempo máximo de conexión y reconexión con espera creciente (tope de 5 s); **no** bloquea el arranque si Redis no responde (arranca en modo memoria). Errores del cliente: aviso con mensaje fijo y limitado (sin la URL, que puede tener contraseña). Sin `REDIS_URL`: aviso de que el límite por identidad es en memoria (por proceso).
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: 100 pedidos a `/health` en el mismo período → `healthCheck` llamado una vez; pasado el período, se vuelve a llamar; `rateLimit` en la respuesta.

- [x] **T5: Integración con Redis real**
  - **Archivos:** `test/redis.integration.test.js`
  - **Especificación:** con `TEST_REDIS_URL` (en `skip` sin él), prefijo de claves propio del test y limpieza al terminar: 50 `hit` simultáneos con límite 10 → exactamente 10 permitidos; las claves tienen vencimiento (≤ 2 ventanas); el script funciona tras `SCRIPT FLUSH` (camino `NOSCRIPT`).
  - **Criterio de aceptación:** `pnpm test` pasa (en `skip` sin Redis).

- [x] **T6: Documentación**
  - **Archivos:** `ReadMe.md`, `CLAUDE.md`
  - **Especificación:** sección "Rate limits" (límites por defecto y variables, las dos capas y por qué, cabeceras, `429`/`Retry-After`, qué pasa si Redis falla, que no protege de ataques distribuidos), Redis en Docker, `TRUST_PROXY` explicado con su riesgo, `/health` con `rateLimit` y resultado guardado.
  - **Criterio de aceptación:** el README documenta todas las variables con los mismos nombres.

### Correcciones por la auditoría (puntos de "Cosas que el plan no contempla")

- [x] **T7: CORS antes del escudo** (punto 2) — en `src/app.js`, `readOnlyCors()` va **antes** del escudo por IP, para que un sitio de otro origen pueda leer el `429` y su `Retry-After`. El escudo sigue antes de cookies, de la búsqueda de la key y del cuerpo. **Aceptación:** test de un `429` del escudo en `/api/v1` con `Origin` que trae `Access-Control-Allow-Origin: *`.
- [x] **T8: Límites de cuenta bien ubicados** (puntos 4 y 5) — el límite `auth:ip` (`RATE_LIMIT_AUTH`) se aplica **solo** a `GET /auth/github` y `GET /auth/github/callback` (el flujo de login). `GET /auth/me` y `POST /auth/logout` quedan solo con el escudo. Las acciones que cambian la cuenta (`POST /account/keys`, `DELETE /account/keys/:id`, `DELETE /account`) reciben un límite propio por usuario `account:<userId>` con el mismo valor `RATE_LIMIT_AUTH`, aplicado después de `requireUser`. **Aceptación:** tests de que recargar `/auth/me` más de 10 veces no da 429; que el login sí se corta; y que la creación de keys se corta por usuario (dos usuarios en la misma IP tienen contadores separados).
- [x] **T9: Cortacircuitos de Redis** (punto 6) — en `fallbackStore`, después de un error o tiempo agotado, **no** intentar Redis durante 10 s (`circuitOpenMs`, inyectable) y usar memoria directamente; pasado ese tiempo, un pedido prueba Redis de nuevo. `mode()` refleja el estado. **Aceptación:** test con reloj falso: tras una falla, 100 pedidos dentro de los 10 s no llaman a Redis; después, el siguiente sí.
- [x] **T10: Memoria LRU e IPv6** (puntos 8 y 9) — `memoryStore`: en cada `hit`, mover la entrada al final del `Map` (borrar y volver a insertar), así el tope de 50 000 desaloja las **menos usadas**, no las más viejas. Nombres por IP (`ip-shield`, `ip`, `auth:ip`): las IPv6 se agrupan por su prefijo **/64** (`2001:db8:1:2::/64`), las IPv4 mapeadas (`::ffff:1.2.3.4`) se tratan como IPv4. Función pura `ipBucket(ip)` en `src/rateLimit/ipBucket.js` con `node:net` (`isIPv4`/`isIPv6`) y expansión correcta de `::`. **Aceptación:** tests de `ipBucket` (IPv4, IPv4 mapeada, IPv6 completa, IPv6 abreviada con `::`, `::1`, valor inválido → se devuelve tal cual) y de que dos IPv6 del mismo /64 comparten contador; test de LRU (una entrada usada recientemente sobrevive al desalojo).
- [x] **T11: Puertos locales en Docker y documentación** (punto 11 y aclaraciones) — en `docker-compose.yml`, Postgres y Redis publican solo en `127.0.0.1` (`127.0.0.1:5432:5432`, `127.0.0.1:6379:6379`): sin eso, cualquiera en tu red puede conectarse (Redis sin contraseña). README: esta razón; que `Retry-After` es una cota aproximada con la ventana deslizante (punto 3); que el escudo y el respaldo en memoria son por proceso (punto 7); que `/health` guarda también las fallas 5 s (punto 10).

**Aceptados sin cambio:** punto 1 (lo prueba el usuario con Redis real), 3 (documentado), 7 (documentado; con una sola instancia no aplica), 10 (aceptable), 12 (se verifica en el despliegue).

## 4. Pasos previos del usuario (al retomar)
2. `pnpm add redis` (hecho: `redis` v6 instalado).
3. `docker compose up -d` después de T1 (levanta Redis junto a Postgres).

---

## 5. Bitácora de Cambios y Auditoría
- `[Claude]`: Iteración planificada el 2026-12-12 con las decisiones acordadas en la conversación. No iniciada.
- `[Claude]` (2026-12-12): decisiones confirmadas por el usuario. Cambios por sus preguntas: la capa por IP pasa a memoria (protege también la cuota de Redis) y `/` y `/health` dejan de estar excluidos de esa capa; `/health` guarda su resultado 5 s. Falta detallar T1–T6 antes de implementar.
- `[Sonnet]` (implementación, 2026-12-12): T1–T6 implementadas. `node --test`: 301 tests, 281 pass, 0 fail, 20 skipped (los 4 de `test/redis.integration.test.js` sin `TEST_REDIS_URL`, más los 16 de Postgres de antes). `node --check` OK en todos los .js tocados. **No se probó contra un Redis real** (no se puede levantar): el Lua y el cliente `redis` v6 solo se ejercitaron con un cliente falso que replica la lógica; `test/redis.integration.test.js` los probará cuando el usuario corra `TEST_REDIS_URL=... pnpm test`. `server.js` tampoco se arrancó (solo `node --check` y comprobación de que `createClient`, `evalSha`, `eval` existen en `redis` v6).
  - **T1:** `src/config/env.js` (`buildRateLimitConfig`, `parseTrustProxy`, `config.rateLimit`, `config.trustProxy`), `.env.example`, `docker-compose.yml` (servicio `redis`), `src/app.js` (`trustProxy` numérico -> `app.set("trust proxy", n)`; `true` se ignora), tests en `test/rate-limit.test.js`.
  - **T2:** `src/rateLimit/{slidingWindow,memoryStore,redisStore,fallbackStore}.js`, `test/rate-limit.test.js`. API de `redis` v6 verificada en `node_modules`: `client.evalSha(sha, { keys, arguments })`, `client.eval(script, { keys, arguments })`; el NOSCRIPT llega como `ErrorReply` y se detecta por el mensaje (`startsWith("NOSCRIPT")`).
  - **T3:** `src/middlewares/rateLimit.js`, `src/app.js` (escudo tras `cacheControl` y antes de CORS; `/auth` antes de `cookieParser`), `src/routes/index.js` (`apiKeyAuth` seguido de `identityRateLimit`: límite por key y límite anónimo, cada uno con su `skip`), tests en `test/rate-limit.test.js`. Tests existentes: `rateLimits: HIGH_LIMITS` explícito en cada `createApp` de `test/api.test.js` (7) y `test/auth.test.js` (1), con `test/helpers/rateLimits.js`.
  - **T4:** `src/controllers/health.controller.js` (resultado guardado, ejecución compartida, `rateLimit`), `src/server.js` (cliente Redis: `connectTimeout` 2 s, reconexión `min(100 * 2^n, 5000)` ms, `disableOfflineQueue`, `connect()` sin esperar, avisos de mensaje fijo y como mucho uno por minuto, sin la URL; aviso si no hay `REDIS_URL`), tests en `test/api.test.js` (el test de claves de `/health` ahora incluye `rateLimit`).
  - **T5:** `test/redis.integration.test.js` (skip sin `TEST_REDIS_URL`; prefijo propio `rl-test-<hex>` vía `keyPrefix`; limpieza solo de ese prefijo; 50 hits simultáneos -> 10; TTL <= 2 ventanas; `SCRIPT FLUSH`; además el borde de ventana contra el Lua real).
  - **T6:** `ReadMe.md` (tabla de variables, "Redis (optional)", sección "Rate limits" con `TRUST_PROXY`, `/health`), `CLAUDE.md`.
  - **Desviaciones:** (1) `RATE_LIMIT_DEFAULTS` vive en `src/rateLimit/slidingWindow.js` (no estaba en la lista de archivos) para que `env.js` y `createApp` compartan los números sin que `app.js` importe `env.js`. (2) Parámetros nuevos de `createApp`: `trustProxy`, `rateLimitStore` (almacén con respaldo), `ipShieldStore`, `rateLimits` (parcial, se completa con los defaults); sin inyección usa memoria y límites por defecto. (3) `redisStore` acepta `keyPrefix` (default `rl`) solo para que T5 use un prefijo propio. (4) Ante NOSCRIPT se usa `eval` (que también cachea el script), no `scriptLoad`. (5) `rateLimit` se agrega solo a la respuesta 200 de `/health`, no al 503 (así no cambia el cuerpo del 503 que ya tenía test). (6) Se agregó `test/helpers/rateLimits.js`.
  - **Cosas que el plan no contempla:**
    1. **Redis nunca probado de verdad** (ver arriba): el primer contacto del Lua con un Redis real será el test de T5 del usuario.
    2. **El `429` del escudo y de `/auth` sale antes de CORS** (orden del plan): un sitio de otro origen no puede leer ese `429` ni su `Retry-After` desde el navegador; el `429` de la capa por identidad sí lleva CORS.
    3. **`Retry-After` y `RateLimit-Reset` al rechazar** valen "segundos hasta el fin de la ventana actual", no hasta que realmente se pueda pasar: en ventana deslizante, si el contador actual ya está en el límite, el pedido puede volver a rechazarse en la ventana siguiente (el cliente recibe un nuevo `Retry-After`).
    4. **`/account`** (`POST /account/keys`, `DELETE /account`, página estática) solo está cubierto por el escudo (300/min por IP); no tiene límite propio (el plan solo cubre `/auth/*`). Crear keys en ráfaga está acotado por el máximo de 5 keys activas, pero no el resto.
    5. **`/auth/*` a 10/min por IP** incluye `/auth/me` (la página `/account` lo llama en cada carga) y el callback: una IP compartida (oficina, NAT) se bloquea en conjunto.
    6. **Redis lento o a medias:** cada pedido puede esperar hasta 100 ms antes de pasar al respaldo (no hay cortacircuitos que lo saltee un rato). Con el cliente desconectado falla al instante (`disableOfflineQueue`). Un `hit` que venció por tiempo pudo haberse ejecutado igual en Redis y además contarse en memoria (se cuenta doble por ese pedido).
    7. **El respaldo y el escudo son por proceso:** con varias instancias el límite efectivo se multiplica; al volver Redis, los contadores de memoria y de Redis no se sincronizan.
    8. **Expulsión del escudo:** con más de 50 000 IP simultáneas se borran los contadores más viejos por orden de inserción (no por uso), así que un atacante con muchas IP puede reiniciar el contador de un cliente legítimo (es la contrapartida del tope pedido).
    9. **IPv6:** cada dirección cuenta por separado; quien tenga un /64 puede evadir el límite por IP (documentado en el README como no cubierto).
    10. **`/health` guarda también la falla 5 s:** tras recuperarse la base, puede seguir en 503 hasta 5 s. El plan lo pide así; es solo para tenerlo presente (el reloj es `now()` de `createApp`, el mismo de auth).
    11. **Puerto 6379 de Redis** publicado en todas las interfaces y sin contraseña en el `docker-compose` (igual que Postgres): solo para desarrollo local; en una máquina en red abierta quedaría accesible. Se podría publicar como `127.0.0.1:6379:6379`.
    12. **`TRUST_PROXY` mal puesto** no se puede detectar desde el código (ni el aviso de "un número mayor al real"): depende de verificarlo en el despliegue.
- `[Claude]` (auditoría, 2026-12-12): `pnpm test` corrido por el auditor: 301 tests, 281 pasan, 20 en `skip`, 0 fallan. Revisado: script Lua atómico (lee, estima, rechaza sin incrementar, `INCR` + `PEXPIRE`), `EVALSHA` con respaldo a `EVAL` ante `NOSCRIPT`, nombres sin keys ni hashes, URL de Redis fuera de los logs, `trust proxy` solo numérico, `/health` compartiendo la ejecución en curso. De las 12 "cosas que el plan no contempla" de Sonnet, 5 pasan a tareas (T7–T11) y el resto se acepta documentado. Buen trabajo del implementador al reportarlas.
- `[Sonnet]` (T7–T11, 2026-12-12): T7–T11 implementadas. `node --test`: 312 tests, 292 pass, 0 fail, 20 skipped (los de Redis y Postgres reales, sin sus URL). `node --check` OK en los .js tocados. Sigue sin probarse contra Redis real.
  - **T7:** `src/app.js` (`readOnlyCors()` antes de `ipShield`), `test/rate-limit.test.js` (429 del escudo con `Access-Control-Allow-Origin: *` en `/api/v1` y `/health`; `/auth` sigue sin CORS).
  - **T8:** `src/app.js` (`authLimit` ya no es global en `/auth`; nuevo `accountLimit` con `account:<userId>`, ambos pasados al router), `src/routes/auth.routes.js` (`authRateLimit` solo en `GET /github` y el callback; `accountRateLimit` después de `requireUser` en `POST /account/keys`, `DELETE /account/keys/:id`, `DELETE /account`), tests en `test/rate-limit.test.js` (el test viejo de `/auth/github` se reescribió con login configurado; `/auth/me` x15 con `auth: 2` no da 429; dos usuarios en la misma IP con contadores separados; 401/403 previos a `requireUser` no consumen el contador de usuario).
  - **T9:** `src/rateLimit/fallbackStore.js` (`circuitOpenMs`, 10 s por defecto, inyectable; tras el plazo un solo pedido prueba Redis y los concurrentes siguen en memoria hasta que responda), tests con reloj falso (100 pedidos sin llamar a Redis, luego uno sí; reintento fallido reabre el circuito; una sola prueba en vuelo). Los tests viejos de `fallbackStore` avanzan el reloj 10 s entre fallas y reintentos.
  - **T10:** `src/rateLimit/memoryStore.js` (LRU: cada `hit`, también el rechazado, mueve el nombre al final), `src/rateLimit/ipBucket.js` (nuevo, `node:net`), `src/middlewares/rateLimit.js` (`clientIp` pasa por `ipBucket`, así `ip-shield`, `ip` y `auth:ip` agrupan IPv6 por /64), tests de `ipBucket` (IPv4, mapeada en punto y en hex, IPv6 completa y con `::`, `::1`, `::`, zona `%eth0`, IPv4 embebida, inválidos) y de /64 compartido, y de LRU.
  - **T11:** `docker-compose.yml` (`127.0.0.1:5432:5432`, `127.0.0.1:6379:6379`), `ReadMe.md` (puertos locales y su razón, tabla de límites con login y cuenta, `Retry-After` aproximado, CORS del 429, cortacircuitos, escudo y respaldo por proceso, LRU, IPv6 por /64, `/health` guarda también fallas 5 s, `RATE_LIMIT_AUTH`), `CLAUDE.md` (resumen).
  - **Cosas que el plan no contempla (esta ronda):**
    1. **Los preflight `OPTIONS` de `/api/v1` y `/health` ya no pasan por el escudo** (T7 pone CORS antes y `cors` los responde con 204 sin llamar a `next`): quien mande solo preflights no gasta el límite por IP ni se corta. Cuestan casi nada (sin Redis ni base), pero es un hueco del escudo frente a lo documentado ("todas las rutas").
    2. **Con login no configurado (503), `/auth/github` ya no tiene límite propio:** `authLimit` vive dentro del router de auth, que solo existe con login disponible; queda el escudo. El test viejo de "`/auth/github` se corta" asumía lo contrario y se reescribió con login configurado.
    3. **`GET /account/keys` y la página estática `/account`** siguen solo con el escudo (no cambian estado, el plan solo pide límite en las acciones que lo cambian).
    4. **`RATE_LIMIT_AUTH` ahora gobierna dos cosas** (login por IP y cuenta por usuario) con el mismo valor, como pide T8; no hay variable aparte para la cuenta.
    5. **`DELETE /account/keys/:id` y `DELETE /account` consumen el contador de usuario antes de validar el `:id`** (el orden pedido es `requireUser` y luego el límite); un id inválido (400) igual gasta un intento.
    6. **Cortacircuitos y `mode()`:** con el circuito abierto `mode()` queda en `memory` hasta que la prueba tenga éxito, así `/health` muestra `memory` hasta ~10 s después de que Redis vuelve.
    7. **`ipBucket` de IPv6 con zona** (`fe80::1%eth0`): se ignora la zona; `::` y `::1` caen en el mismo bucket `0:0:0:0::/64`, igual que toda la red `::/64`.
- `[Claude]` (auditoría final, 2026-12-12): **Aprobada; iteración cerrada.** `pnpm test` corrido por el auditor: 312 tests, 292 pasan, 20 en `skip`, 0 fallan. Verificado ejecutando `ipBucket` con IPv4, IPv4 mapeada, IPv6 completa y abreviada (mismo /64 → mismo bucket, /64 distinto → distinto) y valor inválido; CORS antes del escudo; puertos de Docker solo en `127.0.0.1`. Las 6 nuevas "cosas que el plan no contempla" se aceptan sin cambios (preflight `OPTIONS` respondido por `cors` antes del escudo: costo mínimo; demás casos de bajo impacto). Pendiente del usuario: recrear los contenedores, probar con Redis real (`TEST_REDIS_URL`) y ver un 429.
- `[Claude]` (2026-12-12): probado por el usuario con Redis real: `/health` muestra `rateLimit: "redis"` después del primer pedido limitado. **Mejora pendiente (chica, sin tarea todavía):** `/health` arranca en `memory` aunque Redis esté conectado, porque `mode()` refleja el último pedido; debería reflejar también si el cliente de Redis está listo (`client.isReady`) y el circuito cerrado. Nota: la terminal del usuario es **fish** (los comandos de ejemplo deben ir en sintaxis de fish o envueltos en `bash -c`).
