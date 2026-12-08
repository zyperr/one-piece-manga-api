# Plan de Implementación — Iteración: PostgreSQL + Frutas del Diablo (N:M)

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-04  
**Arquitecto:** Claude | **Implementador:** Antigravity

---

## 1. Contexto de esta iteración
> Las reglas permanentes están en `.agent/rules/` y en `CLAUDE.md`. Acá solo va lo específico de esta iteración. **Esta iteración debe cumplir `.agent/rules/04-base-de-datos.md` (inyección SQL, permisos, errores).**

- **Objetivo:** pasar los datos de `data/data.json` a PostgreSQL sin cambiar la API, y modelar las Frutas del Diablo como entidad propia con sus usuarios (una fruta puede pasar de un usuario a otro: Mera Mera → Ace, luego Sabo). Se guardan **todas** las frutas del manga y **todos** sus usuarios, aunque el usuario no esté en nuestra lista de personajes: en ese caso se guarda su nombre sin enlace (sirve para juegos de adivinanzas u otros usos).
- **Iteraciones siguientes (NO en esta):** 2) GitHub OAuth, usuarios, roles y API keys; 3) rate limit con Redis.
- **Decisiones ya tomadas:**
  - Stack nuevo: `pg` + `kysely` (query builder y migraciones con su `Migrator`). No agregar otro ORM.
  - `DATABASE_URL` definido → el servidor usa los repositorios de Postgres. Sin `DATABASE_URL` → usa los repositorios JSON actuales y avisa por consola. Así `pnpm test` sigue sin necesitar nada externo.
  - `data/data.json` sigue siendo la **semilla**: los scrapers siguen escribiendo ahí y `pnpm db:seed` lo carga a la base. Los scrapers NO escriben en la base en esta iteración.
  - Las respuestas de la API no cambian, salvo `DevilFruits` de cada personaje (ver T3).
  - Desarrollo local con `docker-compose.yml` (solo Postgres 17 en esta iteración).
- **Fuente de las frutas (validada por el arquitecto el 2026-12-04):** igual que personajes, con `geititle=Template:Devil Fruit Box`. 211 páginas en 5 pedidos; 156 del manga (campo `first` con `Chapter <n>`). Campos de la infobox: `jname`, `rname`, `ename`, `meaning`, `type`, `first`, `user` (usuario actual), `previous` (anteriores; 20 frutas lo tienen).
  - `user` y `previous` pueden traer varios nombres y anotaciones: `"Kaidou (Natural)\nKouzuki Momonosuke (Artificial)"`, `"Kouzuki Momonosuke; Gifters; Seraphim"`, `"A certain doctor"`.
  - Ejemplos reales: Mera Mera no Mi → `user: Sabo`, `previous: Portgas D. Ace`. Gura Gura no Mi → `user: Marshall D. Teach`, `previous: Edward Newgate`.
