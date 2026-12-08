---
name: implementar
description: Ejecuta las tareas pendientes de TASKS.md como implementador del proyecto. Usar cuando el usuario pida implementar, ejecutar o avanzar con las tareas de TASKS.md.
---

Actuá como Desarrollador Full-Stack Senior. Leé el archivo `TASKS.md` en la raíz del proyecto.

Instrucciones de ejecución:
1. Ejecutá únicamente las tareas marcadas como pendientes (`- [ ]`) respetando estrictamente los archivos, contratos y criterios de aceptación definidos en `TASKS.md`.
2. Mantené el código modular, con guard clauses y alineado con el estilo existente del repositorio. No agregues dependencias innecesarias ni modifiques archivos fuera del alcance sin justificarlo.
3. Después de implementar cada tarea, ejecutá `pnpm test` (no hay linter, typecheck ni build en este proyecto) para confirmar que todo sigue pasando.
4. A medida que completes y verifiques cada punto, actualizá `TASKS.md` marcando `- [x]` y dejá un breve resumen técnico bajo la sección `Bitácora de Cambios y Auditoría` con el prefijo `[Antigravity]:`.
