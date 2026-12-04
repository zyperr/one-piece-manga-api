# Plan de Implementación — Personajes con recompensa

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-04  
**Arquitecto:** Claude | **Implementador:** Antigravity

---

## 1. Contexto de esta iteración
> Las reglas permanentes (stack, capas, estilo, seguridad) están en `.agent/rules/` y en `CLAUDE.md`. Acá solo va lo específico de esta iteración.

- **Objetivo:** Agregar los personajes del manga que tienen recompensa (≈247) a `data/data.json` (clave `Characters`) y servirlos en `/api/characters`.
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

- [x] **T1: Normalización pura de personajes**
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

- [x] **T2: Descarga y script `pnpm scrap:characters`**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/scripts/scrap/fetchCharacters.js`, `src/scripts/scrap/scrapCharacters.js`, `package.json` (script `scrap:characters`), `test/characters-scrap.test.js`
  - **Archivos de referencia:** `src/scripts/scrap/fetchWikiPage.js`, `src/scripts/scrap/fetchVolumesHtml.js` (`API_URL`, `USER_AGENT`), `src/scripts/scrap/scrapArcs.js`, `src/scripts/lib/dataDocument.js`
  - **Especificación:**
    - `fetchCharacterPages({ fetchImpl = fetch, pauseMs = 300 } = {})`: hace los pedidos de la sección 1 con `USER_AGENT`, sigue `continue`, devuelve todas las páginas `[{ title, pageprops }]`. Si la respuesta no es OK o no es JSON, lanza un error con el número de lote. Si la API devuelve `error`, lo propaga con su mensaje.
    - `scrapCharacters.js`: descarga, normaliza, `assertNotEmpty(characters, "characters")`, imprime total y omitidos, con `--dry-run` no guarda; si no, guarda `{ ...documento, Characters }` con `writeDocument`. Usa `runMain`. **No usa puppeteer.**
  - **Fuera de alcance:** ejecutar el script contra la wiki real (lo corre el usuario).
  - **Criterio de aceptación:** `pnpm test` pasa con un test de `fetchCharacterPages` que usa un `fetchImpl` falso de dos lotes (con `continue`) y verifica parámetros, User-Agent y unión de páginas; y otro que verifica el error ante HTML/403.

- [x] **T3: Repositorio de personajes**
  - **Dependencia:** ninguna (puede hacerse en paralelo con T1).
  - **Archivos a crear/modificar:** `src/repositories/characters.repository.js`, `src/server.js`, `src/app.js` (solo recibir `charactersRepository`), helper `repositories()` de `test/api.test.js`
  - **Archivos de referencia:** `src/repositories/arcs.repository.js`, `src/repositories/jsonStore.js`
  - **Especificación:** `createCharactersRepository(store)` con `findAll()` (ordenados por `Name`) y `findById(id)`. Sin clave `Characters` → `[]` / `undefined`.
  - **Criterio de aceptación:** `pnpm test` pasa sin cambios en el resto de los tests.

- [x] **T4: Endpoints `/api/characters`**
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

- [x] **T5: Documentación**
  - **Dependencia:** T2 y T4.
  - **Archivos a modificar:** `ReadMe.md`
  - **Especificación:** sección del script `pnpm scrap:characters` (qué hace, `--dry-run`, criterio de inclusión) y sección `## Characters` con la tabla de parámetros, ejemplo de respuesta y explicación de `Bounty: null`, `BountyAtLeast`, `BountyStars` y `DebutArc`. Agregar `Characters` a la lista de lo que guarda `data/data.json`.
  - **Criterio de aceptación:** el README describe todos los parámetros de T4 con los mismos nombres.

