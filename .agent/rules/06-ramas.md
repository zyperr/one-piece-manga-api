# Ramas y producción

- `main` es **producción**: lo que llega a `main` se despliega. Nunca se trabaja directamente sobre `main`.
- Todo trabajo nuevo (funcionalidad, corrección, documentación) va en una rama aparte creada desde `main` actualizado, con nombre `feat/<tema>`, `fix/<tema>`, `docs/<tema>` o `chore/<tema>`.
- La rama se integra a `main` con un Pull Request, después de la auditoría del arquitecto y con los tests (incluida la CI) en verde.
- El implementador **verifica antes de empezar** que no está en `main` (`git branch --show-current`); si lo está, se detiene y avisa. No crea ni cambia ramas, no hace commits ni merges: eso lo hace el usuario.
- Las migraciones de base de datos de una rama no se aplican en producción hasta que la rama llega a `main`.
- No se mergea a `main` con el CI en rojo. `main` está protegida en GitHub (PR obligatorio y check de CI requerido); si la protección no está activa, la regla vale igual.
