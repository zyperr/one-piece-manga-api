# Base de datos (PostgreSQL)

## Inyección SQL
- Toda consulta se arma con el query builder de Kysely, que envía los valores como **parámetros** (`$1`, `$2`), nunca concatenados al texto SQL.
- **Prohibido** concatenar o interpolar datos en SQL: nada de `` `SELECT ... ${valor}` ``, `sql.raw(...)`, `sql.ref(...)` / `sql.id(...)` ni `sql.lit(...)` con valores que vengan del request, de archivos o de la wiki.
- Si hace falta SQL manual, solo la plantilla `` sql`... ${valor}` `` de Kysely (parametriza los valores) y con un comentario que explique por qué.
- Nombres de columnas, tablas u orden (`ORDER BY`) **nunca** salen del request tal cual: se eligen de una lista fija en el código (ej.: `{ name: "name", bounty: "bounty" }[sort]`), además de validarlos con Joi.
- Búsquedas con `LIKE`/`ILIKE`: escapar `%`, `_` y `\` del texto del usuario antes de agregar los comodines.

## Permisos y conexión
- La aplicación se conecta con un usuario de base de datos **sin** permisos de crear o borrar tablas (solo `SELECT`, `INSERT`, `UPDATE`, `DELETE` sobre sus tablas). Las migraciones y la semilla usan otro usuario (`DATABASE_MIGRATION_URL`, opcional; si falta se usa `DATABASE_URL`).
- En producción la conexión usa TLS con verificación del certificado (`sslmode=verify-full` en la URL; `require` también verifica con `pg` 8 pero imprime un aviso). Nunca `no-verify` ni `rejectUnauthorized: false`.
- Las credenciales solo viven en variables de entorno; nunca en código, logs, tests ni mensajes de error.
- Límites para que una consulta no tumbe el servidor: `statement_timeout` de 5 s, pool con máximo 10 conexiones, y toda consulta de listado con `LIMIT`.

## Errores
- Los errores de la base nunca llegan al cliente: el `errorHandler` responde 500 genérico y el detalle solo va al log del servidor. Excepción controlada: violación de unicidad (`23505`) → 409 con mensaje propio.
- Las escrituras de varias tablas van en una transacción.
