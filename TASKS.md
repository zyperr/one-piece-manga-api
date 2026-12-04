# Plan de Implementación — Personajes con recompensa

**Estado general:** `PENDIENTE` | **Última actualización:** 2026-12-04  
**Arquitecto:** Claude | **Implementador:** Antigravity

---

## 1. Contexto de esta iteración
> Las reglas permanentes (stack, capas, estilo, seguridad) están en `.agent/rules/` y en `CLAUDE.md`. Acá solo va lo específico de esta iteración.

- **Objetivo:** Agregar los personajes del manga que tienen recompensa (≈344) a `data/data.json` (clave `Characters`) y servirlos en `/api/characters`.
- **Fuente (ya validada por el arquitecto):** la wiki guarda cada infobox como JSON en `pageprops.infoboxes`. Se pide con la API oficial en lotes de 50, sin navegador:
  `https://onepiece.fandom.com/api.php?action=query&generator=embeddedin&geititle=Template:Char%20Box&geinamespace=0&geilimit=50&prop=pageprops&ppprop=infoboxes&format=json&formatversion=2`
  - Paginar con el objeto `continue` de la respuesta (se agrega tal cual a los parámetros del siguiente pedido) hasta que no venga. Son ≈51 pedidos.
  - `pageprops.infoboxes` es un **string** JSON: `[{ data: [nodos] }]`. Nodos: `{type:"data", data:{source, value}}` (campo) y `{type:"group", data:{value:[nodos]}}` (grupo, recorrer recursivamente). Los `value` son **HTML**.
- **Decisiones ya tomadas:**
  - Solo personajes con campo `bounty` **y** cuyo campo `first` contenga `Chapter <n>` (se excluyen películas y videojuegos).
  - Se **incluyen** los de recompensa `Unknown` (Dragon, Rayleigh, Sabo...) con `Bounty: null`.
  - Edad y altura: solo el valor actual. Recompensa: solo la actual.
  - El arco de debut **no se guarda**: se calcula al responder con `arcOfChapter` (`src/utils/arcs.js`), igual que el arco de los capítulos.
  - No se guardan imágenes de personajes.
- **Fuera de alcance de toda la iteración:** imágenes, personajes sin recompensa, historial de recompensas/edades/alturas, actores de voz, base de datos, cambios en chapters/volumes/arcs más allá de conectar el repositorio nuevo.

