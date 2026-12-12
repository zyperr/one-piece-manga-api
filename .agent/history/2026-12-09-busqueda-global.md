# Plan de Implementación — Iteración: búsqueda global

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-09  
**Arquitecto:** Claude | **Implementador:** Antigravity o `/implementar`

> Iteraciones anteriores archivadas en `.agent/history/`.

---

## 1. Contexto de esta iteración
> Reglas permanentes en `.agent/rules/` y `CLAUDE.md`.

- **Objetivo:** `GET /api/v1/search?q=<texto>` busca en todas las entidades a la vez y devuelve resultados livianos agrupados por tipo, con un enlace a la entidad completa.
- **Decisiones ya tomadas (usuario + arquitecto):**
  - La búsqueda se hace en memoria en un servicio nuevo, leyendo los repositorios existentes (`findAll`). **Sin SQL nuevo** (≈2000 entidades).
  - Tolerancia a errores de tipeo **solo** cuando la búsqueda normal no encuentra nada en ningún tipo; la respuesta lo indica con `"fuzzy": true`.
  - No se buscan los textos de afiliación ni se agregan entidades relacionadas (descartado por el usuario).
  - Sin resultados → **200** con listas vacías (una búsqueda vacía no es un error), no 404.
- **Campos donde se busca por tipo:**
  | Tipo (`types`) | Clave en la respuesta | Campos | `Name` del resultado | `url` |
  | :-- | :-- | :-- | :-- | :-- |
  | `characters` | `characters` | `Name`, `Epithet`, `Alias[]`, `JapaneseName`, `RomanizedName` | `Name` | `/api/v1/characters/<id>` |
  | `devil-fruits` | `devilFruits` | `Name`, `EnglishName`, `JapaneseName`, `Meaning` | `Name` | `/api/v1/devil-fruits/<id>` |
  | `organizations` | `organizations` | `Name`, `EnglishName`, `JapaneseName`, `RomanizedName` | `Name` | `/api/v1/organizations/<id>` |
  | `arcs` | `arcs` | `Arc`, `Saga` | `Arc` | `/api/v1/arcs/<id>` |
  | `chapters` | `chapters` | `Text`, `TextRomaji`, `TextJapanese` | `Text` | `/api/v1/chapters/<id>` |
  | `volumes` | `volumes` | `Japan.Title`, `US.Title` | `US.Title` o `Japan.Title` | `/api/v1/volumes/<Volume>` |
- **Fuera de alcance:** búsqueda en SQL o índices de texto, sugerencias/autocompletado, búsqueda en resúmenes, OpenAPI.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: Normalización y puntaje (funciones puras)**
  - **Archivos a crear:** `src/utils/search.js`, `test/search.test.js`
  - **Especificación:**
    - `normalizeText(text)`: `NFD` + quitar marcas diacríticas, minúsculas, todo lo que no sea letra o número Unicode (`\p{L}\p{N}`) pasa a espacio, espacios colapsados y recortados. Ej.: `"Ōka Shichibukai"` → `"oka shichibukai"`; `"Monkey D. Luffy"` → `"monkey d luffy"`; `"Mr. 1"` → `"mr 1"`; los caracteres japoneses se conservan.
    - `matchScore(query, value)` (ambos normalizados): `0` igual; `1` el valor empieza con la consulta; `2` alguna palabra del valor empieza con la consulta; `3` lo contiene en otra posición; `null` si no coincide.
    - `fuzzyDistance(query, value)`: distancia de edición (Levenshtein) entre la consulta y la mejor ventana de **palabras consecutivas** del valor con la misma cantidad de palabras que la consulta. Distancia permitida: consultas de menos de 4 caracteres → sin búsqueda difusa; de 4 a 7 → 1; de 8 o más → 2. Devuelve la distancia o `null` si supera lo permitido.
  - **Criterio de aceptación:** `pnpm test` pasa con los ejemplos de arriba, `matchScore` en los cuatro niveles, y difusa: `"lufy"` vs `"monkey d luffy"` → 1; `"zorro"` vs `"roronoa zoro"` → 1; `"aec"` → `null` (muy corta); `"shichibukai"` con dos errores → 2.