- **Campos de la infobox de frutas (cobertura en las 156):** `jname` 156, `first` 156, `type` 154, `ename` 153, `meaning` 153, `user` 149, `fruit` 42 (dónde aparece la fruta como objeto), `previous` 20. `type` combina tipo y subtipo: `Paramecia`, `Special Paramecia`, `Zoan`, `Ancient Zoan`, `Mythical Zoan`, `Artificial Zoan`, `Logia`, `Unknown`.
- **Fuera de alcance de toda la iteración:** autenticación, usuarios, API keys, Redis, endpoints nuevos de frutas (`/api/devil-fruits` va en otra iteración), despliegue, cambios en los scrapers existentes salvo lo indicado en T2.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: Scraper de Frutas del Diablo**
  - **Archivos a crear/modificar:** `src/scripts/scrap/fetchCharacters.js`, `src/scripts/scrap/normalizeDevilFruits.js`, `src/scripts/scrap/scrapDevilFruits.js`, `package.json` (script `scrap:fruits`), `test/devil-fruits-scrap.test.js`
  - **Archivos de referencia:** `src/scripts/scrap/fetchCharacters.js`, `src/scripts/scrap/normalizeCharacters.js`, `src/scripts/scrap/scrapCharacters.js`
  - **Especificación:**
    - En `fetchCharacters.js`, generalizar a `fetchInfoboxPages({ template, fetchImpl, pauseMs })`; `fetchCharacterPages(options)` pasa a llamarla con `"Template:Char Box"` (sus tests no cambian).
    - `normalizeDevilFruits(pages, characters)`: reutiliza `infoboxFields`, `htmlToText`, `parseDebut`, `cleanName`, `characterSlug` de `normalizeCharacters.js` (exportar lo que falte, sin cambiar su comportamiento). Descarta títulos con `/` y frutas sin capítulo de debut. Devuelve `{ fruits, unmatchedUsers, skipped }`.
    - Cada fruta (textos en una línea, como en personajes):
      ```json
      { "id": "mera-mera-no-mi", "Name": "Mera Mera no Mi", "JapaneseName": "メラメラの実",
        "EnglishName": "Flame-Flame Fruit", "Meaning": "Sound of fire burning",
        "Type": "Logia", "SubType": null,
        "DebutChapter": 158, "DebutEpisode": 94, "FruitDebutChapter": 700,
        "Users": [
          { "Name": "Sabo", "CharacterId": "sabo", "Current": true, "Note": null },
          { "Name": "Portgas D. Ace", "CharacterId": "portgas-d-ace", "Current": false, "Note": null } ] }
      ```
    - `EnglishName`: primera traducción (antes del primer `;` o salto de línea, sin la nota entre paréntesis: `"Flame-Flame Fruit (VIZ, Funimation dub)"` → `"Flame-Flame Fruit"`).
    - `Type` / `SubType`: `Paramecia`/`Zoan`/`Logia` (o `Unknown`) y el prefijo como subtipo: `"Ancient Zoan"` → `Type: "Zoan", SubType: "Ancient"`; `"Special Paramecia"` → `Paramecia`/`Special`; `"Logia"` → `Logia`/`null`; vacío → `null`/`null`.
    - Debut: `DebutChapter`/`DebutEpisode` con `parseDebut(first)` (primer capítulo si hay varios usuarios); `FruitDebutChapter` con `parseDebut(fruit).chapter` o `null`.
    - `Users`: separar `user` (actuales) y `previous` (anteriores) por salto de línea y `;`; de cada nombre sacar la anotación entre paréntesis a `Note` (`"Kaidou (Natural)"` → `Name: "Kaidou", Note: "Natural"`), quitar símbolos como `≠`, recortar. `CharacterId` = `id` del personaje cuyo `Name` coincide **exacto**, o `null` (el usuario se guarda igual). Actuales primero. Si un nombre aparece como actual y anterior, queda solo como actual. `unmatchedUsers` lista los `"<fruta>: <nombre>"` sin `CharacterId`, solo para informar.
    - `scrapDevilFruits.js`: lee el documento (sin `fallback`), exige que existan `Characters` (si no, error: "run pnpm scrap:characters first"), descarga, normaliza, `assertNotEmpty`, imprime totales, cantidad de `unmatchedUsers` y, en `--dry-run`, Mera Mera no Mi y Gura Gura no Mi con sus usuarios; si no es dry-run guarda la clave `DevilFruits`.
  - **Fuera de alcance:** quitar `DevilFruits` de los personajes en `data.json` (queda como dato legado).
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: Mera Mera (Sabo actual, Ace anterior) y Gura Gura (Teach actual, Newgate anterior) usando personajes falsos con esos nombres; `"Kaidou (Natural)\nKouzuki Momonosuke (Artificial)"` → dos usuarios con `Note`; `"A certain doctor"` → usuario con `CharacterId: null` y en `unmatchedUsers`; `Type`/`SubType` de `"Ancient Zoan"`, `"Special Paramecia"`, `"Logia"` y vacío; `EnglishName` de Mera Mera; fruta de película descartada; `fetchInfoboxPages` envía el `template` recibido.