### Modelo que se guarda en `data/data.json` → `Characters`
```json
{
  "id": "monkey-d-luffy",
  "Name": "Monkey D. Luffy",
  "JapaneseName": "モンキー・D・ルフィ",
  "RomanizedName": "Monkī Dī Rufi",
  "Epithet": "Straw Hat Luffy",
  "Alias": ["Lucy", "Luffy-tarou"],
  "Bounty": 3000000000,
  "BountyAtLeast": false,
  "BountyStars": null,
  "Status": "Alive",
  "Age": 19,
  "Birthday": "May 5th",
  "HeightCm": 174,
  "Origin": "East Blue (Foosha Village)",
  "Affiliations": ["Straw Hat Pirates", "Four Emperors", "Dadan Family (former)"],
  "Occupations": ["Pirate Captain", "Emperor"],
  "DevilFruits": [{ "Name": "Gomu Gomu no Mi", "EnglishName": "Gum-Gum Fruit", "Meaning": "Rubber; Human; Nika", "Type": "Paramecia (Mythical Zoan)" }],
  "DebutChapter": 1,
  "DebutEpisode": 1
}
```
Obligatorios: `id`, `Name`, `Status`, `DebutChapter`. Todo lo demás puede ser `null` (listas vacías → `[]`).

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [ ] **T1: Normalización pura de personajes**
  - **Archivos a crear:** `src/scripts/scrap/normalizeCharacters.js`, `test/characters-scrap.test.js`
  - **Archivos de referencia (leer solo estos):** `src/scripts/scrap/normalizeArcs.js`, `test/arcs-scrap.test.js`
  - **Especificación:** funciones puras exportadas, sin DOM ni red (el código corre en Node):
    - `htmlToText(html)`: `<br>` → salto de línea; elimina `<sup class="reference">…</sup>`; quita etiquetas; decodifica entidades (`&amp;`, `&quot;`, `&#039;`, `&#91;`, `&#93;` y numéricas en general); quita marcas `[n]`; recorta espacios por línea; quita líneas vacías.
    - `infoboxFields(infoboxesJson)`: string JSON → objeto `{ source: htmlValue }` recorriendo grupos. String vacío o inválido → `{}`.
    - `parseBounty(text)`: toma la **primera línea** con monto. Ejemplos obligatorios en los tests:
      `"3,000,000,000\n1,500,000,000"` → `{ Bounty: 3000000000, BountyAtLeast: false, BountyStars: null }`;
      `"Unknown"` → `{ Bounty: null, BountyAtLeast: false, BountyStars: null }`;
      `"★★★★★\n(500,000,000)"` → `{ Bounty: 500000000, BountyAtLeast: false, BountyStars: 5 }`;
      `"At least ★\n(At least 100,000,000)"` → `{ Bounty: 100000000, BountyAtLeast: true, BountyStars: 1 }`;
      `"550,000,000\nAt least 100,000,000"` → `Bounty: 550000000, BountyAtLeast: false`;
      `"177,000,000 (Only Alive)"` → `Bounty: 177000000`.
    - `currentAge(text)`: primer entero de la **última línea**. `"7 (debut);\n17 (pre-timeskip);\n19 (post-timeskip)"` → `19`; `null`/sin número → `null`.
    - `currentHeight(text)`: número antes de `cm` en la **última línea**. `"174 cm (5'9\") (debut)\n176 cm (5'9\") (after timeskip)"` → `176`.
    - `parseDebut(text)`: `"Chapter 442; Episode 337"` → `{ chapter: 442, episode: 337 }`; `"Movie 2"` → `{ chapter: null, episode: null }`.
    - `splitList(text)`: separa por saltos de línea y `;`, recorta, descarta vacíos.
    - `cleanName(text)`: quita comillas y el paréntesis de lectura japonesa (el que contiene `?`). `"\"Straw Hat Luffy\" (麦わらのルフィ, Mugiwara no Rufi?)"` → `"Straw Hat Luffy"`.
    - `characterSlug(title)`: `"Monkey D. Luffy"` → `"monkey-d-luffy"` (mismo criterio que `arcSlug`, sin quitar sufijos).
    - `normalizeCharacter(title, fields)`: devuelve el modelo de la sección 1 o `null` si no tiene `bounty` o si `parseDebut` no da capítulo. Reglas: `Name` = `title`; `Epithet` = `cleanName` del primer elemento de `epithet`; `Alias` = `splitList(alias).map(cleanName)`; `Age` = `currentAge(age ?? age2)`; `DevilFruits` = uno por cada sufijo presente (`dfname`, `dfname2`…) con `Name`/`EnglishName`/`Meaning`/`Type` (saltos de línea → un espacio); sin fruta → `[]`.
    - `normalizeCharacters(pages)`: recibe `[{ title, pageprops }]`, devuelve `{ characters, skipped }` ordenados por `Name`; lanza error si hay dos `id` repetidos.
  - **Fuera de alcance:** I/O, red, escritura de archivos.
  - **Criterio de aceptación:** `pnpm test` pasa; cada ejemplo de esta tarea está en `test/characters-scrap.test.js`, más un test de `normalizeCharacter` con un personaje vivo con fruta, uno muerto (`age2`) y uno de película (`null`).

