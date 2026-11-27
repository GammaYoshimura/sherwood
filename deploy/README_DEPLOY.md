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

Mantén la sesión abierta y abre `http://localhost:3000`. Registra una cuenta y crea un personaje. Para ver a dos jugadores, entra en dos pestañas con dos personajes distintos. Si eliges el mismo personaje, la última pestaña toma el control. Haz clic en el claro para fijar un destino. WASD y las flechas interrumpen la ruta y te devuelven el control manual. El juego guarda la posición en PostgreSQL cada cinco segundos y al salir. El personaje reaparece en la última posición guardada, incluso tras un reinicio.

## Acceder al Studio

Para crear el primer ADMIN durante una instalación interactiva, ejecuta `sudo bash deploy/start.sh --studio-admin`. El instalador pide el correo y la contraseña y oculta lo que se escribe. También puedes ejecutar `sudo bash deploy/studio-admin.sh` en una instalación que ya está en marcha. Añade `--reset` para cambiar la contraseña de un ADMIN existente y revocar sus sesiones.

El alta interactiva exige al menos doce caracteres por defecto. En desarrollo con `COOKIE_SECURE=false`, el comando `sudo bash deploy/studio-admin.sh --allow-weak-dev` permite una contraseña corta para el Studio. En un despliegue bajo HTTPS con `COOKIE_SECURE=true`, el Studio exige al menos doce caracteres.

Abre `http://localhost:4000` por el mismo túnel. Las cuentas se crean en el juego con el rol PLAYER. El operador de la instancia puede asignar un rol de staff a una cuenta existente mediante este comando desde la copia del repositorio en el servidor.

```bash
sudo docker compose exec -T server pnpm staff:role correo@example.org GM
```

El comando acepta `GM`, `ADMIN` o `PLAYER`. Cambiar a PLAYER revoca las sesiones de Studio. La sesión del Studio dura hasta ocho horas y se gestiona de forma independiente de la sesión del juego. El servidor comprueba el rol actual al abrir el panel y renovar la sesión.

| Rol | Consultar | Editar borradores | Publicar | Revertir | Administrar roles |
| --- | --- | --- | --- | --- | --- |
| PLAYER | — | — | — | — | — |
| GM | Sí | Sí | — | — | — |
| ADMIN | Sí | Sí | Sí | Sí | Sí |

En **Recursos** puedes subir PNG, buscar por nombre, filtrar por categoría y editar fichas. Para probar animaciones, elige una acción y añade fotogramas haciendo clic en la hoja o usando el campo numérico. Completa la procedencia y guarda la ficha para crear una revisión.

La [hoja de prueba original](../assets/examples/studio-aprendiz.png) usa cinco fotogramas de 32 × 32, margen 2 y separación 2. El volumen `studio_assets` conserva los originales y miniaturas de los borradores. PostgreSQL conserva los metadatos y el historial de revisiones. Ambos se necesitan para restaurar la biblioteca.

## Comprobaciones en el servidor

```bash
sudo docker compose ps -a
curl -fsS http://127.0.0.1:3000/api/health/ready
sudo docker compose logs migrate
sudo docker compose logs --tail=100 server client studio
sudo docker compose exec -T server node --test test/accounts.integration.mjs
sudo docker compose exec -T server node --test test/studio.integration.mjs
sudo docker compose exec -T server node --test test/studio-assets.integration.mjs
```

Los puertos del juego y Studio se enlazan a la interfaz de loopback. Ambos proxies exponen las rutas de su propia aplicación. La API, PostgreSQL y Redis se comunican en redes Docker. La apertura a Internet y TLS se incorporan en los hitos de publicación del plan.

El instalador añade `AUTH_SECRET` a instalaciones existentes y conserva la contraseña y el volumen de PostgreSQL. Las cookies están configuradas para el HTTP local del túnel. Durante el despliegue bajo HTTPS, establece `COOKIE_SECURE=true` y configura el proxy para transmitir el esquema y el host externos.