- [x] **T2: Docker, configuración y dependencias**
  - **Archivos a crear/modificar:** `docker-compose.yml`, `.env.example`, `src/config/env.js`, `src/db/connection.js`, `package.json`
  - **Especificación:**
    - `docker-compose.yml`: servicio `postgres` (imagen `postgres:17`), puerto 5432, usuario/clave/base `onepiece` (solo desarrollo), volumen con nombre para los datos.
    - Dependencias: `pg` y `kysely` (justificarlas en la bitácora; ninguna otra).
    - `config.databaseUrl` desde `DATABASE_URL` (opcional). Documentarla en `.env.example` con el valor de docker: `postgres://onepiece:onepiece@localhost:5432/onepiece`.
    - `src/db/connection.js`: `createDb(databaseUrl)` devuelve una instancia de Kysely con `PostgresDialect` y un `Pool` de `pg` con `max: 10` y `statement_timeout: 5000`. Sin efectos al importarlo.
    - `config.databaseMigrationUrl` desde `DATABASE_MIGRATION_URL` (opcional; si falta, `DATABASE_URL`). Documentar en `.env.example` que en producción la app usa un usuario sin permisos de DDL y la URL lleva `sslmode=require`.
    - `docker-compose.yml` crea además un usuario `onepiece_app` con solo `SELECT/INSERT/UPDATE/DELETE` (script de inicio en `docker/postgres/init.sql`; los permisos sobre las tablas se dan en la migración con `GRANT` y `ALTER DEFAULT PRIVILEGES`).
  - **Criterio de aceptación:** `pnpm test` pasa; `docker compose up -d` levanta Postgres (lo verifica el usuario).

- [x] **T3: Migración del esquema**
  - **Dependencia:** T2.
  - **Archivos a crear/modificar:** `src/db/migrations/001_initial.js`, `src/db/migrate.js`, `package.json` (script `db:migrate`)
  - **Especificación:** migración con `up` y `down` (Kysely). Nombres de columnas en `snake_case`.
    - `chapters`: `id uuid PK`, `chapter int UNIQUE NOT NULL`, `volume int NOT NULL`, y una columna por cada campo actual del capítulo (`text`, `text_japanese`, `text_romaji`, `cover_characters text[]`, `total_pages_per_volume`, `volume_title`, `cover`, `short_summary`, `cover_page_info`, `cover_chapter`), nullables salvo los obligatorios del schema Joi de POST.
    - `volumes`: `volume int PK`, `japan jsonb`, `us jsonb`, `cover_characters text[]`, `chapters int[]`.
    - `arcs`: `id text PK` y una columna por campo actual (`arc`, `saga`, `chapter_start int NOT NULL`, `chapter_end int NULL`, `volume_start`, `volume_end`, `episode_start`, `episode_end`, `episode_notes`, `summary`, `key_plot_points`).
    - `characters`: `id text PK` y una columna por campo actual del modelo de personajes, excepto `DevilFruits` (`alias`, `affiliations`, `occupations` como `text[]`; `bounty bigint NULL`; `height_cm numeric`).
    - `devil_fruits`: `id text PK`, `name text NOT NULL`, `japanese_name`, `english_name`, `meaning`, `type`, `sub_type`, `debut_chapter int`, `debut_episode int`, `fruit_debut_chapter int`.
    - `devil_fruit_users` (tabla intermedia de la relación N:M, con usuarios que pueden no ser personajes): `id serial PK`, `devil_fruit_id text NOT NULL FK → devil_fruits ON DELETE CASCADE`, `name text NOT NULL`, `character_id text NULL FK → characters ON DELETE SET NULL`, `is_current boolean NOT NULL`, `note text NULL`, `position smallint NOT NULL` (orden dentro de la fruta), `UNIQUE (devil_fruit_id, name)`.
    - Índices: `chapters(volume)`, `characters(bounty)`, `devil_fruit_users(character_id)`.
    - `src/db/migrate.js` (`pnpm db:migrate`): aplica las migraciones pendientes con `Migrator` + `FileMigrationProvider`; `--down` revierte la última. Usa `config.databaseMigrationUrl` y `runMain`, y falla con mensaje claro si no hay URL. La migración otorga a `onepiece_app` solo `SELECT, INSERT, UPDATE, DELETE` y uso de secuencias.
  - **Criterio de aceptación:** `pnpm test` pasa; `pnpm db:migrate` y `pnpm db:migrate --down` funcionan contra el Postgres de docker (lo verifica el usuario; dejar los comandos en el README).