- [x] **T6: Quitar la lectura japonesa de epítetos y alias (datos reales)**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeCharacters.js`, `test/characters-scrap.test.js`
  - **Problema:** en el HTML de `pageprops` la lectura japonesa **no** trae `?` (el ejemplo de T1 venía de otra vista de la wiki; error de la especificación). Hoy el epíteto de Luffy queda `"Straw Hat Luffy (麦わらのルフィ, Mugiwara no Rufi)"`, y en Gin el `;` dentro del paréntesis parte el epíteto en dos.
  - **Especificación:**
    - `cleanName`: quitar el paréntesis cuyo contenido **empieza con un carácter japonés** (kana o kanji: rangos `\u3040-\u30ff`, `\u3400-\u9fff`), respetando paréntesis anidados (ej.: `"Pirate King (海賊王, Kaizoku-Ō, King of the Pirates (English versions))"` → `"Pirate King"`). Mantener el caso con `?`.
    - `splitList`: no separar por `;` ni por salto de línea cuando están **dentro de paréntesis** (contar profundidad).
    - Agregar a los tests estos valores HTML **reales** (copiados tal cual de `pageprops`) y su resultado con `normalizeCharacter`/`cleanName`:
      - Luffy `epithet`: `Straw Hat Luffy<span style="font-weight: normal"> (<span class="t&#95;nihongo&#95;kanji" lang="ja">麦わらのルフィ</span><span class="t&#95;nihongo&#95;comma">,</span> <i><span class="t&#95;nihongo&#95;romaji">Mugiwara no Rufi</span></i><span class="t&#95;nihongo&#95;help"><sup><!--IWLINK'" 30--></sup></span>)</span><sup id="cite&#95;ref-Epithet&#95;10-0" class="reference"><a href="#cite_note-Epithet-10"><span class="cite-bracket">&#91;</span>10<span class="cite-bracket">&#93;</span></a></sup>` → `Epithet: "Straw Hat Luffy"`.
      - Gin `epithet`: `Gin the "Man-Demon"<span style="font-weight: normal"> (<span class="t&#95;nihongo&#95;kanji" lang="ja">鬼人のギン</span><span class="t&#95;nihongo&#95;comma">,</span> <i><span class="t&#95;nihongo&#95;romaji">Kijin no Gin</span></i><span class="t&#95;nihongo&#95;help"><sup><!--IWLINK'" 7--></sup></span>, 4Kids: "Diablo"; Funimation: "Cold-Hearted Demon")</span>` → `Epithet: "Gin the Man-Demon"`.
      - Luffy `alias`: `Lucy<span style="font-weight: normal"> (<span class="t&#95;nihongo&#95;kanji" lang="ja">ルーシー</span><span class="t&#95;nihongo&#95;comma">,</span> <i><span class="t&#95;nihongo&#95;romaji">Rūshī</span></i>)</span><br/><p>Luffy-tarou` → `Alias: ["Lucy", "Luffy-tarou"]`.
  - **Fuera de alcance:** cambiar el formato de otros campos.
  - **Criterio de aceptación:** `pnpm test` pasa con los tres casos reales anteriores.

- [x] **T7: El scraper de personajes no debe pisar un `data.json` dañado**
  - **Archivos a modificar:** `src/scripts/scrap/scrapCharacters.js`
  - **Problema:** usa `readDocument({ fallback: {} })`. Si `data/data.json` existe pero no se puede leer (JSON roto), guarda `{ Characters }` y se pierden `Chapters`, `Volumes` y `Arcs`.
  - **Especificación:** usar `readDocument()` sin `fallback` (igual que `scrapArcs.js`), y leer el documento **antes** de descargar, para fallar sin gastar pedidos. En `--dry-run`, imprimir además `Name | Epithet | Bounty` de 5 personajes, incluido `monkey-d-luffy` si existe, para revisar la limpieza a ojo.
  - **Criterio de aceptación:** `pnpm test` pasa; en el código no queda ningún `fallback` en este script.

- [x] **T8: Excluir las subpáginas de personajes**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeCharacters.js`, `test/characters-scrap.test.js`
  - **Problema:** las subpáginas (`Monkey D. Luffy/Personality`, `Franky/History`, `Sanji/Abilities and Powers`...) también usan `Char Box` y hoy se guardarían como personajes aparte (`monkey-d-luffy-personality`). Son 97 de los 344: el total real es **247** (26 con recompensa `Unknown`). Error de la validación del arquitecto.
  - **Especificación:** `normalizeCharacters` descarta las páginas cuyo título contiene `/` y las cuenta en `skipped`. `normalizeCharacter` no cambia.
  - **Criterio de aceptación:** `pnpm test` pasa con un test donde `Monkey D. Luffy` y `Monkey D. Luffy/History` (misma infobox) dan un solo personaje y la subpágina queda en `skipped`.

- [x] **T9: Lecturas japonesas que empiezan en caracteres latinos y notas de doblaje**
  - **Archivos a modificar:** `src/scripts/scrap/normalizeCharacters.js`, `test/characters-scrap.test.js`
  - **Problema (datos reales, después de T6):** quedan lecturas que no empiezan con kana/kanji y notas de traducción en epítetos y alias.
  - **Especificación:** en `stripReadingParens`, quitar el paréntesis si su contenido **contiene** (no solo empieza con) un carácter japonés de los rangos de T6, o si contiene `?`, o si contiene alguna de estas marcas de traducción (sin distinguir mayúsculas): `dub`, `English version`, `Funimation`, `4Kids`, `VIZ`, `Odex`, `BStation`, `Netflix`, `Official Translation`. El resto de paréntesis se conserva (`(former)`, `(as a pirate)`).
  - **Casos obligatorios (texto real) → resultado de `cleanName`:**
    - `Mr. Prince (Mr. プリンス, Misutā Purinsu)` → `Mr. Prince`
    - `Mr. 1 (Mr. 1（ミスター・ワン）, Misutā Wan)` → `Mr. 1`
    - `Master (M（マスター）, Masutā)` → `Master`
    - `One-Two Jango (as a pirate) (1・2のジャンゴ, Ichi Ni no Jango)` → `One-Two Jango (as a pirate)`
    - `Blackbeard (Black Beard in the edited dub)` → `Blackbeard`
    - `Arlong the Saw (English versions: Saw-Tooth Arlong)` → `Arlong the Saw`
    - `Big Mom (Funimation subs (formerly): Big Mam)` → `Big Mom`
    - `"First Son of the Sea" (海侠, Kaikyō?) (former)` → `First Son of the Sea (former)` (se mantiene)
  - **Criterio de aceptación:** `pnpm test` pasa con todos los casos anteriores.

---

## 3. Bitácora de Cambios y Auditoría
- `[Antigravity]`: Implementadas T1-T5. Archivos creados: `src/scripts/scrap/normalizeCharacters.js`, `src/scripts/scrap/fetchCharacters.js`, `src/scripts/scrap/scrapCharacters.js`, `src/repositories/characters.repository.js`, `src/schemas/characters.schema.js`, `src/services/characters.service.js`, `src/controllers/characters.controller.js`, `src/routes/characters.routes.js`, `test/characters-scrap.test.js`. Modificados: `package.json`, `src/server.js`, `src/app.js`, `src/routes/index.js`, `test/api.test.js`, `ReadMe.md`. Nota: en `src/routes/index.js` se agregaron las 2 rutas de personajes definidas en T4 (`GET /api/characters` y `GET /api/characters/:id`). Verificado con `pnpm test` (75 tests pasan).
- `[Claude]`: Fuente validada el 2026-12-04 contra la API real: 2540 páginas con `Char Box` en 51 pedidos; 440 con recompensa, 344 del manga (26 de ellos con `Unknown`). No ejecutar el scraper contra la wiki: el usuario lo corre al final.
- `[Claude]` (auditoría ronda 1, 2026-12-04): `pnpm test` corrido por el auditor: 75/75. T1–T5 cumplen sus criterios: capas e inyección correctas, Joi y `httpError` bien usados, guard clauses, sin dependencias nuevas, `.env` y `data/data.json` sin tocar, README completo. Contra los datos reales de la wiki (344 personajes, sin ids repetidos ni nombres no ASCII) aparecieron dos fallas, cargadas como T6 (lectura japonesa sin `?`, error de la especificación del arquitecto) y T7 (riesgo de perder datos con un `data.json` dañado). Pendiente de nueva ronda.
- `[Antigravity]` (ronda 2): Implementadas T6 y T7. En `src/scripts/scrap/normalizeCharacters.js` se actualizó `cleanName` (con conteo de paréntesis anidados para quitar lecturas con `?` o inicio en kana/kanji) y `splitList` (respetando profundidad de paréntesis para no cortar `;` ni saltos internos), agregando los casos reales de `pageprops` en `test/characters-scrap.test.js`. En `src/scripts/scrap/scrapCharacters.js` se quitó `fallback`, se lee `data.json` con `readDocument()` antes de descargar y se imprime la muestra de 5 personajes (`Name | Epithet | Bounty`) en `--dry-run`. Verificado con `pnpm test` (76 tests pasan).
- `[Claude]` (auditoría ronda 2, 2026-12-04): `pnpm test` 76/76. T6 y T7 cumplen sus criterios (paréntesis anidados bien manejados, `data.json` se lee antes de descargar y sin `fallback`). Al pasar `cleanName`/`splitList` sobre los epítetos y alias reales aparecieron: 97 subpáginas contadas como personajes (error de mi validación anterior: el total real es 247) → T8; y lecturas que empiezan con letras latinas más notas de doblaje → T9.
- `[Antigravity]` (ronda 3): Implementadas T8 y T9 en `src/scripts/scrap/normalizeCharacters.js` y `test/characters-scrap.test.js`. `normalizeCharacters` descarta títulos con `/` contándolos en `skipped`, y `stripReadingParens` elimina paréntesis que contengan kana/kanji, `?` o marcas de doblaje/traducción (`dub`, `English version`, `Funimation`, `4Kids`, `VIZ`, `Odex`, `BStation`, `Netflix`, `Official Translation`). Verificado con `pnpm test` (76 tests pasan).
- `[Claude]` (auditoría ronda 3, 2026-12-04): **Aprobada.** `pnpm test` 76/76 (los casos de T8 y T9 se agregaron dentro de tests existentes). Dry-run del usuario: 247 personajes. Sobre los datos reales: ningún epíteto ni alias con japonés, ninguno vacío; solo se borraron notas de doblaje y se conservaron `(former)`, `(as a pirate)` y `(self-proclaimed)`. Detalle menor conocido, sin tarea: un alias conserva `(PX-0, Pīekkusu Zero)` porque su lectura no tiene caracteres japoneses. Iteración cerrada.
