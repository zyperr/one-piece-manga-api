# Plan de Implementación — Iteración: imágenes de Tripulaciones y Organizaciones

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-08  
**Arquitecto:** Claude | **Implementador:** Antigravity o `/implementar`

> Iteraciones anteriores archivadas en `.agent/history/`.

---

## 1. Contexto de esta iteración
> Reglas permanentes en `.agent/rules/` y `CLAUDE.md`.

- **Objetivo:** imagen de cada grupo en Cloudinary, servida como `Image` reducida + `ImageOriginal`, reutilizando (y generalizando) lo hecho para las frutas.
- **Fuente (validada por el arquitecto el 2026-12-08):** las infoboxes de las 188 organizaciones del manga tienen nodos `type: "image"` (los mismos que lee `infoboxImages` en `normalizeCharacters.js`). **Atención:** una página puede tener **varias infoboxes** (Straw Hat Pirates tiene 2 y la primera es solo un encabezado): las imágenes se leen de **todas**, como ya hace `infoboxImages`.
  - 158 grupos con 1 imagen real, 4 con 2, y **16 con solo el marcador `NoPicAvailable.png`** (ej. Acumate Pirates, Yes Pirates): ese archivo es "sin imagen" y **no** se sube.
  - Las imágenes son de tipos distintos (Jolly Roger 60, imagen de infobox 84, retrato del grupo 8, otras 14): por eso el campo se llama `Image` y no `Flag`.
  - Grupos con 2 imágenes (todas con `caption`): Foxy Pirates (`Current Jolly Roger` / `Former Jolly Roger`), Five Elders (`Current` / `Previous`), Straw Hat Grand Fleet (`Crews 1-3` / `Crews 4-7`), Isshi-100 (`Isshi-100` / `Isshi 20`).
- **Decisiones ya tomadas (usuario + arquitecto):**
  - `Image` = la imagen cuyo `caption` contiene la palabra `current` (sin distinguir mayúsculas); si ninguna, la primera. Las demás van a `OtherImages: [{ Caption, Image }]`.
  - Se conservan las imágenes ya subidas al volver a correr `scrap:organizations` (mismo criterio que `mergeFruitImages`).
  - Cloudinary: carpeta propia, `public_id` = id del grupo (otras imágenes: `<id>-<slug del caption>`). ≈166 imágenes; entran en el plan gratuito.
- **Fuera de alcance:** imágenes de personajes, búsqueda global, autenticación.

