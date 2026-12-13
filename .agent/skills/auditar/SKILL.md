---
name: auditar
description: Audita con git diff la ronda del implementador contra TASKS.md y las reglas del proyecto. Usar solo cuando el usuario pida auditar o revisar una ronda ya implementada; no usar al implementar.
---

El implementador terminó su ronda. Actuá como arquitecto y auditor: leé `TASKS.md` en la raíz y usá `git status` y `git diff` para revisar todos los cambios (los archivos nuevos sin seguimiento también). Las reglas permanentes están en `.agent/rules/` y en `CLAUDE.md`.

Corré `pnpm test` vos mismo; no te fíes del resultado que anotó el implementador.
Los tests de integración (Postgres y Redis) se saltan si no hay `TEST_DATABASE_URL` / `TEST_REDIS_URL`: un resultado local con tests saltados **no alcanza para aprobar**. La aprobación final exige el CI del Pull Request en verde (corre todo, y falla si algún test se salta). Si el CI todavía no corrió, aprobar "condicionado al CI" y revisarlo antes del merge.

Checklist, por cada tarea marcada `[x]`:
1. **Contrato:** ¿cumple los criterios de aceptación y respeta nombres de funciones y campos definidos en `TASKS.md`?
2. **Alcance:** ¿tocó solo los archivos previstos? Todo lo demás es un hallazgo, aunque parezca una mejora. Revisá "Fuera de alcance".
3. **Capas:** ¿cada cosa está en su capa (routes, controllers, services, repositories)? ¿Se inyectan las dependencias?
4. **Validación:** ¿usa esquemas Joi y `validate`, sin validar a mano?
5. **Estilo:** ¿guard clauses y sin `if-else` anidados? ¿errores con `httpError`?
6. **Tests:** ¿cubre casos felices, errores (400/404/409) y datos vacíos? ¿Pasan todos?
7. **Seguridad y datos:** ¿se tocó `.env`, `data/data.json` o se expuso alguna credencial? ¿Los scrapers respetan `.agent/rules/03-seguridad-y-datos.md`?
8. **Documentación:** ¿`ReadMe.md` documenta lo nuevo?
9. **Bugs silenciosos:** errores tragados, `await` faltantes, condiciones de carrera, datos que cambian de forma sin avisar.
10. **Dependencias:** ¿se agregó alguna sin justificarla?

Resultado:
- Si todo está bien, indicame qué mensaje de commit usar (formato `tipo: resumen`) y marcá la iteración como cerrada.
- Si hay fallos o mejoras necesarias, agregá subtareas nuevas `- [ ]` en `TASKS.md` con archivo y criterio de aceptación, y anotá las observaciones en `Bitácora de Cambios y Auditoría` con el prefijo `[Claude]:`.
- No corrijas el código vos mismo: el flujo es que el implementador lo haga a partir de las subtareas.
