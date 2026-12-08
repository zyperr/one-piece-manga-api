# Plan de Implementación — Iteración: filtros cruzados de personajes

**Estado general:** `COMPLETADO` | **Última actualización:** 2026-12-07  
**Arquitecto:** Claude | **Implementador:** Antigravity o `/implementar`

> Iteraciones anteriores archivadas en `.agent/history/`.

---

## 1. Contexto de esta iteración
> Reglas permanentes en `.agent/rules/` y `CLAUDE.md`.

- **Objetivo:** que `GET /api/v1/characters` pueda filtrar usando las otras entidades (frutas y arcos), con los datos que ya existen. Sin cambios de base de datos ni de scrapers.
- **Datos disponibles:** cada personaje ya trae `DevilFruits: [{ id, Name, EnglishName, Meaning, Type, SubType, Current }]`, `Affiliations`, `Bounty`, `HasBounty` y `DebutChapter`; el arco de debut se calcula con `arcOfChapter` (`src/utils/arcs.js`).
- **Decisiones ya tomadas:**
  - Todos los filtros nuevos se aplican en el servicio (JavaScript), como los existentes. Nada de SQL nuevo.
  - Se combinan entre sí y con los existentes (`name`, `status`, `devilFruit`, `affiliation`, `sort`) con **Y** lógico.
  - Un filtro que nombra una entidad que no existe (`fruit` o `arc` con id desconocido) responde **404** con mensaje propio (`devil fruit <id> not found`, `arc <id> not found`), no "No items found": así el cliente distingue un id mal escrito de un filtro sin resultados.
  - El filtro `devilFruit` (booleano, ya existe) no cambia de nombre.
- **Fuera de alcance:** tripulaciones (próxima iteración), búsqueda global, filtros en otras entidades, cambios en el formato de respuesta.

---

## 2. Tareas Pendientes (Contrato de Ejecución)

- [x] **T1: Filtros nuevos en `GET /api/v1/characters`**
  - **Archivos a modificar:** `src/schemas/characters.schema.js`, `src/services/characters.service.js`, `src/app.js` (inyectar `devilFruitsRepository` en el servicio de personajes), `test/api.test.js`
  - **Archivos de referencia:** `src/services/characters.service.js`, `src/utils/arcs.js`, `src/schemas/devilFruits.schema.js`, `src/schemas/arcs.schema.js`
  - **Especificación:** parámetros opcionales nuevos:
    | Parámetro | Validación (Joi) | Comportamiento |
    | :-- | :-- | :-- |
    | `fruit` | id de fruta (mismo patrón que `devilFruitId`) | personajes que tienen (o tuvieron) esa fruta, actual o anterior. Fruta inexistente → 404 `devil fruit <id> not found` |
    | `fruitType` | `Paramecia`/`Zoan`/`Logia`/`Unknown`, sin distinguir mayúsculas | personajes con al menos una fruta de ese `Type` (actual o anterior) |
    | `arc` | id de arco (mismo patrón que `arcId`) | personajes cuyo arco de debut es ese arco. Arco inexistente → 404 `arc <id> not found` |
    | `saga` | texto, mínimo 1 carácter | personajes cuyo arco de debut pertenece a esa saga (comparación sin distinguir mayúsculas contra `Saga` del arco, ej. `east blue`) |
    | `minBounty` | entero ≥ 0 | `Bounty >= minBounty`; excluye `Bounty: null` |
    | `maxBounty` | entero ≥ 0 | `Bounty <= maxBounty`; excluye `Bounty: null`. Si vienen los dos y `minBounty > maxBounty` → 400 `minBounty must be less than or equal to maxBounty` |
    - La existencia de `fruit` y `arc` se comprueba **antes** de filtrar, con los repositorios inyectados (`devilFruitsRepository.findById`, `arcsRepository.findById`).
  - **Criterio de aceptación:** `pnpm test` pasa con tests de cada filtro, de una combinación (ej. `fruitType=Logia&minBounty=100000000`), de `fruit` con un usuario actual y uno anterior (ambos aparecen), de los dos 404 por id inexistente, del 400 por `minBounty > maxBounty` y de valores inválidos (`fruitType=Fuego`, `minBounty=-1`, `arc=Not_An_Id`).