### Modelo (se agrega a cada organización)
En `data.json` (scraper): `ImageFile`, `OtherImageFiles: [{ Caption, File }]`. Después de `images:organizations`: `Image`, `OtherImages: [{ Caption, Image }]`. En la API: `Image` reducida + `ImageOriginal`; cada otra imagen con `Image` reducida + `ImageOriginal`. Sin imagen → `Image: null` y `OtherImages: []`.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: El scraper de organizaciones guarda los archivos de imagen**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeOrganizations.js`, `src/scripts/scrap/scrapOrganizations.js`, `test/organizations-scrap.test.js`
  - **Archivos de referencia:** `src/scripts/scrap/normalizeDevilFruits.js` (`parseFruitImages`, `mergeFruitImages`), `infoboxImages` en `normalizeCharacters.js`
  - **Especificación:**
    - `parseOrganizationImages(images)` (pura): descarta los archivos `NoPicAvailable` (sin distinguir mayúsculas, cualquier extensión); elige `ImageFile` con la regla de `current` o la primera; el resto a `OtherImageFiles: [{ Caption, File }]` (caption vacío → `null`).
    - `normalizeOrganization` agrega `ImageFile` y `OtherImageFiles` leyendo las imágenes de **todas** las infoboxes de la página.
    - `mergeOrganizationImages(newOrgs, storedOrgs)` (pura, mismo criterio que `mergeFruitImages`): conserva `Image` si `id` e `ImageFile` coinciden, y cada `OtherImages` cuyo `Caption` y archivo coinciden. `scrapOrganizations.js` la aplica antes de guardar e informa conservadas y pendientes.
  - **Criterio de aceptación:** `pnpm test` pasa con casos: una imagen sin caption; Foxy Pirates (`Current Jolly Roger` elegida aunque venga segunda); Straw Hat Grand Fleet (ninguna dice current → la primera); solo `NoPicAvailable.png` → `ImageFile: null`; página con 2 infoboxes donde la primera no tiene imagen; y los casos de conservación (igual que T7 de frutas).

- [x] **T2: Script de imágenes genérico y `pnpm images:organizations`**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/scripts/fruitImagesCore.js` → generalizar en `src/scripts/images/collectionImagesCore.js`, `src/scripts/fruitImages.js`, `src/scripts/organizationImages.js` (nuevo), `src/config/env.js`, `.env.example`, `package.json`, `test/fruit-images.test.js`, `test/organization-images.test.js` (nuevo)
  - **Especificación:**
    - Extraer la lógica de `fruitImagesCore.js` a una función genérica `processCollectionImages(items, { mainFile, otherFiles, setResult, publicIdFor, folder, fetchImpl, uploadImage, save, dryRun, replace, wikiUrls })` (o similar, con nombres claros), que sirva para frutas (formas) y organizaciones (otras imágenes). `fruitImages.js` pasa a usarla **sin cambiar su comportamiento**: los tests de frutas existentes deben pasar sin modificarse (si alguno necesita cambiar, justificarlo en la bitácora). Mantener `parseFruitImageArgs` (o un `parseImageArgs` común reexportado con ese nombre).
    - `config.cloudinary.organizationsFolder` desde `CLOUDINARY_ORGANIZATIONS_FOLDER` (por defecto `one-piece-manga-api/organizations`), documentado en `.env.example`.
    - `organizationImages.js` (`pnpm images:organizations`): mismos flags que frutas (`--dry-run` con total en MB, `--replace`, `--wiki-urls`), guarda `Image` y `OtherImages` en `Organizations`, progreso cada 20, solo procesa los grupos sin `Image` salvo `--replace`.
  - **Fuera de alcance:** correr los scripts.
  - **Criterio de aceptación:** `pnpm test` pasa: tests de frutas sin cambios y tests nuevos de organizaciones (sin red, dependencias falsas): dry-run suma tamaños y no sube; subida guarda `Image` y `OtherImages`; `--wiki-urls`; grupos ya subidos se saltean salvo `--replace`; grupo con `ImageFile: null` se saltea.

- [x] **T3: Base de datos**
  - **Dependencia:** T2.
  - **Archivos a crear/modificar:** `src/db/migrations/004_organization_images.js`, `src/db/rows.js`, `test/db-rows.test.js`
  - **Especificación:** migración **nueva** (001–003 ya aplicadas): `organizations.image text NULL`, `organizations.other_images jsonb NOT NULL DEFAULT '[]'`; `down` las quita. Mapeo ida y vuelta (`jsonb` como en las anteriores). `ImageFile`/`OtherImageFiles` **no** van a la base.
  - **Criterio de aceptación:** `pnpm test` pasa; `db:migrate` y `--down` los verifica el usuario.

- [x] **T4: Repositorios y API**
  - **Dependencia:** T3.
  - **Archivos a modificar:** `src/repositories/organizations.repository.js`, `src/repositories/postgres/organizations.repository.js`, `src/services/organizations.service.js`, `src/utils/coverUrl.js` (si hace falta), `test/api.test.js`, `test/postgres.integration.test.js`
  - **Especificación:** las dos implementaciones devuelven `Image` y `OtherImages`; el servicio aplica `withDeliveryImage` a la organización y a cada elemento de `OtherImages` (con `coverWidth`). URL que no son de Cloudinary se devuelven tal cual. Sin cambios en filtros ni rutas.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: imagen reducida + original; otra imagen reducida + original; grupo sin imagen (`Image: null`, sin `ImageOriginal`, `OtherImages: []`); URL de la wiki sin tocar; paridad JSON/Postgres (en `skip` sin base).