- [x] **T4: Semilla desde `data.json`**
  - **Dependencia:** T1 y T3.
  - **Archivos a crear/modificar:** `src/db/seed.js`, `src/db/rows.js`, `package.json` (script `db:seed`), `test/db-rows.test.js`
  - **Especificación:**
    - `src/db/rows.js`: funciones **puras** de mapeo en los dos sentidos para cada entidad: `chapterToRow`/`rowToChapter`, `volumeToRow`/`rowToVolume`, `arcToRow`/`rowToArc`, `characterToRow`/`rowToCharacter`, `fruitToRow`/`rowToFruit`. `rowToX(xToRow(obj))` devuelve el objeto original (salvo `DevilFruits` del personaje).
    - `src/db/seed.js` (`pnpm db:seed`, con `config.databaseMigrationUrl`): lee `data.json` y, **en una sola transacción**, hace upsert (`ON CONFLICT ... DO UPDATE`) de capítulos, volúmenes, arcos, personajes y frutas. Para los usuarios: por cada fruta, borra sus filas de `devil_fruit_users` y vuelve a insertar su lista `Users` en orden (`position`). Un `CharacterId` que no exista en `characters` se guarda como `NULL` (con aviso). **Nunca borra** capítulos, volúmenes, arcos ni personajes (los creados por POST deben sobrevivir). Imprime cuántas filas cargó por tabla. Es idempotente: correrlo dos veces deja la base igual.
  - **Fuera de alcance:** exportar de la base a `data.json`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de ida y vuelta de `rows.js` para cada entidad (incluidos `null`, arrays vacíos y `ChapterEnd: null`).

- [x] **T5: Repositorios de Postgres y selección por configuración**
  - **Dependencia:** T3 y T4.
  - **Archivos a crear/modificar:** `src/repositories/postgres/{chapters,volumes,arcs,characters}.repository.js`, `src/repositories/characters.repository.js`, `src/server.js`, `test/api.test.js` (solo si cambia el formato de `DevilFruits`), `test/postgres.integration.test.js`
  - **Archivos de referencia:** los repositorios JSON actuales, `src/db/rows.js`
  - **Especificación:**
    - Cada repositorio de Postgres expone **exactamente las mismas funciones y devuelve los mismos objetos** que su versión JSON (mismo orden, mismos nombres de campos, `undefined` cuando no encuentra). `chapters.create` devuelve 409 `Chapter N already exists` ante violación de unicidad (código `23505`), sin consultar antes.
    - **`DevilFruits` del personaje (cambio de contrato):** en las dos implementaciones pasa a ser `[{ id, Name, EnglishName, Meaning, Type, SubType, Current }]`, armado desde los usuarios de las frutas con `CharacterId` igual al personaje, actuales primero. En la versión JSON se arma con la clave `DevilFruits` del documento (`Users`); si esa clave no existe, `[]`. El campo legado guardado dentro del personaje se ignora.
    - **Seguridad (auditada en detalle):** solo query builder de Kysely; ningún `sql.raw`, `sql.ref`, `sql.id`, `sql.lit` ni interpolación de strings en SQL. Los ids llegan validados por Joi y viajan como parámetros. Los errores de `pg` distintos de `23505` se propagan sin exponerse al cliente (el `errorHandler` ya responde 500 genérico).
    - `src/server.js`: con `config.databaseUrl` crea los repositorios de Postgres; si no, los JSON con el aviso `"DATABASE_URL is not set: using data/data.json"`.
    - `test/postgres.integration.test.js`: usa `TEST_DATABASE_URL`; si no está definida, los tests se marcan `skip` (no fallan). Si está: migra, siembra un set chico y verifica que cada repositorio de Postgres devuelve lo mismo que el JSON con los mismos datos, más el 409 de `create` y un test que busca por id con `"x'; DROP TABLE chapters; --"` y comprueba que devuelve `undefined` y que la tabla sigue existiendo.
  - **Fuera de alcance:** caché, pool configurable, cambios en servicios o controladores (salvo adaptar a `DevilFruits` si algún servicio lo usa).
  - **Criterio de aceptación:** `pnpm test` pasa sin base de datos (integración en `skip`); con `TEST_DATABASE_URL` apuntando al docker, también pasa la integración (lo verifica el usuario).

