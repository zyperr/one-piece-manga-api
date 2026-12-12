# Autenticación, sesiones y API keys

- **Ámbito mínimo en GitHub:** el login no pide **ningún** scope (sin parámetro `scope`): solo se lee el perfil público. Prohibido agregar scopes.
- El `refresh_token` que devuelve GitHub (la OAuth App tiene tokens que vencen) se ignora: nunca se guarda ni se registra.
- El token de acceso de GitHub se usa una sola vez para leer el perfil, se revoca (mejor esfuerzo) y **nunca** se guarda ni se registra.
- Del usuario se guarda lo mínimo: `github_id` (numérico, estable), `login`, `avatar_url`, `role` y fechas. Sin email.
- **Nunca** aparecen en logs, errores, respuestas (salvo la key al crearse) ni tests impresos: API keys, tokens de GitHub, códigos de OAuth, `state`, verificadores PKCE, cookies de sesión, `GITHUB_CLIENT_SECRET`, `API_KEY_PEPPER`.
- Sesiones: identificador aleatorio de 32 bytes; en la base solo su hash SHA-256; cookie `httpOnly`, `SameSite=Lax`, `Secure` en producción; vencimiento.
- API keys: `op_live_` + 32 bytes aleatorios (base64url); en la base solo `HMAC-SHA256(API_KEY_PEPPER, key)` y el prefijo visible (`op_live_` + 6 primeros caracteres de la parte aleatoria). La key completa se muestra **una sola vez**, al crearla. No vencen; se revocan.
- Las keys solo se aceptan en la cabecera `x-api-key`, nunca en la URL.
- Toda acción que cambia estado con sesión (POST/DELETE en `/auth` y `/account`) exige `Origin` (o `Referer`) igual a `APP_ORIGIN`.
- Comparaciones de secretos en tiempo constante (`timingSafeEqual` sobre buffers del mismo largo).
- Sin redirecciones abiertas: después del login siempre se redirige a `/account` (no hay parámetro `next`).
- Respuestas de `/auth` y `/account`: `Cache-Control: no-store`, sin CORS.
- Los roles se asignan solo en el servidor (`ADMIN_GITHUB_IDS`), nunca por la API.