- [x] **T2: Servicio y endpoint `GET /api/v1/search`**
  - **Dependencia:** T1.
  - **Archivos a crear/modificar:** `src/schemas/search.schema.js`, `src/services/search.service.js`, `src/controllers/search.controller.js`, `src/routes/search.routes.js`, `src/routes/index.js`, `src/app.js`, `test/api.test.js`
  - **Especificación:**
    - Query (Joi): `q` obligatorio, texto de 2 a 100 caracteres después de recortar (y con al menos 2 caracteres después de normalizar; si no → 400 `q must contain at least 2 letters or numbers`); `types` opcional, lista separada por comas con valores de la tabla (repetidos se ignoran; valor desconocido → 400); `limit` entero 1–20, por defecto 5 (por tipo).
    - El servicio recibe los repositorios por inyección. Por cada tipo pedido, calcula el mejor puntaje de la entidad (el menor entre sus campos; para `Alias` cada elemento cuenta) y guarda el campo que lo dio (`match`, nombre del campo; para volúmenes `Japan.Title`/`US.Title`).
    - Orden dentro de cada tipo: puntaje, después largo de `Name`, después `Name` alfabético; se cortan a `limit`. `total` por tipo = cantidad antes de cortar.
    - Si en **todos** los tipos pedidos no hay ninguna coincidencia, repetir con `fuzzyDistance` (orden: distancia, luego largo y nombre) y responder con `"fuzzy": true`; si no, `"fuzzy": false`.
    - Respuesta: `{ "query": "<q tal cual>", "fuzzy": false, "results": { "<clave>": { "total": n, "items": [ { "type", "id", "Name", "match", "url", "Image"? } ] } } }`, con solo las claves de los tipos pedidos (todos si no se pasa `types`). `Image` solo para frutas y organizaciones, con la URL reducida (`withDeliveryImage`), o se omite si no tienen. `id` de volúmenes = número de volumen.
    - Es un `GET` de `/api/v1`: hereda CORS y la caché HTTP existentes.
    - Agregar la URL a la bienvenida de `/`.
  - **Criterio de aceptación:** `pnpm test` pasa con tests de: búsqueda que encuentra en varios tipos a la vez; orden exacta > empieza > palabra > contiene (ej. `ace` antes que un nombre que solo lo contiene); `types` filtra; `limit` y `total`; alias encontrado (`match: "Alias"`); acentos y puntuación (`oka shichibukai`, `monkey d luffy`); difusa solo cuando no hay nada (`lufy` → `fuzzy: true` con Luffy primero) y **no** difusa cuando hay alguna coincidencia exacta; sin resultados → 200 con listas vacías; 400 por `q` ausente, de 1 carácter, solo símbolos, `types=ships` y `limit=21`.

- [x] **T3: Documentación**
  - **Dependencia:** T2.
  - **Archivos a modificar:** `ReadMe.md`, `CLAUDE.md`
  - **Especificación:** sección `## Search` con parámetros, tabla de campos por tipo, orden de resultados, normalización, tolerancia a errores (cuándo se activa y `fuzzy`) y ejemplo de respuesta.
  - **Criterio de aceptación:** el README documenta `q`, `types` y `limit` con los mismos nombres.