- [x] **T5: Documentación**
  - **Dependencia:** T1–T4.
  - **Archivos a modificar:** `ReadMe.md`, `CLAUDE.md`
  - **Especificación:** `pnpm images:organizations` (flags y orden: `scrap:organizations` → `images:organizations` → `db:migrate` → `db:seed`), campos `Image`/`ImageOriginal`/`OtherImages` en la sección de organizaciones (qué representa la imagen y por qué no se llama `Flag`), y `CLOUDINARY_ORGANIZATIONS_FOLDER`. La sección de créditos ya cubre las imágenes de la wiki: mencionar que incluye las de los grupos.
  - **Criterio de aceptación:** el README documenta el comando y los campos nuevos con los mismos nombres.

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Fuente validada el 2026-12-08 (188 grupos; 158 con 1 imagen, 4 con 2, 16 solo con `NoPicAvailable`; Straw Hat Pirates con 2 infoboxes). El implementador no corre scripts contra la wiki ni Cloudinary, no levanta servicios y no hace commits.
- `[Sonnet]` (implementación, 2026-12-08): T1: `normalizeOrganizations.js` (`parseOrganizationImages`, `mergeOrganizationImages`; `normalizeOrganization` recibe `images` con las de todas las infoboxes vía `infoboxImages`; `ImageFile`/`OtherImageFiles`; dedupe por archivo), `scrapOrganizations.js` (aplica el merge e informa conservadas/pendientes), `test/organizations-scrap.test.js` (el deepEqual de Straw Hat Pirates suma `ImageFile: null` y `OtherImageFiles: []`; casos nuevos de imágenes y merge). T2: nuevo `src/scripts/images/collectionImagesCore.js` (`processCollectionImages`, `fetchFileInfo`, `parseImageArgs`), `src/scripts/fruitImagesCore.js` queda como adaptador de frutas + reexporta `fetchFileInfo` y `parseFruitImageArgs` (`test/fruit-images.test.js` sin cambios), nuevo `src/scripts/images/organizationImagesCore.js` (adaptador sin `cloudinary`), `src/scripts/organizationImages.js`, `env.js` (`organizationsFolder`), `.env.example`, `package.json` (`images:organizations`), `test/organization-images.test.js`. T3: `004_organization_images.js`, `db/rows.js`, `test/db-rows.test.js`. T4: repositorios JSON y Postgres (este último solo con `rowToOrganization`), `organizations.service.js` (`present` con `withDeliveryImage`), `test/api.test.js`, `test/postgres.integration.test.js`. T5: `ReadMe.md`, `CLAUDE.md`. Tests: `node --test` -> 190, 180, 0, 10. Desviaciones: (1) archivos extra `src/scripts/images/uploadFromUrl.js` (el fallback de descarga que estaba en `fruitImages.js`, compartido ahora por las dos CLI) y `organizationImagesCore.js`; `fruitImages.js` usa el adaptador `processFruitImages` (que delega en la función genérica) en vez de llamarla directo, para mantener los tests de frutas intactos. (2) Se tocó `src/app.js` (una línea: `imageWidth: coverWidth` al servicio de organizaciones), fuera de la lista, porque sin eso `COVER_WIDTH` no se aplicaba. (3) El nombre público de una otra imagen sin caption es `<id>-image-<n>` (no ocurre en los datos validados). (4) Ni los scripts ni la migración 004 ni la paridad Postgres se ejecutaron (sin base ni red).
- `[Claude]` (auditoría, 2026-12-08): **Aprobada.** `pnpm test` corrido por el auditor: 190 tests, 180 pasan, 10 en `skip`, 0 fallan. `test/fruit-images.test.js` sin ningún cambio (la generalización no alteró el comportamiento de frutas). Regla de imagen ejecutada con los casos reales: Foxy Pirates y Five Elders eligen la `Current` aunque no venga primera, Isshi-100 toma la primera, `NoPicAvailable.png` → sin imagen. Migración 004 con SQL fijo. Desvíos aceptados: `uploadFromUrl.js` compartido, `imageWidth` en `app.js` (necesario para `COVER_WIDTH`), deduplicación de archivos repetidos entre infoboxes. Pendiente del usuario: `scrap:organizations`, `images:organizations --dry-run` y luego sin flag, `db:migrate` (004), `db:seed`.