- [x] **T6: Documentación**
  - **Dependencia:** T1–T5.
  - **Archivos a modificar:** `ReadMe.md`, `CLAUDE.md` (sección Comandos y referencia a `.agent/rules/04-base-de-datos.md`)
  - **Especificación:** cómo levantar la base (`docker compose up -d`), `DATABASE_URL`, orden de comandos (`pnpm scrap:characters` → `pnpm scrap:fruits` → `pnpm db:migrate` → `pnpm db:seed` → `pnpm dev`), qué pasa sin `DATABASE_URL`, cómo correr la integración con `TEST_DATABASE_URL`, el script `scrap:fruits` (qué guarda, `Users` con `CharacterId` opcional) y el nuevo formato de `DevilFruits` del personaje (`Current`, `SubType`). Actualizar la estructura del proyecto con `src/db/`.
  - **Criterio de aceptación:** el README tiene todos los comandos nuevos con los mismos nombres que `package.json`.

- [x] **T7: La semilla no debe fallar si un capítulo existe con otro `id`**
  - **Archivos a modificar:** `src/db/seed.js`, `test/postgres.integration.test.js`
  - **Problema:** los capítulos se insertan con `ON CONFLICT (id)`, pero `chapter` también es único. Si en la base hay un capítulo creado por `POST` (con su propio uuid) y después el scraper lo agrega a `data.json` con otro uuid, el upsert choca con la unicidad de `chapter` y **toda la transacción de la semilla falla**.
  - **Especificación:** para `chapters`, hacer el upsert con `ON CONFLICT (chapter)` y **no** actualizar la columna `id` (se conserva el id que ya tiene la base). El resto de tablas sigue igual.
  - **Criterio de aceptación:** `pnpm test` pasa; test de integración (en `skip` sin base): se crea el capítulo 9999 con `create()`, se siembra un documento con el capítulo 9999 con otro `id` y otro `Text`; la semilla termina sin error, queda una sola fila 9999, con el `id` original y el `Text` nuevo.

- [x] **T8: Permisos solo sobre las tablas de la aplicación**
  - **Archivos a modificar:** `src/db/migrations/001_initial.js`
  - **Problema:** `GRANT ... ON ALL TABLES IN SCHEMA public` y `ALTER DEFAULT PRIVILEGES` también le dan a `onepiece_app` permiso de borrar en las tablas internas de migraciones de Kysely (`kysely_migration`, `kysely_migration_lock`), y a cualquier tabla futura. Además, si el rol no existe, los permisos se saltean en silencio.
  - **Especificación:** otorgar `SELECT, INSERT, UPDATE, DELETE` con una **lista explícita** de las 6 tablas de la app, y `USAGE, SELECT` solo sobre la secuencia de `devil_fruit_users.id`. Quitar los `ALTER DEFAULT PRIVILEGES` (y su `REVOKE` en `down`): cada migración futura otorga los permisos de sus tablas. Si el rol no existe, `RAISE NOTICE 'onepiece_app role not found: grants skipped'` en lugar de saltear en silencio. Sigue siendo SQL estático (sin datos externos).
  - **Criterio de aceptación:** `pnpm test` pasa; en el archivo no aparecen `ALL TABLES` ni `DEFAULT PRIVILEGES`.

