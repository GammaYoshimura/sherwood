# Sherwood

MMORPG web 2D. La primera demostración carga un claro en Phaser y sincroniza el movimiento de dos navegadores mediante un servidor autoritativo.

- [Plan de desarrollo](plan_de_desarrollo_mmorpg_web_2d_sheerwood_ampliado.md)
- [Instalación en Ubuntu ARM64](deploy/README_DEPLOY.md)

Con Docker y Compose puedes ejecutar toda la pila desde un equipo Linux con `bash deploy/start.sh`. El juego queda en `http://127.0.0.1:3000` y la base de Studio en `http://127.0.0.1:4000`.

Para comprobar el código con Node 24 y pnpm 10.32.1:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
```
