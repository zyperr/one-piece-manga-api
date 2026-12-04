# One Piece manga API

API REST (Express, JavaScript ESM) con capítulos, volúmenes y arcos del manga de One Piece. Los datos salen de la wiki oficial por su API y se guardan en `data/data.json`.

## Comandos
- `pnpm dev` / `pnpm start`: servidor.
- `pnpm test`: todos los tests (`node --test`). Es la única verificación del proyecto: no hay linter, typecheck ni build.
- `pnpm scrap`, `pnpm scrap:chapters`, `pnpm scrap:arcs`, `pnpm covers:missing`, `pnpm migrate:images`: scripts de datos (el usuario los corre; todos tienen `--dry-run`).

## Reglas
Las reglas completas están en `.agent/rules/` (proyecto y capas, estilo y tests, seguridad y datos). Resumen:
- Capas `routes -> controllers -> services -> repositories`, dependencias inyectadas desde `src/server.js` y `src/app.js`.
- Validación con Joi y middleware `validate`; errores con `httpError`.
- Guard clauses, sin `if-else` anidados.
- Cada funcionalidad nueva: tests (con casos de error) y sección en `ReadMe.md`.
- Nunca tocar `.env` ni exponer credenciales; no editar `data/data.json` a mano.
- Scrapers solo con la API oficial de la wiki; nunca saltear Cloudflare.
- Los commits los hace el usuario.

## Flujo de trabajo en dos roles
1. Claude (arquitecto) escribe tareas en `TASKS.md` con archivos, especificación, fuera de alcance y criterio de aceptación.
2. Antigravity (implementador) las ejecuta (skill `.agent/skills/implementar`) y las marca `[x]`.
3. Claude audita el diff con el checklist de la skill `.agent/skills/auditar` y propone el mensaje de commit.
4. El usuario hace el commit antes de empezar la ronda siguiente, para que `git diff` muestre solo una ronda.