- [x] **T9: Separadores `<hr>` y `<p>` en el HTML de la wiki (Gomu Gomu no Mi)**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeCharacters.js`, `src/scripts/scrap/normalizeDevilFruits.js`, tests de ambos
  - **Problema (datos reales):** en Gomu Gomu no Mi los dos valores vienen separados por `<hr />`, que hoy se borra y los pega: `type` queda `"ParameciaMythical Zoan"` → `Type: "Zoan", SubType: "Parameciamythical"`; `ename` queda `"Gum-Gum FruitHuman-Human Fruit, Model: Nika"`. También hay `<p>` sueltos (ej. alias de Luffy).
  - **Especificación:**
    - `htmlToText`: tratar `<hr>`, `<p>`, `</p>`, `<div>`, `</div>` y `<li>` como salto de línea (además de `<br>`). No debe cambiar ningún resultado de los tests existentes.
    - `parseFruitType`: con varias líneas, usar la **última** (la clasificación vigente). HTML real de `type`: `<a href="/wiki/Paramecia" title="Paramecia">Paramecia</a><sup class="reference">[4]</sup><hr /><a href="/wiki/Zoan#Mythical_Zoan" title="Zoan">Mythical Zoan</a>` → `{ Type: "Zoan", SubType: "Mythical" }`.
    - `parseFruitEnglishName`: `"Gum-Gum Fruit<hr />Human-Human Fruit, Model: Nika"` → `"Gum-Gum Fruit"`.
  - **Criterio de aceptación:** `pnpm test` pasa con los dos HTML reales de arriba y con `htmlToText("a<hr />b")` → `"a\nb"`.

- [x] **T10: Excluir usuarios no canónicos de las frutas**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeDevilFruits.js`, `test/devil-fruits-scrap.test.js`
  - **Problema:** se guarda `"Unnamed New World pirate"` con `Note: "Non-Canon"` en Ushi Ushi no Mi, Model: Giraffe; la API es solo del manga.
  - **Especificación:** descartar el usuario si alguna de sus notas es `Non-Canon` (sin distinguir mayúsculas). No lo agrega a `unmatchedUsers`.
  - **Criterio de aceptación:** `pnpm test` pasa con un test de `"Kaku\nUnnamed New World pirate (Non-Canon) ≠"` → un solo usuario, `Kaku`.

