# Plan de Implementación — Iteración: Endpoint e imágenes de Frutas del Diablo

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-04  
**Arquitecto:** Claude | **Implementador:** Antigravity (o subagente de reemplazo)

> La iteración anterior (PostgreSQL + frutas N:M) quedó aprobada y archivada en `.agent/history/2026-12-04-postgres-y-frutas.md`.

---

## 1. Contexto de esta iteración
> Reglas permanentes en `.agent/rules/` (incluida `04-base-de-datos.md`) y en `CLAUDE.md`.

- **Objetivo:** servir las Frutas del Diablo con su propio endpoint e imágenes propias en Cloudinary, y dejar clara la fuente de los datos y de las imágenes.
- **Decisiones ya tomadas (usuario + arquitecto):**
  - Endpoints `GET /api/devil-fruits` y `GET /api/devil-fruits/:id`. **Sin** `/random`: elegir al azar es responsabilidad del cliente (la API sirve para más usos que un juego).
  - Imágenes en **Cloudinary**, igual que las portadas: la base guarda la URL original y la API entrega `Image` reducida + `ImageOriginal`. Cálculo de capacidad (plan gratis: 25 créditos por mes; 1 crédito = 1 GB de almacenamiento, o 1 GB de ancho de banda, o 1000 transformaciones): ≈180 imágenes de frutas ocupan del orden de decenas de MB, muy por debajo del límite. El dry-run del script informa el tamaño total antes de subir nada; si el usuario decide no subirlas, el script con `--wiki-urls` guarda las URL de la wiki en lugar de subir.
  - Los filtros se aplican en el servicio (JavaScript), igual que en personajes: la base solo hace `SELECT` sin datos del usuario en SQL.
- **Fuente de las imágenes (validada por el arquitecto el 2026-12-04):** las 156 frutas del manga tienen imagen en su infobox (`pageprops.infoboxes`, nodo `type: "image"`). Cada imagen trae `name` (nombre del archivo, ej. `Gomu Gomu no Mi Infobox.png`), `url` y `caption`.
  - La imagen sin `caption` es la fruta. Algunas Zoan tienen además imágenes con `caption` (`Beast Form` 12, `Human-Beast Form` 10, `Object-Beast Form` 2): son formas de transformación del usuario.
- **Fuera de alcance:** autenticación, API keys, rate limit, `/random`, filtros por usuario en SQL, imágenes de personajes.

### Modelo nuevo de la fruta (se agrega a lo existente)
```json
{
  "Image": "https://res.cloudinary.com/<cloud>/image/upload/.../devil-fruits/gomu-gomu-no-mi.png",
  "Forms": [ { "Name": "Beast Form", "Image": "https://res.cloudinary.com/.../devil-fruits/ushi-ushi-no-mi-model-giraffe-beast-form.png" } ]
}
```
En la API: `Image` reducida e `ImageOriginal`; cada forma con `Image` reducida e `ImageOriginal`. Sin imagen → `Image: null`, sin `ImageOriginal`.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: El scraper de frutas guarda los archivos de imagen de la wiki**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeDevilFruits.js`, `src/scripts/scrap/normalizeCharacters.js` (exportar un helper si hace falta), `test/devil-fruits-scrap.test.js`
  - **Especificación:** `infoboxImages(infoboxesJson)` (pura, junto a `infoboxFields`) devuelve `[{ file, url, caption }]` recorriendo grupos. En la fruta se guardan `ImageFile` (archivo de la imagen sin `caption`, o la primera si todas tienen) y `FormFiles: [{ Name: caption, File }]` para las que tienen `caption`. No se guardan URL de la wiki en esta tarea.
  - **Criterio de aceptación:** `pnpm test` pasa con un test de una fruta con una imagen sin caption y otra con `Beast Form` y `Human-Beast Form`.

- [x] **T2: Script `pnpm images:fruits` (Cloudinary)**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/services/images.service.js`, `src/config/env.js`, `.env.example`, `src/scripts/fruitImages.js`, `package.json`, `test/fruit-images.test.js`
  - **Archivos de referencia:** `src/scripts/fetchMissingCovers.js`, `src/scripts/wikiCovers.js`, `src/services/images.service.js`
  - **Especificación:**
    - `images.service.js`: `uploadImage(source, { folder, publicId, overwrite })` genérico; `uploadVolumeCover` pasa a usarlo sin cambiar su comportamiento.
    - `config.cloudinary.fruitsFolder` desde `CLOUDINARY_FRUITS_FOLDER` (por defecto `one-piece-manga-api/devil-fruits`), documentado en `.env.example`.
    - El script lee `DevilFruits` de `data.json`, pide a la API de la wiki `prop=imageinfo&iiprop=url|size|mime` de los archivos (`File:<ImageFile>`, lotes de 50, reutilizando el patrón de `fetchCoverInfo`) y sube cada imagen con `publicId` = id de la fruta (formas: `<id>-<slug del caption>`). Guarda en cada fruta `Image` y `Forms: [{ Name, Image }]` con las URL de Cloudinary, con escritura atómica y guardado de progreso cada 20 frutas.
    - Flags: `--dry-run` (lista cuántas imágenes y el **tamaño total en MB**, no sube nada), `--replace` (vuelve a subir aunque ya tenga URL de Cloudinary), `--wiki-urls` (no sube: guarda las URL de la wiki). Por defecto solo procesa las frutas sin `Image`.
    - Pausa entre pedidos a la wiki, concurrencia máxima 3 para subidas, como el script de portadas.
  - **Fuera de alcance:** correr el script (lo corre el usuario).
  - **Criterio de aceptación:** `pnpm test` pasa con tests (sin red, `fetchImpl` y `uploadImage` falsos) de: dry-run suma tamaños y no sube; subida normal guarda `Image` y `Forms`; `--wiki-urls` guarda URL de la wiki; frutas ya subidas se saltean salvo `--replace`.

