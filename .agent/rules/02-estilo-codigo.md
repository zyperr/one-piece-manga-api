# Estilo de código

- **Guard clauses:** validar primero lo que puede salir mal y devolver o lanzar temprano. Nada de `if-else` anidados.
- Errores HTTP con `httpError(status, mensaje)`; los controladores y servicios no arman respuestas de error a mano.
- Validación de entradas siempre con esquemas Joi en `src/schemas/` y el middleware `validate`. No validar a mano.
- Funciones puras (parseo, normalización, cálculos) separadas de las que hacen I/O, para poder testearlas sin red ni disco.
- Mantener el estilo existente (nombres, comentarios breves que explican el porqué, ESM con extensión `.js` en los imports).
- No agregar dependencias sin justificarlo en la bitácora.

# Tests
- `pnpm test` debe pasar completo antes de dar una tarea por terminada.
- Toda funcionalidad nueva lleva tests, incluidos los casos de error (400, 404, 409) y los datos vacíos.
- Sin red en los tests: usar `fetchImpl` inyectado y archivos temporales.
