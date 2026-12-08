# Seguridad y datos

- **Nunca** leer, modificar ni mostrar `.env`, ni exponer `API_KEY` o `CLOUDINARY_*` en código, logs, tests o bitácora.
- `data/data.json` es resultado de los scrapers: no se edita a mano ni se genera con datos inventados. Los tests usan archivos temporales.
- **Scrapers:**
  - Solo la API oficial de la wiki (`https://onepiece.fandom.com/api.php`), con User-Agent descriptivo y pausas entre pedidos.
  - Nunca intentar saltear verificaciones de Cloudflare ni CAPTCHAs.
  - Deben tener `--dry-run` y no guardar nunca un resultado vacío (usar `assertNotEmpty`).
  - No ejecutarlos contra la wiki real salvo que el usuario lo pida: se entregan con tests y el usuario los corre.
- Los endpoints que escriben datos requieren la API key (`requireApiKey`) antes de parsear el cuerpo.
- No hacer `git commit`, `git push` ni cambios de historial: los commits los hace el usuario.
