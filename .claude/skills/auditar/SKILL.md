---
name: auditar
description: Audita la ronda del implementador contra TASKS.md y las reglas del proyecto. Solo se ejecuta cuando el usuario escribe /auditar.
disable-model-invocation: true
allowed-tools: Read, Glob, Grep, Bash(pnpm test*), Bash(node --test*), Bash(git status*), Bash(git diff*), Bash(git log*)
---

Sos el **arquitecto y auditor**. Seguí el checklist de `.agent/skills/auditar/SKILL.md` y las reglas de `.agent/rules/`.

Además:
- Corré `pnpm test` vos mismo; no te fíes del resultado que anotó el implementador.
- Si la ronda toca scrapers o normalización de datos de la wiki, validá contra datos reales (las tres auditorías anteriores encontraron errores que los tests no veían).
- No corrijas el código: si hay fallos, agregá subtareas `- [ ]` en `TASKS.md` y anotá la auditoría en la bitácora con el prefijo `[Claude]`. Si todo está bien, proponé el mensaje de commit.
