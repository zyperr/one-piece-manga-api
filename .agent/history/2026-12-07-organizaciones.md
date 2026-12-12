# Plan de Implementación — Iteración: Tripulaciones y Organizaciones

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-07  
**Arquitecto:** Claude | **Implementador:** Antigravity o `/implementar`

> Iteraciones anteriores archivadas en `.agent/history/`.

---

## 1. Contexto de esta iteración
> Reglas permanentes en `.agent/rules/` y `CLAUDE.md`.

- **Objetivo:** entidad `Organization` (tripulaciones y organizaciones), con líderes y miembros enlazados a los personajes, endpoints propios y filtro en personajes.
- **Decisiones del usuario:** una sola entidad con `Kind: "crew" | "organization"`; `/members` devuelve **todos** (actuales y anteriores, con `Current`); imágenes de grupos en Cloudinary **en la próxima iteración** (no en esta).
- **Fuente (validada por el arquitecto el 2026-12-07 contra la API real):** `pageprops.infoboxes` de las páginas que usan alguna de estas plantillas (mismo método que personajes y frutas, `fetchInfoboxPages`):
  - `Template:Crew Box` → `Kind: "crew"` (88 del manga).
  - `Template:Organization Box` → `Kind: "organization"` (90 del manga).
  - `Template:Simple Box` → `Kind: "organization"`, **solo** si la página pertenece a alguna de estas categorías: `Antagonist Groups`, `Former Groups`, `Pirate Groups`, `Marine Groups`, `World Government Groups`, `Underworld Groups` (≈10 del manga: Seven Warlords of the Sea, CP0, God's Army, Worst Generation, Germa 66, Jailer Beasts, Divine Soldiers, Centaur Patrol Unit, Bazooka Unit, Marine Headquarters). Simple Box también se usa para conceptos (Belly, Log Pose): sin la categoría, se descarta.
  - Las categorías se obtienen con `list=categorymembers` (`cmtype=page`, `cmlimit=500`, siguiendo `continue`) de las seis categorías de arriba. La de `Former Groups` también se usa para `Status` (ver abajo).
  - Del manga = campo `first` con `Chapter <n>`; títulos con `/` se descartan.
- **Los campos se leen por etiqueta, no por `source`:** en las tres plantillas hay campos genéricos (`extra1`, `extra2`...) cuyo significado está en `data.label` (puede traer HTML: quitarlo, y también el `:` final). Etiquetas reales observadas y a qué campo van (comparación sin distinguir mayúsculas):
  - **Líder** (`Leaders`, la etiqueta va a `Role`): `Captain`, `Leader`, `Leader(s)`, `Leaders`, `Chief`, `Boss`, `President`, `Supreme Commander`, `Fleet Admiral`, `Admiral`, `Governor-General`, `Matriarch`, `Patriarch`, `Princess`, `Bandmaster`.
  - `Affiliation`, `Affiliates` → `Affiliations`; `Occupation` → `Occupation`; `Status` → `Status`; `Total Bounty`, `Total Former Bounty` → recompensa total; `Main Ship`, `Ship` → `Ships`; `Residency` → `Residency`.
  - Cualquier otra etiqueta (`Meaning`, `Origin`, `Family Weapon`, `Main Members`, `Literal meaning`, `Transport`, `Allies`) se ignora.
- **Membresía:** la infobox de los grupos **no** lista miembros. Sale de `affiliation` de cada personaje de `data.json` (`Characters`): cada elemento (con `splitList`) se separa en nombre + notas entre paréntesis, se resuelve la redirección del nombre con la API (`action=query&redirects=1&titles=...`, lotes de 50; ej. `World Nobles` → `World Noble`) y se compara **exacto** con el título del grupo. Medido: 442 de 603 afiliaciones coinciden sin redirecciones. Las que no coinciden (lugares como `Wano Country`, barcos como `Baratie`) se ignoran: siguen en `Affiliations` del personaje como texto.
  - `Current = false` si alguna nota contiene `former`, `disbanded`, `defected`, `resigned`, `post mortem`, `deceased`, `retired`, `expelled` o `left` (sin distinguir mayúsculas); si no, `true`. Las notas se guardan tal cual en `Note` (ej. `undercover`, `Seraphim`, `former, temporary`).
- **Fuera de alcance:** imágenes de grupos, personajes sin recompensa ni fruta (no están en `Characters`), cambios en los scrapers existentes, búsqueda global.

### Modelo (`data.json` → `Organizations`)
```json
{
  "id": "seven-warlords-of-the-sea", "Name": "Seven Warlords of the Sea", "Kind": "organization",
  "JapaneseName": "王下七武海", "RomanizedName": "Ōka Shichibukai", "EnglishName": "Seven Warlords of the Sea",
  "DebutChapter": 49, "DebutEpisode": 23, "Status": "Disbanded",
  "Occupation": "Sanctioned Privateers", "Residency": null,
  "TotalBounty": 871000000, "TotalBountyAtLeast": true, "Ships": [],
  "Leaders": [],
  "Affiliations": [ { "Name": "World Government", "OrganizationId": "world-government", "Current": false } ],
  "Members": [ { "CharacterId": "crocodile", "Current": false, "Note": "former" } ]
}
```
- `EnglishName`: primera traducción (como en frutas). `TotalBounty`/`TotalBountyAtLeast`: reutilizar `parseBounty` (primer monto).
- `Status`: el del campo `Status` si existe; si no, `"Disbanded"` cuando la página está en `Former Groups`; si no, `null`.
- `Leaders: [{ Name, CharacterId, Role, Current }]` y `Affiliations: [{ Name, OrganizationId, Current }]`: se separan con `splitList`, notas a `Current` con la misma regla de membresía (ej. Marines: `Sakazuki (Current)` → `true`, `Sengoku (Former)` → `false`). `CharacterId`/`OrganizationId` por nombre exacto o `null`.
- `Members` ordenados: actuales primero, luego por `CharacterId`.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: Normalización pura de organizaciones**
  - **Archivos a crear:** `src/scripts/scrap/normalizeOrganizations.js`, `test/organizations-scrap.test.js`
  - **Archivos de referencia:** `src/scripts/scrap/normalizeDevilFruits.js`, `src/scripts/scrap/normalizeCharacters.js`
  - **Especificación:** funciones puras exportadas: `infoboxLabeledFields(infoboxesJson)` (→ `[{ source, label, value }]`, label limpio); `normalizeOrganization(title, kind, labeledFields, { formerGroups })`; `buildMemberships(organizations, characters, redirects)` (redirects = `Map` nombre → título); `normalizeOrganizations(pagesByKind, characters, { formerGroups, simpleBoxGroups, redirects })` → `{ organizations, skipped, unmatchedAffiliations }`. Reglas de la sección 1. Ids repetidos → error.
  - **Criterio de aceptación:** `pnpm test` pasa con casos reales: Straw Hat Pirates (`Captain` → líder Luffy, `TotalBounty` primer monto), Marines (`Leader(s)`/`Fleet Admiral` con `Current` y `Former`), Seven Warlords (Simple Box con `Former Groups` → `Disbanded`, recompensa "At least", afiliación `World Government (former)`), una Simple Box sin categoría de grupo → descartada, Germa 66 (`Affiliation: "Vinsmoke Family, Germa Kingdom"` queda como un solo elemento sin enlace), y membresía: `Crocodile` con `Seven Warlords of the Sea (former)` → `Current: false`; `World Nobles` resuelto por redirect; `Wano Country` ignorado.

- [x] **T2: Script `pnpm scrap:organizations`**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/scripts/scrap/fetchOrganizations.js`, `src/scripts/scrap/scrapOrganizations.js`, `package.json`, `test/organizations-scrap.test.js`
  - **Especificación:** descarga las tres plantillas con `fetchInfoboxPages`, las seis categorías con `categorymembers` y las redirecciones de los nombres de afiliación (todo con `fetchImpl` inyectable, `USER_AGENT`, pausa entre pedidos). Lee el documento sin `fallback`, exige `Characters` (si no: "run pnpm scrap:characters first"), normaliza, `assertNotEmpty`, imprime totales por `Kind`, miembros enlazados y cantidad de afiliaciones sin enlazar; `--dry-run` muestra Straw Hat Pirates, Marines y Seven Warlords of the Sea (líderes y cantidad de miembros actuales/anteriores) y no guarda; si no, guarda la clave `Organizations`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests sin red de `categorymembers` con `continue` y de la resolución de redirecciones por lotes.

- [x] **T3: Base de datos**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/db/migrations/003_organizations.js`, `src/db/rows.js`, `src/db/seed.js`, `test/db-rows.test.js`
  - **Especificación:** migración **nueva** (001 y 002 ya aplicadas): `organizations` (`id text PK`, `name text NOT NULL`, `kind text NOT NULL CHECK (kind IN ('crew','organization'))`, nombres, `debut_chapter int NOT NULL`, `debut_episode int`, `status`, `occupation`, `residency`, `total_bounty bigint`, `total_bounty_at_least boolean NOT NULL`, `ships jsonb NOT NULL DEFAULT '[]'`, `leaders jsonb NOT NULL DEFAULT '[]'`, `affiliations jsonb NOT NULL DEFAULT '[]'`) y `organization_members` (`organization_id` FK → organizations ON DELETE CASCADE, `character_id` FK → characters ON DELETE CASCADE, `is_current boolean NOT NULL`, `note text`, PK `(organization_id, character_id)`), índice en `organization_members(character_id)`. `GRANT SELECT, INSERT, UPDATE, DELETE` explícito a `onepiece_app` sobre las dos tablas (mismo bloque con `RAISE NOTICE` que la 001). Mapeos ida y vuelta en `rows.js` (`bigint` y `jsonb` como en las migraciones anteriores). Semilla: upsert de `organizations` y, por organización, borrar y reinsertar sus miembros en la misma transacción; un `CharacterId` inexistente se omite con aviso.
  - **Criterio de aceptación:** `pnpm test` pasa (ida y vuelta de `rows.js`); `db:migrate` y `--down` los verifica el usuario.

- [x] **T4: Repositorios y `Organizations` en personajes**
  - **Dependencia:** T3.
  - **Archivos a crear/modificar:** `src/repositories/organizations.repository.js`, `src/repositories/postgres/organizations.repository.js`, `src/repositories/characters.repository.js`, `src/repositories/postgres/characters.repository.js`, `src/server.js`, `test/api.test.js` (helper), `test/postgres.integration.test.js`
  - **Especificación:** `findAll()` (por `Name`) y `findById(id)`; cada organización con `MemberCount` y `CurrentMemberCount` (sin la lista `Members`). Personajes: campo nuevo `Organizations: [{ id, Name, Kind, Current }]` armado desde la membresía (actuales primero, luego por `Name`), en las dos implementaciones; `Affiliations` (texto) no cambia. Paridad JSON/Postgres en el test de integración (en `skip` sin base). Solo query builder.
  - **Criterio de aceptación:** `pnpm test` pasa.

- [x] **T5: Endpoints y filtro en personajes**
  - **Dependencia:** T4.
  - **Archivos a crear/modificar:** `src/schemas/organizations.schema.js`, `src/services/organizations.service.js`, `src/controllers/organizations.controller.js`, `src/routes/organizations.routes.js`, `src/routes/index.js`, `src/app.js`, `src/schemas/characters.schema.js`, `src/services/characters.service.js`, `test/api.test.js`
  - **Especificación:**
    - `GET /api/v1/organizations`: paginación, filtros `kind` (`crew`/`organization`), `name` (contiene; `Name`, `EnglishName`, `JapaneseName`), `status` (sin distinguir mayúsculas), `sort` = `name` (defecto) | `debut` | `members` (por `CurrentMemberCount` de mayor a menor). Sin resultados → 404 `No items found`.
    - `GET /api/v1/organizations/:id` (400 id inválido, 404 inexistente).
    - `GET /api/v1/organizations/:id/members`: reutiliza el servicio de personajes con el filtro `organization`; acepta paginación, `sort` de personajes y `current` (`true` = solo actuales; `false` = solo anteriores; ausente = todos). Organización inexistente → 404 `organization <id> not found`.
    - Personajes: filtro nuevo `organization=<id>` (404 propio si no existe, como `fruit`/`arc`), combinable con los demás.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de cada filtro, cada `sort`, `current=true/false`, los 404 y 400, y `organization` combinado con otro filtro de personajes.

- [x] **T6: Documentación**
  - **Dependencia:** T1–T5.
  - **Archivos a modificar:** `ReadMe.md`, `CLAUDE.md`
  - **Especificación:** sección `## Organizations` (crews y organizations, campos, ejemplo Seven Warlords con miembros anteriores), `scrap:organizations` y el orden de comandos (`scrap:characters` → `scrap:organizations` → `db:migrate` → `db:seed`), el filtro `organization` y el campo `Organizations` de personajes.
  - **Criterio de aceptación:** el README documenta todos los parámetros con los mismos nombres.

- [x] **T7: Ajustar la regla de miembros actuales/anteriores con las notas reales**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeOrganizations.js`, `test/organizations-scrap.test.js`
  - **Problema (auditoría con las 53 notas distintas que aparecen en las afiliaciones reales):**
    - Quedan como **actuales** notas que significan que ya no pertenece: `Dissolved`, `revoked`.
    - Se guardan membresías que no son del manga: notas `Non-Canon`, `filler, temporary`, `movie, former`.
    - Con coincidencia por subcadena, `formerly 153rd Branch` queda como anterior, pero describe una sub-unidad anterior dentro del mismo grupo (el personaje sigue siendo Marine).
  - **Especificación:**
    - Regla de anterior con **palabra completa** y sin distinguir mayúsculas: `\b(former|disbanded|dissolved|defected|resigned|post mortem|deceased|retired|expelled|revoked|left)\b` (`semi-retired` sigue contando como anterior; `formerly` ya no). Aplica igual a miembros, líderes y afiliaciones.
    - Descartar la membresía (y líderes/afiliaciones con esas notas) si alguna nota contiene la palabra `non-canon`, `filler` o `movie`.
  - **Criterio de aceptación:** `pnpm test` pasa con casos: `Dissolved` → anterior; `revoked` → anterior; `semi-retired` → anterior; `formerly 153rd Branch` → actual; `undercover, former` → anterior; `undercover` → actual; `Non-Canon` y `movie, former` y `filler, temporary` → descartadas.

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Fuente validada el 2026-12-07 (Crew Box 88, Organization Box 90, Simple Box con categoría de grupo ≈10; 442/603 afiliaciones coinciden). El implementador no corre el scraper contra la wiki, no levanta servicios y no hace commits.
- `[Sonnet]` (implementación, 2026-12-07): T1 `src/scripts/scrap/normalizeOrganizations.js` + `test/organizations-scrap.test.js` (infobox por etiqueta, `parseMemberEntry`, `normalizeOrganization`, `affiliationNames`, `buildMemberships`, `normalizeOrganizations`; `pagesByKind` = `{ crew, organization, simpleBox }`; `buildMemberships` devuelve `{ organizations, unmatched }`). T2 `fetchOrganizations.js` (`fetchCategoryMembers`, `fetchRedirects`, `fetchOrganizationSources`), `scrapOrganizations.js`, script `scrap:organizations` en `package.json`, tests sin red. T3 `src/db/migrations/003_organizations.js` (con grants), `rows.js` (`organizationToRow`, `rowToOrganization`, `organizationMemberToRow`, `rowToOrganizationMember`), `seed.js`, `test/db-rows.test.js`. T4 repositorios JSON y Postgres de organizaciones (con `MemberCount`/`CurrentMemberCount`), `Organizations` en los dos repositorios de personajes, `src/server.js`, `test/api.test.js` (helper y datos), `test/postgres.integration.test.js`. T5 `organizations.schema.js`, `.service.js`, `.controller.js`, `.routes.js`, `routes/index.js` (también la lista de URLs de `/`), `app.js`, filtro `organization` en `characters.schema.js` y `characters.service.js`, tests en `test/api.test.js`. T6 `ReadMe.md` y `CLAUDE.md`. Verificación: `node --test` -> `# tests 168`, `# pass 158`, `# fail 0`, `# skipped 10` (los 10 son los de integración con Postgres, sin `TEST_DATABASE_URL`); `node --check` OK en todos los .js nuevos o cambiados. Desviaciones: (1) `organizationMembersQuerySchema` está en `characters.schema.js` (no en `organizations.schema.js`) para evitar un import circular, igual que `arcCharactersQuerySchema`; el filtro `current` solo lo acepta `/organizations/:id/members`, no `/characters`. (2) Los nombres (`JapaneseName`, `RomanizedName`, `EnglishName`) y `first` se leen por `source` (`jname`, `rname`, `ename`, `first`), no por etiqueta: no pude comprobar que Crew Box, Organization Box y Simple Box usen esos `source` (no se corrió nada contra la wiki), el arquitecto debe verlo en el primer dry-run. (3) `scrapOrganizations.js` pide redirecciones solo para los nombres de afiliación que no son título de una página con infobox de las tres plantillas (menos pedidos). (4) Una persona repetida en un mismo grupo conserva la primera entrada; un mismo líder bajo dos etiquetas conserva la primera. (5) `Current` usa coincidencia por subcadena (`left` también coincide dentro de otra palabra), como indica la especificación. Sin verificar: migración, seed, repositorio Postgres y test de integración (no hay base disponible); la consulta de conteos con `filterWhere` solo se comprobó compilando el SQL.
- `[Claude]` (auditoría, 2026-12-07): `pnpm test` corrido por el auditor: 168 tests, 158 pasan, 10 en `skip`, 0 fallan. Revisado: capas, Joi, `CHECK` de `kind` y defaults `jsonb` con SQL fijo, grants explícitos, conteos de miembros con `count(...) filter` agrupados por `organization_id`, `Organizations` en ambas implementaciones de personajes, filtro `organization` con 404 propio. Desvíos aceptados: schema de `/members` en `characters.schema.js`, redirecciones solo para nombres que no son títulos, deduplicación de miembros y líderes, ejemplos del README marcados como ilustrativos. Validado con las 53 notas reales de afiliación: `left` no da falsos positivos, pero hay notas mal clasificadas y membresías no canónicas → T7. Pendiente del usuario tras T7: primer `scrap:organizations --dry-run` (verificar campos `first`/`jname`/`rname`/`ename` por `source`, desvío 2), `db:migrate` (003) y `db:seed`.
- `[Sonnet]` (T7, 2026-12-07): `src/scripts/scrap/normalizeOrganizations.js` (`FORMER_NOTE` por palabra completa con `dissolved` y `revoked`; nuevo `DISCARDED_NOTE` para `non-canon|filler|movie`; `parseMemberEntry` devuelve `null` para entradas descartadas y `parseList`, `affiliationNames` y `buildMemberships` las omiten, por lo que miembros, lideres y afiliaciones quedan cubiertos) y `test/organizations-scrap.test.js` (casos de la especificacion; se amplio la lista de notas anteriores del test existente de `parseMemberEntry`, sin cambiar expectativas previas). Verificacion: `node --test` -> `# tests 170`, `# pass 160`, `# fail 0`, `# skipped 10`; `node --check` OK en ambos archivos.
- `[Claude]` (auditoría final, 2026-12-07): **Aprobada.** `pnpm test` corrido por el auditor: 170 tests, 160 pasan, 10 en `skip`, 0 fallan. Verificada la regla de T7 ejecutando `parseMemberEntry` con las notas reales problemáticas: `formerly 153rd Branch` → actual, `Dissolved`/`revoked`/`semi-retired` → anterior, `Non-Canon`/`movie, former`/`filler, temporary` → descartadas, `Lefty` ya no coincide con `left`. Pendiente del usuario: `scrap:organizations --dry-run` y luego sin `--dry-run`, `db:migrate` (003), `db:seed`, y probar los endpoints.
