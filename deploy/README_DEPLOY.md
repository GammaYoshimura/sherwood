# Instalación en Ubuntu 26.04 ARM64

Desde la raíz de la copia Git en el servidor:

```bash
sudo bash deploy/setup-ubuntu.sh
sudo bash deploy/start.sh
```

El primer script instala Docker Engine y Compose desde el repositorio APT de Docker. El segundo crea `.env` con permisos restrictivos, construye las imágenes para la arquitectura del host, inicia PostgreSQL 17 y Redis, y aplica la migración antes de levantar el juego. Nginx sirve los clientes y reenvía WebSockets al juego. Volver a ejecutar el segundo script aplica los cambios del commit actual y conserva la base. Conserva una copia protegida de `.env` junto con las copias del volumen de PostgreSQL.

La copia de desarrollo está en `~/sherwood`. Para transferir una revisión local por SSH, crea un paquete con `git bundle create sherwood.bundle main` fuera del repositorio y súbelo al directorio personal del servidor. En la primera instalación, ejecuta `git clone -b main ~/sherwood.bundle ~/sherwood`. En las siguientes, desde la copia del servidor, ejecuta `git fetch ~/sherwood.bundle main` y `git merge --ff-only FETCH_HEAD` antes de levantar la pila.

## Acceder al entorno de desarrollo

En Windows, con el alias SSH configurado:

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 3000:127.0.0.1:3000 -L 4000:127.0.0.1:4000 sherwood
```

Mantén la sesión abierta. Abre `http://localhost:3000` en dos pestañas y mueve una ficha con WASD o las flechas. La segunda pestaña debe mostrar el movimiento y retirar la ficha al cerrarse la primera. La pantalla inicial de Studio está en `http://localhost:4000`.

## Comprobaciones en el servidor

```bash
sudo docker compose ps -a
curl -fsS http://127.0.0.1:3000/api/health/ready
sudo docker compose logs migrate
sudo docker compose logs --tail=100 server client studio
```

Los puertos del juego y Studio se enlazan a la interfaz de loopback. La API, PostgreSQL y Redis se comunican en redes Docker. La apertura a Internet, TLS y el acceso de staff con cuentas se incorporan en los hitos de publicación y seguridad del plan.