- [ ] **T2: Descarga y script `pnpm scrap:characters`**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/scripts/scrap/fetchCharacters.js`, `src/scripts/scrap/scrapCharacters.js`, `package.json` (script `scrap:characters`), `test/characters-scrap.test.js`
  - **Archivos de referencia:** `src/scripts/scrap/fetchWikiPage.js`, `src/scripts/scrap/fetchVolumesHtml.js` (`API_URL`, `USER_AGENT`), `src/scripts/scrap/scrapArcs.js`, `src/scripts/lib/dataDocument.js`
  - **Especificación:**
    - `fetchCharacterPages({ fetchImpl = fetch, pauseMs = 300 } = {})`: hace los pedidos de la sección 1 con `USER_AGENT`, sigue `continue`, devuelve todas las páginas `[{ title, pageprops }]`. Si la respuesta no es OK o no es JSON, lanza un error con el número de lote. Si la API devuelve `error`, lo propaga con su mensaje.
    - `scrapCharacters.js`: descarga, normaliza, `assertNotEmpty(characters, "characters")`, imprime total y omitidos, con `--dry-run` no guarda; si no, guarda `{ ...documento, Characters }` con `writeDocument`. Usa `runMain`. **No usa puppeteer.**
  - **Fuera de alcance:** ejecutar el script contra la wiki real (lo corre el usuario).
  - **Criterio de aceptación:** `pnpm test` pasa con un test de `fetchCharacterPages` que usa un `fetchImpl` falso de dos lotes (con `continue`) y verifica parámetros, User-Agent y unión de páginas; y otro que verifica el error ante HTML/403.

- [ ] **T3: Repositorio de personajes**
  - **Dependencia:** ninguna (puede hacerse en paralelo con T1).
  - **Archivos a crear/modificar:** `src/repositories/characters.repository.js`, `src/server.js`, `src/app.js` (solo recibir `charactersRepository`), helper `repositories()` de `test/api.test.js`
  - **Archivos de referencia:** `src/repositories/arcs.repository.js`, `src/repositories/jsonStore.js`
  - **Especificación:** `createCharactersRepository(store)` con `findAll()` (ordenados por `Name`) y `findById(id)`. Sin clave `Characters` → `[]` / `undefined`.
  - **Criterio de aceptación:** `pnpm test` pasa sin cambios en el resto de los tests.

- [ ] **T4: Endpoints `/api/characters`**
  - **Dependencia:** T3.
  - **Archivos a crear/modificar:** `src/schemas/characters.schema.js`, `src/services/characters.service.js`, `src/controllers/characters.controller.js`, `src/routes/characters.routes.js`, `src/routes/index.js`, `src/app.js`, `test/api.test.js`
  - **Archivos de referencia:** `src/schemas/arcs.schema.js`, `src/services/arcs.service.js`, `src/controllers/arcs.controller.js`, `src/routes/arcs.routes.js`, `src/utils/arcs.js`
  - **Especificación:**
    - `GET /api/characters`: paginación existente (`page`, `perPage` máx. 10) y filtros opcionales, todos combinables:
      `name` (contiene, sin distinguir mayúsculas, busca en `Name`, `Epithet` y `Alias`), `status` (igual, sin distinguir mayúsculas), `devilFruit` (`true`/`false`: tiene o no fruta), `affiliation` (contiene, sin distinguir mayúsculas), `sort` (`name` por defecto, `bounty` = mayor a menor con `null` al final).
      Respuesta: `{ characters, totalItems, pages, dataPerPage, currentPage }`. Sin resultados → 404 `"No items found"`.
    - `GET /api/characters/:id`: `id` con el mismo patrón que los arcos (400 si es inválido, 404 si no existe).
    - Cada personaje se devuelve con `DebutArc: { id, Arc, Saga }` calculado con `arcOfChapter(arcs, DebutChapter)`, o `null` si no hay arcos. El servicio recibe `arcsRepository` inyectado.
    - Agregar las tres URLs al mensaje de bienvenida de `src/routes/index.js`.
  - **Fuera de alcance:** endpoints de escritura (POST/PUT/DELETE) de personajes.
  - **Criterio de aceptación:** `pnpm test` pasa con tests nuevos en `test/api.test.js` para: listado y paginación; cada filtro; `sort=bounty` con un `Bounty: null` al final; `DebutArc` presente y `null` sin arcos; 400 por query inválida (`devilFruit=quizas`, `sort=edad`); 404 por id inexistente y por filtro sin resultados.

- [ ] **T5: Documentación**
  - **Dependencia:** T2 y T4.
  - **Archivos a modificar:** `ReadMe.md`
  - **Especificación:** sección del script `pnpm scrap:characters` (qué hace, `--dry-run`, criterio de inclusión) y sección `## Characters` con la tabla de parámetros, ejemplo de respuesta y explicación de `Bounty: null`, `BountyAtLeast`, `BountyStars` y `DebutArc`. Agregar `Characters` a la lista de lo que guarda `data/data.json`.
  - **Criterio de aceptación:** el README describe todos los parámetros de T4 con los mismos nombres.

---

## 3. Bitácora de Cambios y Auditoría
- `[Antigravity]`: *(El agente implementador anota acá qué archivos tocó y si encontró algún bloqueo).*
- `[Claude]`: Fuente validada el 2026-12-04 contra la API real: 2540 páginas con `Char Box` en 51 pedidos; 440 con recompensa, 344 del manga (26 de ellos con `Unknown`). No ejecutar el scraper contra la wiki: el usuario lo corre al final.
