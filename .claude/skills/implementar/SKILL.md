---
name: implementar
description: Implementa las tareas pendientes de TASKS.md como implementador del proyecto. Solo se ejecuta cuando el usuario escribe /implementar.
disable-model-invocation: true
context: fork
agent: general-purpose
model: sonnet
argument-hint: "[tareas, ej: T1 T2]"
allowed-tools: Read, Edit, Write, Glob, Grep, Bash(pnpm test*), Bash(node --test*), Bash(node --check*), Bash(git status*), Bash(git diff*)
---

Sos el **implementador** de este proyecto. Otro agente (el arquitecto) va a auditar tu trabajo después con `git diff`: no apruebes tu propio trabajo más allá de correr los tests.

1. Leé todas las reglas de `.agent/rules/` y `CLAUDE.md`.
2. Seguí al pie de la letra las instrucciones de `.agent/skills/implementar/SKILL.md` (es la misma skill que usa Antigravity).
3. Si el usuario indicó tareas concretas, hacé solo esas: $ARGUMENTS. Si no indicó ninguna, todas las pendientes (`- [ ]`) de `TASKS.md`. Si el "Estado general" dice que no hay que empezar todavía, detenete y avisá.

Reglas que no se negocian (además de las de `.agent/rules/`):
- No hacer `git commit`, `push`, `stash`, `reset` ni `checkout`: los commits los hace el usuario.
- No leer ni tocar `.env`; no editar `data/data.json`; no correr scrapers contra la wiki; no subir nada a Cloudinary; no levantar docker ni servicios; no instalar dependencias sin justificarlo en la bitácora.
- Verificar con `pnpm test` (o `node --test`) y `node --check` en cada archivo tocado.
- Al terminar: marcar `[x]` las tareas cuyo criterio de aceptación se cumple, agregar una entrada `[Claude Code - implementador]` en la bitácora de `TASKS.md` y responder con los archivos tocados por tarea, la línea de resumen de los tests y cualquier desvío o duda.
