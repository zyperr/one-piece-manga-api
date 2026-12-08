# Proyecto: One Piece manga API

Reglas permanentes. No se repiten en `TASKS.md`: allí solo va lo de cada iteración.

## Stack
- JavaScript (ESM), Node >= 20.12, Express 4, Joi, multer, Cloudinary, pnpm.
- puppeteer solo se usa en `src/scripts/` (scrapers), nunca en el servidor.
- Datos en `data/data.json` (`Chapters`, `Volumes`, `Arcs`). Tests con `node:test`.
- No hay TypeScript, build ni linter. Verificación: `pnpm test`.

## Arquitectura por capas
`routes` -> `controllers` -> `services` -> `repositories` (sobre `jsonStore`).
- **routes:** URL -> middlewares -> controller. Aquí se aplica `validate(schema, "query"|"body"|"params")`.
- **controllers:** leen `req.valid`, llaman al servicio, escriben la respuesta. Sin lógica de negocio.
- **services:** lógica de negocio. No conocen Express ni dónde se guardan los datos.
- **repositories:** único lugar que accede a los datos. Una entidad por repositorio.
- Las dependencias se inyectan desde `src/server.js` (datos reales) y `src/app.js` (armado). Nada de imports directos de repositorios dentro de servicios.
- Cualquier entidad nueva repite el patrón: schema Joi, repository, service, controller, routes, tests y sección en `ReadMe.md`.