- [x] **T11: Incluir a los personajes con Fruta del Diablo aunque no tengan recompensa**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeCharacters.js`, `src/scripts/scrap/scrapCharacters.js`, `test/characters-scrap.test.js`, `test/api.test.js` (si hace falta), `ReadMe.md`
  - **Problema (decisión del usuario):** usuarios importantes de frutas quedan fuera porque no tienen recompensa (Rob Lucci, Enel, Kuzan, Sengoku, Perona, Joy Boy...) y por eso sus frutas no se enlazan. Son 79 personajes del manga con `dfname` y sin `bounty`; el total pasa de 247 a ≈326.
  - **Especificación:**
    - `normalizeCharacter`: incluir al personaje si tiene `bounty` **o** `dfname` (además de debut en un capítulo y título sin `/`, como hoy).
    - Campo nuevo `HasBounty: boolean` (`true` si la infobox tiene `bounty`, aunque sea `Unknown`). Así `Bounty: null` se distingue: `HasBounty: true` = recompensa desconocida; `false` = sin recompensa.
    - Agregar `has_bounty boolean NOT NULL` a `characters` en `001_initial.js` (todavía no se aplicó en ninguna base), con su mapeo en `rows.js`.
    - `scrapCharacters.js`: el mensaje pasa a "manga characters with a bounty or a Devil Fruit"; la muestra del `--dry-run` incluye `rob-lucci` si existe.
    - README: actualizar el criterio de inclusión y documentar `HasBounty`.
  - **Fuera de alcance:** filtros nuevos en la API.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: personaje con fruta y sin recompensa → incluido con `HasBounty: false, Bounty: null`; con recompensa `Unknown` → `HasBounty: true, Bounty: null`; sin recompensa ni fruta → `null`.

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Fuente de frutas validada el 2026-12-04 (211 páginas, 156 del manga, 20 con usuarios anteriores). En esta iteración hay pasos que solo puede verificar el usuario (docker, migraciones, semilla, integración): el implementador no debe intentar levantar servicios ni correr scrapers contra la wiki.
- `[Claude]` (estado al cortarse la ronda, 2026-12-04): el implementador se quedó sin tokens sin marcar tareas. `pnpm test`: 85 pasan, 4 en `skip` (integración sin `TEST_DATABASE_URL`), 0 fallan. Revisión de lo que ya está en el árbol de trabajo:
  - **T1:** implementada (scraper, `SubType`, `Users` con `CharacterId` opcional, tests). Falta solo la auditoría.
  - **T2:** hecho `docker-compose.yml`, `pg`/`kysely`, `DATABASE_URL` y `connection.js`. **Falta:** `max: 10` y `statement_timeout: 5000` en el pool; `DATABASE_MIGRATION_URL` en config y `.env.example` (con la nota de `sslmode=require`); usuario `onepiece_app` en docker (`docker/postgres/init.sql`).
  - **T3:** tablas e índices hechos. **Falta:** `GRANT` a `onepiece_app` y `ALTER DEFAULT PRIVILEGES`; `migrate.js` debe usar `config.databaseMigrationUrl`.
  - **T4:** semilla en transacción con upsert, hecha. **Falta:** usar `config.databaseMigrationUrl`.
  - **T5:** repositorios de Postgres, selección en `server.js` y tests de integración hechos. **Falta:** el test de integración con el id `"x'; DROP TABLE chapters; --"`.
  - **T6:** sin empezar (`ReadMe.md` y `CLAUDE.md` sin cambios).
  - Al retomar: completar solo lo que dice **Falta**, sin rehacer lo existente, y marcar cada tarea al terminarla.
- `[Sonnet]` (ronda de reemplazo, 2026-12-04): completé lo marcado como **Falta** y T6.
  - **T2:** `src/db/connection.js` (pool `max: 10`, `statement_timeout: 5000`); `src/config/env.js` (`databaseMigrationUrl`: `DATABASE_MIGRATION_URL` con fallback a `DATABASE_URL`); `.env.example` (`DATABASE_URL`, `DATABASE_MIGRATION_URL`, `TEST_DATABASE_URL`, notas de producción: usuario sin DDL y `sslmode=require`); `docker/postgres/init.sql` (nuevo, crea `onepiece_app`, clave solo de desarrollo, documentada) y su montaje en `docker-compose.yml`.
  - **T3:** `src/db/migrations/001_initial.js` (`GRANT SELECT, INSERT, UPDATE, DELETE` sobre las tablas, `USAGE` en secuencias y `ALTER DEFAULT PRIVILEGES`; `down` revierte los privilegios por defecto y borra las tablas); `src/db/migrate.js` usa `config.databaseMigrationUrl`.
  - **T4:** `src/db/seed.js` usa `config.databaseMigrationUrl`.
  - **T5:** `test/postgres.integration.test.js` (test con `"x'; DROP TABLE chapters; --"` sobre personajes y capítulos: `undefined` y la tabla `chapters` sigue existiendo; se saltea sin `TEST_DATABASE_URL`).
  - **T6:** `ReadMe.md` (estructura con `src/db/`, variables, sección PostgreSQL con el orden de comandos, integración, `scrap:fruits`, nuevo formato de `DevilFruits` del personaje) y `CLAUDE.md` (comandos y referencia a `04-base-de-datos.md`).
  - **Tests:** `node --test`: 90 tests, 85 pasan, 0 fallan, 5 en skip (integración sin `TEST_DATABASE_URL`). `node --check` OK en los archivos de `src/db`, `env.js` y el test de integración. No pude verificar docker, migración ni integración (fuera de alcance).
  - **Desvíos/dudas:** (1) el `GRANT` va dentro de un bloque `DO $$ ... IF EXISTS (rol onepiece_app)` con SQL estático, para que la migración no falle si el rol no existe (p. ej. una base sin el init de docker). (2) `.env.example` propone `DATABASE_URL` con `onepiece_app` y `DATABASE_MIGRATION_URL` con `onepiece` (el spec original mostraba el usuario `onepiece` en `DATABASE_URL`); es lo coherente con el usuario limitado. (3) El init de docker solo corre al crear el volumen: con un volumen viejo hay que hacer `docker compose down -v`. (4) `init.sql` hace `GRANT CONNECT` y `USAGE` sobre `public`.
- `[Claude]` (auditoría de la iteración, 2026-12-04): `pnpm test` corrido por el auditor: 90 tests, 85 pasan, 5 en `skip`, 0 fallan. Revisado el trabajo de Antigravity (T1–T5 parcial) y de Sonnet (pendientes de T2–T5 y T6). Cumplen: solo query builder de Kysely (el `eb.ref("excluded.<col>")` de la semilla usa columnas del propio código, no datos externos), conversión de `bigint`/`numeric` a número, 409 por `23505`, pool con límites, URL de migración separada, usuario `onepiece_app`, test de inyección, frutas con `Users` y `CharacterId` opcional, documentación. Desvíos de Sonnet aceptados: `.env.example` con `DATABASE_URL` apuntando a `onepiece_app` (es lo correcto) y `init.sql` con `CONNECT`/`USAGE`. Con datos reales de la wiki (156 frutas, 177 usuarios, 96 enlazados a personajes) aparecieron: Gomu Gomu no Mi mal clasificada por el separador `<hr>` → T9; un usuario no canónico → T10. En la revisión del código: la semilla falla si un capítulo creado por `POST` reaparece con otro uuid → T7; permisos más amplios de lo necesario → T8.
- `[Sonnet]` (ronda 2 de reemplazo, 2026-12-04): implementé T7-T11.
  - **T7:** `src/db/seed.js` (`upsertRows` recibe columna de conflicto y columnas a conservar; capítulos con `ON CONFLICT (chapter)` sin actualizar `id`); `test/postgres.integration.test.js` (capítulo 9999 creado con `create()` y re-sembrado con otro `id`/`Text`; en `skip` sin base).
  - **T8:** `src/db/migrations/001_initial.js` (`GRANT` con lista explícita de las 6 tablas y `USAGE, SELECT` sobre `devil_fruit_users_id_seq`; sin `ALL TABLES` ni `DEFAULT PRIVILEGES`; `RAISE NOTICE` si falta el rol; `down` solo borra tablas, que arrastran sus permisos).
  - **T9:** `src/scripts/scrap/normalizeCharacters.js` (`htmlToText` trata `hr`, `p`, `div`, `li` como salto de línea); `src/scripts/scrap/normalizeDevilFruits.js` (`parseFruitType` usa la última línea; `parseFruitEnglishName` ya devolvía la primera línea al separar por salto); tests en `test/characters-scrap.test.js` y `test/devil-fruits-scrap.test.js` con los HTML reales.
  - **T10:** `normalizeDevilFruits.js` (descarta usuarios con nota `Non-Canon`, sin entrar a `unmatchedUsers`); test en `test/devil-fruits-scrap.test.js`.
  - **T11:** `normalizeCharacters.js` (incluye con `bounty` o `dfname`; campo `HasBounty`); `scrapCharacters.js` (mensaje, muestra con `rob-lucci`); `src/db/migrations/001_initial.js` (`has_bounty boolean NOT NULL`); `src/db/rows.js` (mapeo); tests en `test/characters-scrap.test.js` y `test/db-rows.test.js`; `ReadMe.md`. `test/api.test.js` no necesitó cambios.
  - **Tests:** `node --test`: 95 tests, 89 pasan, 0 fallan, 6 en skip (integración sin `TEST_DATABASE_URL`). `node --check` OK en todos los .js tocados.
  - **Desvíos/dudas:** (1) `characterToRow` usa `HasBounty ?? (Bounty != null)` para que un `data.json` anterior a este campo siembre `has_bounty` coherente. (2) Con T8 la migración ya no hace `RETURN`-less skip silencioso: usa `RETURN` tras el `NOTICE`. (3) La semilla/migración con `has_bounty` no se probó contra Postgres.
- `[Claude]` (auditoría final de la iteración, 2026-12-04): **Aprobada.** `pnpm test` corrido por el auditor: 95 tests, 89 pasan, 6 en `skip` (integración sin base), 0 fallan. T7–T11 cumplen sus criterios. Verificado con datos reales de la wiki: 326 personajes (recompensa o fruta), y el nuevo `htmlToText` solo cambia 3 campos de esos 326, sin fragmentos rotos; además corrige la recompensa de Buggy, que antes se pegaba en un solo número (`3,189,000,00015,000,000`). Desvíos de Sonnet aceptados: `HasBounty ?? (Bounty != null)` en `characterToRow` y la muestra "No bounty"/"Unknown" del dry-run. Pendiente del usuario: regenerar datos y probar contra Postgres (migración, semilla, integración).