- [x] **T2: `GET /api/v1/arcs/:id/characters`**
  - **Dependencia:** T1.
  - **Archivos a modificar:** `src/routes/arcs.routes.js`, `src/controllers/arcs.controller.js`, `src/app.js`, `test/api.test.js`
  - **Especificación:** personajes que debutan en ese arco. Misma respuesta, paginación y `sort` que `GET /api/v1/characters?arc=<id>` (reutiliza el servicio de personajes, como `/arcs/:id/chapters` reutiliza el de capítulos). Arco inexistente → 404 `arc <id> not found`; arco sin personajes → 404 `No items found`.
  - **Criterio de aceptación:** `pnpm test` pasa; un test comprueba que devuelve lo mismo que `?arc=` para el mismo arco.

- [x] **T3: Documentación**
  - **Dependencia:** T1 y T2.
  - **Archivos a modificar:** `ReadMe.md`
  - **Especificación:** agregar los parámetros nuevos a la tabla de `GET /api/v1/characters` (con ejemplos: personajes de la Mera Mera, Logias con recompensa mayor a 100 millones, personajes que debutan en Wano) y la ruta `/api/v1/arcs/:id/characters` en la sección de arcos. Mencionar la diferencia entre el 404 de id inexistente y el de "No items found".
  - **Criterio de aceptación:** el README documenta los seis parámetros con los mismos nombres.

---

## 3. Bitácora de Cambios y Auditoría
- `[Claude]`: Iteración planificada el 2026-12-07. Sin dependencias nuevas ni pasos previos del usuario.
- `[Sonnet]` (implementación, 2026-12-07): T1: `src/schemas/characters.schema.js` (6 filtros, validador custom minBounty/maxBounty, `characterSortKey` compartido, `arcCharactersQuerySchema`), `src/services/characters.service.js` (filtros en JS, 404 previos de fruta/arco con `devilFruitsRepository`/`arcsRepository` inyectados; `noArcs` ahora tiene `findById`), `src/app.js`, `test/api.test.js`. T2: `src/routes/arcs.routes.js`, `src/controllers/arcs.controller.js`, `src/app.js` (el servicio de personajes se crea antes del controlador de arcos), tests. T3: `ReadMe.md`. Tests: `node --test` -> 136 tests, 129 pass, 0 fail, 7 skipped; `node --check` OK. Desviaciones: (1) `src/routes/index.js` tocado (fuera de la lista) solo para listar la ruta nueva en el índice `GET /`; (2) fixtures: se agregó el personaje `sabo` y se lo hizo usuario actual de la Mera Mera (Ace sigue como anterior) para cubrir fruta con usuario actual y anterior; se ajustaron los conteos de los tests existentes de personajes y dos de frutas (`hasUser`, Users de mera); (3) el ejemplo combinado de tests usa `minBounty=600000000` (con 100M no discriminaría con estos datos); (4) `/arcs/:id/characters` acepta `sort` además de paginación, como pide la especificación; se ejecutó `node --test` en lugar de `pnpm test`.
- `[Claude]` (auditoría, 2026-12-07): **Aprobada.** `pnpm test` corrido por el auditor: 136 tests, 129 pasan, 7 en `skip`, 0 fallan. Revisado: validación Joi de los seis parámetros con regla cruzada `minBounty <= maxBounty`, existencia de `fruit` y `arc` comprobada antes de filtrar (404 propios), filtros solo en el servicio, rango de recompensa excluye `null`, `fruitType` sin distinguir mayúsculas (test con `logia`), `/arcs/:id/characters` reutiliza el servicio. Desvíos aceptados: URL nueva en el índice de `/`, personaje `sabo` en las fixtures (necesario para probar usuario actual y anterior de una fruta), umbral de 600 millones en el test combinado y `sort` en la ruta del arco.
