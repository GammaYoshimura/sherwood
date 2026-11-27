# Instalación en Ubuntu 26.04 ARM64

Desde el directorio personal del usuario SSH en el servidor, clona el repositorio y ejecuta los instaladores:

```bash
git clone https://github.com/GammaYoshimura/sherwood.git
cd sherwood
sudo bash deploy/setup-ubuntu.sh
sudo bash deploy/start.sh
```

El primer script instala Docker Engine y Compose desde el repositorio APT de Docker. El segundo crea `.env` con permisos restrictivos, construye las imágenes para la arquitectura del host, inicia PostgreSQL 17 y Redis, y aplica la migración antes de levantar el juego. Nginx sirve los clientes y reenvía WebSockets al juego. Volver a ejecutar el segundo script aplica los cambios del commit actual y conserva la base. Conserva una copia protegida de `.env` junto con las copias del volumen de PostgreSQL.

La copia de desarrollo está en `~/sherwood`. Para instalar una actualización desde ese directorio, ejecuta `git pull --ff-only origin main` y luego `sudo bash deploy/start.sh`.

## Acceder al entorno de desarrollo

En Windows, con el alias SSH configurado:

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 3000:127.0.0.1:3000 -L 4000:127.0.0.1:4000 sherwood
```

Mantén la sesión abierta y abre `http://localhost:3000`. Registra una cuenta y crea un personaje. Para ver a dos jugadores, entra en dos pestañas con dos personajes distintos. Si eliges el mismo personaje, la última pestaña toma el control. Haz clic en el claro para fijar un destino. WASD y las flechas interrumpen la ruta y te devuelven el control manual. El juego guarda la posición en PostgreSQL cada cinco segundos y al salir. El personaje reaparece en la última posición guardada, incluso tras un reinicio. La pantalla inicial de Studio está en `http://localhost:4000`.

## Comprobaciones en el servidor

```bash
sudo docker compose ps -a
curl -fsS http://127.0.0.1:3000/api/health/ready
sudo docker compose logs migrate
sudo docker compose logs --tail=100 server client studio
sudo docker compose exec -T server node --test test/accounts.integration.mjs
```

Los puertos del juego y Studio se enlazan a la interfaz de loopback. La API, PostgreSQL y Redis se comunican en redes Docker. La apertura a Internet, TLS y el acceso de staff con cuentas se incorporan en los hitos de publicación y seguridad del plan.

El instalador añade `AUTH_SECRET` a instalaciones existentes y conserva la contraseña y el volumen de PostgreSQL. Las cookies están configuradas para el HTTP local del túnel. Durante el despliegue bajo HTTPS, establece `COOKIE_SECURE=true` y configura el proxy para transmitir el esquema y el host externos.