- [x] **T3: Columnas de imagen en la base**
  - **Dependencia:** T2.
  - **Archivos a crear/modificar:** `src/db/migrations/002_devil_fruit_images.js`, `src/db/rows.js`, `test/db-rows.test.js`
  - **Especificación:** migración **nueva** (la 001 ya está aplicada en la base del usuario): `devil_fruits.image text NULL`, `devil_fruits.forms jsonb NOT NULL DEFAULT '[]'`. `down` quita las dos columnas. Los permisos de `onepiece_app` sobre `devil_fruits` ya existen y alcanzan. `fruitToRow`/`rowToFruit` mapean `Image` y `Forms` (ida y vuelta en los tests). `ImageFile`/`FormFiles` **no** van a la base.
  - **Criterio de aceptación:** `pnpm test` pasa; `pnpm db:migrate` aplica 002 y `--down` la revierte (lo verifica el usuario).

- [x] **T4: Repositorio de frutas (JSON y Postgres)**
  - **Dependencia:** T3.
  - **Archivos a crear/modificar:** `src/repositories/devilFruits.repository.js`, `src/repositories/postgres/devilFruits.repository.js`, `src/server.js`, helper `repositories()` de `test/api.test.js`, `test/postgres.integration.test.js`
  - **Archivos de referencia:** `src/repositories/characters.repository.js`, `src/repositories/postgres/characters.repository.js`
  - **Especificación:** `findAll()` (ordenadas por `Name`) y `findById(id)`. Cada fruta: `{ id, Name, JapaneseName, EnglishName, Meaning, Type, SubType, DebutChapter, DebutEpisode, FruitDebutChapter, Image, Forms, Users: [{ Name, CharacterId, Current, Note }] }` con `Users` en su orden (`position`). Las dos implementaciones devuelven lo mismo (test de integración, en `skip` sin base). Solo query builder de Kysely.
  - **Criterio de aceptación:** `pnpm test` pasa.

