# Sherwood

Sherwood es el nombre de trabajo de un MMORPG web 2D original. World of Warcraft sirve como referencia para las clases, el combate por objetivos, las cadenas de misiones, el equipo y los grupos. La ambientación, los personajes, los mapas y la presentación se diseñan para este juego.

Crea una cuenta y un personaje para explorar el mapa de prueba de Phaser. El servidor guarda la ficha y su posición en PostgreSQL y sincroniza el movimiento de quienes entran al mapa.

- [Roadmap y estado por fase](plan_de_desarrollo_mmorpg_web_2d_sheerwood_ampliado.md#estado-actual)
- [Instalación en Ubuntu ARM64](deploy/README_DEPLOY.md)

Con Docker y Compose puedes ejecutar toda la pila desde un equipo Linux con `bash deploy/start.sh`. El juego queda en `http://127.0.0.1:3000` y la base de Studio en `http://127.0.0.1:4000`.

Para comprobar el código con Node 24 y pnpm 10.32.1:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
```