- [x] **T4: Desempate por campo principal**
  - **Archivos a modificar:** `src/services/search.service.js`, `test/api.test.js` (o el test del servicio)
  - **Problema (datos reales):** `q=lufy` devuelve **Sabo** antes que **Monkey D. Luffy**: los dos están a distancia 1 (Sabo por su alias `Lucy`, Luffy por su nombre) y el desempate por largo de `Name` favorece a Sabo. Lo mismo puede pasar sin búsqueda difusa (un alias o epíteto empatando con un nombre).
  - **Especificación:** orden dentro de cada tipo, en la búsqueda normal y en la difusa: puntaje (o distancia) → **prioridad del campo que coincidió**, según el orden de la columna "Campos" de la tabla de la sección 1 (el primero es el principal; ej. en personajes `Name` < `Epithet` < `Alias` < `JapaneseName` < `RomanizedName`) → largo de `Name` → `Name` alfabético. Si una entidad coincide en varios campos con el mismo puntaje, `match` es el de mayor prioridad.
  - **Criterio de aceptación:** `pnpm test` pasa con un test del servicio con datos falsos que reproduzca el caso real (personaje `Sabo` con alias `Lucy` y `Monkey D. Luffy`; `q=lufy` → Luffy primero, `match: "Name"`) y otro sin difusa (un alias exacto de un personaje y el nombre exacto de otro empatan en puntaje → primero el de `Name`).

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Iteración planificada el 2026-12-09 con el diseño aprobado por el usuario. Sin dependencias nuevas.
- `[Sonnet]` (implementación, 2026-12-09): T1: `src/utils/search.js`, `test/search.test.js`. T2: `src/schemas/search.schema.js`, `src/services/search.service.js`, `src/controllers/search.controller.js`, `src/routes/search.routes.js`, `src/routes/index.js` (ruta + bienvenida), `src/app.js`, `test/api.test.js` (8 tests nuevos, incluido uno del servicio con repositorios falsos para el orden exacta>empieza>palabra>contiene, acentos y volúmenes con `Japan`/`US` nulos, porque los fixtures compartidos no tienen un nombre que solo contenga la consulta). T3: `ReadMe.md` (sección `## Search`, estructura), `CLAUDE.md`. Tests: `node --test`: tests 202, pass 192, fail 0, skipped 10 (los skips ya existían: integración Postgres). Desvíos: ninguno. Duda menor: con 0 coincidencias normales y también 0 difusas, la respuesta lleva `fuzzy: true` (lectura literal de la especificación: se repitió con tolerancia).
- `[Claude]` (auditoría, 2026-12-09): `pnpm test` corrido por el auditor: 202 tests, 192 pasan, 10 en `skip`, 0 fallan. Probado el servicio contra el `data.json` real: `ace`, `oka shichibukai`, `zoro`, `mera`, `wano` correctos; ~5 ms por búsqueda después de la primera carga. `lufy` (difusa) pone a Sabo (alias `Lucy`) antes que a Luffy → T4. Desvío aceptado: `fuzzy: true` también cuando la difusa no encuentra nada (indica que se intentó; queda documentado así). Nota para el futuro, sin tarea: con Postgres cada búsqueda hace un `findAll` por tipo; la caché HTTP lo amortigua.
- `[Sonnet]` (T4, 2026-12-09): `src/services/search.service.js` (`bestMatch` guarda la prioridad del campo, el índice en `fields`, y desempata por ella; `byRelevance` ordena puntaje/distancia -> prioridad -> largo de `Name` -> alfabético, en búsqueda normal y difusa), `test/api.test.js` (test nuevo del servicio con repositorios falsos: caso `lufy` Sabo/Luffy, alias exacto vs nombre exacto, y `match` con varios campos empatados), `ReadMe.md` (orden con prioridad de campo y `fuzzy: true` cuando la pasada difusa corrió aunque no encuentre nada). Tests: `node --test`: tests 203, pass 193, fail 0, skipped 10. Desvíos: ninguno.
- `[Claude]` (auditoría final, 2026-12-09): **Aprobada.** `pnpm test` corrido por el auditor: 203 tests, 193 pasan, 10 en `skip`, 0 fallan. Re-ejecutadas las búsquedas contra el `data.json` real: `lufy` ahora devuelve primero a Monkey D. Luffy (`match: "Name"`); el resto sin cambios.