- [x] **T5: Endpoints `/api/devil-fruits`**
  - **Dependencia:** T4.
  - **Archivos a crear/modificar:** `src/schemas/devilFruits.schema.js`, `src/services/devilFruits.service.js`, `src/controllers/devilFruits.controller.js`, `src/routes/devilFruits.routes.js`, `src/routes/index.js`, `src/app.js`, `src/utils/coverUrl.js`, `test/api.test.js`
  - **Archivos de referencia:** las capas de personajes (`characters.*`)
  - **Especificación:**
    - `GET /api/devil-fruits`: paginación existente y filtros opcionales combinables: `type` (`Paramecia|Zoan|Logia|Unknown`, sin distinguir mayúsculas), `subType` (texto, sin distinguir mayúsculas), `name` (contiene; busca en `Name`, `EnglishName`, `JapaneseName` y `Meaning`), `hasUser` (`true`/`false`: tiene algún usuario **actual**), `sort` (`name` por defecto, o `debut` = por `DebutChapter` ascendente). Sin resultados → 404 `"No items found"`. Valores inválidos → 400.
    - `GET /api/devil-fruits/:id`: id con el mismo patrón que personajes; 400 si es inválido, 404 si no existe.
    - Imágenes: en `coverUrl.js`, helper `withDeliveryImage(item, width)` (`Image` → reducida + `ImageOriginal`, solo para URL de Cloudinary) aplicado a la fruta y a cada forma. URL de la wiki se devuelven tal cual.
    - Agregar las dos URLs al mensaje de bienvenida.
  - **Fuera de alcance:** `/random`, endpoints de escritura.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: listado y paginación; cada filtro y una combinación; `sort=debut`; `hasUser=false`; imagen reducida + original y forma con imagen; 400 (`type=Fuego`, `hasUser=quizas`, `sort=edad`, id inválido); 404 (id inexistente y filtro sin resultados).

- [x] **T6: Documentación y atribución**
  - **Dependencia:** T1–T5.
  - **Archivos a modificar:** `ReadMe.md`, `CLAUDE.md` (Comandos)
  - **Especificación:**
    - Sección `## Devil Fruits` con parámetros, ejemplo de respuesta (Mera Mera: Sabo actual, Ace anterior) y explicación de `Users`, `CharacterId: null`, `Forms`, `Image`/`ImageOriginal`.
    - Comando `pnpm images:fruits` (flags y orden: `scrap:fruits` → `images:fruits` → `db:migrate` → `db:seed`).
    - Sección **`## Credits and sources`**: los datos de texto provienen de la [One Piece Wiki](https://onepiece.fandom.com) (Fandom), contenido bajo licencia CC BY-SA, obtenidos con su API oficial; las imágenes (portadas, frutas, capítulos) también se obtienen de la One Piece Wiki y son propiedad de Eiichiro Oda / Shueisha; aclarar que el proyecto no está afiliado a ninguno de ellos y es sin fines de lucro.
  - **Criterio de aceptación:** el README documenta todos los parámetros de T5 con los mismos nombres y contiene la sección de créditos.

- [x] **T7: `scrap:fruits` no debe borrar las imágenes ya subidas**
  - **Archivos a modificar:** `src/scripts/scrap/scrapDevilFruits.js` (y un helper puro nuevo, ej. `mergeFruitImages` en `normalizeDevilFruits.js`), `test/devil-fruits-scrap.test.js`, `ReadMe.md` (orden de comandos)
  - **Problema:** hoy `pnpm scrap:fruits` reescribe `DevilFruits` y pierde `Image` y `Forms`. Si después se corre `pnpm db:seed` sin `images:fruits`, el upsert pone `image = NULL` y `forms = []` en la base: las imágenes desaparecen de la API.
  - **Especificación:** `mergeFruitImages(newFruits, storedFruits)` (pura): para cada fruta nueva, si la guardada tiene el mismo `id` **y** el mismo `ImageFile`, conserva su `Image`; y conserva cada forma cuyo `Name` y `File` coinciden. Si el archivo cambió en la wiki, no conserva nada (hay que volver a subirla). `scrapDevilFruits.js` la aplica antes de guardar e informa cuántas imágenes conservó y cuántas quedan pendientes de `images:fruits`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: imagen conservada; archivo cambiado → sin `Image`; forma conservada y forma nueva sin imagen; fruta nueva sin imagen.

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Iteración planificada el 2026-12-04, **no iniciada**. Imágenes validadas en la wiki (156/156 frutas con imagen; 24 imágenes de formas en Zoan). El implementador no corre scrapers ni el script de imágenes, no sube nada a Cloudinary y no levanta servicios.
- `[Sonnet]` (implementación, 2026-12-07): T1: `normalizeCharacters.js` (nuevo `infoboxImages`), `normalizeDevilFruits.js` (`parseFruitImages`; cada fruta lleva `ImageFile` (null si no hay) y `FormFiles` (`[]`)), `test/devil-fruits-scrap.test.js` (el deepEqual de Mera Mera suma los dos campos nuevos). T2: `images.service.js` (`uploadImage` genérico, `uploadVolumeCover` lo usa igual que antes), `config/env.js`, `.env.example`, `package.json` (`images:fruits`), `src/scripts/fruitImages.js` (CLI), `src/scripts/fruitImagesCore.js` (lógica con `fetchImpl`/`uploadImage`/`save` inyectados), `test/fruit-images.test.js`. T3: `002_devil_fruit_images.js`, `db/rows.js` (`forms` se guarda con `JSON.stringify` porque `pg` mandaría un array JS como array de Postgres), `test/db-rows.test.js`. T4: repositorios JSON y Postgres de frutas, `server.js`, `test/api.test.js` (helper), `test/postgres.integration.test.js` (fixture con Image/Forms y test de paridad, en skip sin base), `test/devil-fruits-repository.test.js`. T5: schema, service, controller, routes, `routes/index.js`, `app.js`, `utils/coverUrl.js` (`withDeliveryImage`), tests en `test/api.test.js` (la fixture suma una fruta Zoan sin usuarios con URL de la wiki). T6: `ReadMe.md` (imágenes, `## Devil Fruits`, `## Credits and sources`), `CLAUDE.md` (una línea en Comandos). Tests: `node --test` -> tests 117, pass 110, fail 0, skipped 7. Desviaciones: (1) archivo extra `fruitImagesCore.js` para poder testear sin importar `cloudinary`; (2) la lista de frutas usa la clave `devilFruits` y el ancho de imagen reutiliza `coverWidth`; (3) la migración 002 y la paridad Postgres no se ejecutaron (sin base); (4) `scrap:fruits` reescribe `DevilFruits`, así que borra `Image`/`Forms` previos: hay que correr `images:fruits` después.
- `[Claude]` (auditoría, 2026-12-07): `pnpm test` corrido por el auditor: 117 tests, 110 pasan, 7 en `skip`, 0 fallan. T1–T6 cumplen sus criterios: capas e inyección correctas, Joi (`type` con lista fija), filtros en el servicio, solo query builder (el único `sql` de la 002 es el literal fijo `'[]'::jsonb`), `forms` serializado para `jsonb`, el caption vacío de la wiki se normaliza a `null` (los datos reales traen `""`), lógica del script testeable sin `cloudinary`, créditos en el README. Desvíos aceptados: `fruitImagesCore.js`, clave `devilFruits`, ancho de `coverWidth`, manejo de imágenes faltantes. El desvío 5 (que `scrap:fruits` borre las imágenes) es un riesgo real de perder datos en la base → T7.
- `[Sonnet]` (T7, 2026-12-07): `normalizeDevilFruits.js` (nuevo `mergeFruitImages` puro: conserva `Image` si coinciden `id` e `ImageFile`, y cada forma cuyo `Name` y `File` coinciden con `FormFiles` guardado), `scrapDevilFruits.js` (la aplica antes de guardar e informa conservadas/pendientes), `test/devil-fruits-scrap.test.js` (4 tests), `ReadMe.md` (nota y orden de comandos). Tests: `node --test` -> tests 121, pass 114, fail 0, skipped 7. Desviaciones: ninguna.
- `[Claude]` (auditoría final, 2026-12-07): **Aprobada.** `pnpm test` corrido por el auditor: 121 tests, 114 pasan, 7 en `skip`, 0 fallan. `mergeFruitImages` cumple T7 y `scrapDevilFruits.js` lee el documento sin `fallback`. Detalle conocido, sin tarea: si una fruta conserva su `Image` pero la wiki le agrega una forma nueva, `images:fruits` no la sube sola (solo procesa frutas sin `Image`); se resuelve con `--replace`. Pendiente del usuario: `scrap:fruits`, `images:fruits --dry-run`, `images:fruits`, `db:migrate` (002), `db:seed` y probar `/api/devil-fruits`.
