# Sherwood · Plan de desarrollo del MMORPG web 2D

**620 micromilestones · 42 bloques · 7 fases.** La primera demostración multijugador llega al final de la fase 1. La entrega 1.0 culmina con el mundo jugable en producción, una restauración ensayada y la revisión de su primera semana.

## Estado actual

**167 de 620 casillas marcadas.** Estas cifras cuentan casillas; la evidencia histórica de los criterios sigue pendiente de revisión. El [bloque 14 · Editor de misiones y diálogos](#bloque-14) figura completo. Los [bloques 16 y 17](#bloque-16) permiten publicar un mapa de entrada, conectar mapas con portales y recorrerlos en el cliente multijugador.

| Fase | Verificados | Estado |
| --- | ---: | --- |
| [0 · Cimientos e infraestructura](#fase-0) | 16/55 | Repositorio y compilación en uso. PostgreSQL, Redis y migraciones desplegados en Ubuntu ARM64. |
| [1 · Primer mundo multijugador](#fase-1) | 38/57 | Demo jugable con registro, personajes y movimiento, probada en dos navegadores. La posición se guarda en PostgreSQL. Queda pendiente la recuperación de contraseña. |
| [2 · Sherwood Studio](#fase-2) | 89/113 | Biblioteca PNG, mapas en Phaser, objetos, NPC, botín, misiones y publicación del mapa de entrada. |
| [3–6 · Progresión, comunidad, producción y lanzamiento](#fase-3) | 13/305 | Mapas enlazados, combate inicial, botín y mochila persistente con organización de objetos. |

La ampliación de facciones y razas tiene 6 de 60 hitos verificados y se distribuyen por dependencia en los [bloques 39–42](#ampliacion-facciones-razas).

La ampliación de mapas grandes tiene 5 de 14 casillas marcadas (MM-0591–0604); la descarga por proximidad sigue en desarrollo.

Las casillas marcadas registran los criterios que se consideraron cumplidos al implementarlos. Hay que revisar su evidencia antes de tomarlos como verificados para la alfa. Cada entrega actualiza las casillas y este resumen junto con el código.

## Índice y criterios de salida

| Fase | Micromilestones | Qué debe funcionar al terminar |
| --- | --- | --- |
| [0 · Cimientos e infraestructura](#fase-0) | 0001–0055 | Una instalación limpia arranca los servicios y valida los contratos compartidos. |
| [1 · Primer mundo multijugador](#fase-1) | 0056–0112 | Dos personas entran con cuentas propias, se ven, se mueven y recuperan su sesión. |
| [2 · Sherwood Studio](#fase-2) | 0113–0225 | El staff crea contenido y lo publica mientras hay jugadores conectados. |
| [3 · Juego de rol y progresión](#fase-3) | 0226–0350 | Un personaje combate, recoge una mejora, entrega una misión y aprende una habilidad. |
| [4 · Comunidad y economía](#fase-4) | 0351–0431 | Dos personas cooperan e intercambian bienes, con propiedad y saldos verificables. |
| [5 · Contenido y preparación de producción](#fase-5) | 0432–0503 | Los cuatro mapas, la infraestructura y los procedimientos de recuperación están probados. |
| [6 · Beta, lanzamiento y operación](#fase-6) | 0504–0530 | La versión abre al público y la guardia completa la primera semana de seguimiento. |

| [Ampliación · Facciones y razas](#ampliacion-facciones-razas) | 0531–0590 | El equipo define facciones y razas, sus zonas iniciales y relaciones, y el jugador crea y desarrolla su personaje con ellas. |

## Alcance y decisiones de partida

Sherwood es el nombre de trabajo del proyecto. El juego es un MMORPG web 2D original. World of Warcraft es la referencia de género para los arquetipos de clase, la selección de objetivos, la progresión por misiones, el equipo y el juego en grupo. La ambientación, los mapas, la narrativa, el arte y la interfaz tienen identidad propia.

La dirección visual elegida es **2.5D con relieve** para el juego y edición cenital sobre cuadrícula para el Studio. El cliente proyecta el suelo y ordena personajes y decoración según su posición. Las coordenadas del mundo se usan para mapas, colisiones y posiciones guardadas.

El cliente usa un sprite original de aventurero con cuatro orientaciones, ciclo de caminar frontal y salto animado alrededor del torso. Es provisional: las tres apariencias comparten el mismo arte, las vistas laterales y trasera usan un balanceo básico en lugar de fotogramas de caminar propios, y faltan animaciones de combate y personalización real por raza y clase.

El plan fuente aporta 27 hitos. Cada bloque identifica su hito de origen con tres cifras. Las casillas ejecutables de esta ampliación llevan cuatro cifras, desde **MM-0001** hasta **MM-0620**. Las casillas marcadas registran criterios considerados cumplidos, cuya evidencia histórica está pendiente de revisión. La fase 6 añade la beta, la apertura pública y el seguimiento.

Se adopta **Socket.IO** entre las opciones del original. La referencia de entrega propuesta es un juego de escritorio en español con cuatro clases, niveles 1–10, cuatro mapas, ocho misiones y un encuentro cooperativo final. Se incluyen el intercambio directo y las subastas mencionadas en el original. La zona de duelo requiere consentimiento de ambos jugadores. El reparto de funciones propuesto permite a GM preparar borradores y a ADMIN publicarlos.

Las cifras de contenido, rendimiento y recuperación son objetivos iniciales de planificación. En el bloque 01 se fija el perfil de hardware de referencia y se ratifican o ajustan los objetivos antes de medirlos. Los datos de muestra permiten probar un sistema antes de producir arte y contenido finales. El editor debe permitir que el staff cree y modifique mapas, sprites, NPC, objetos, misiones, clases y habilidades sin editar código.

## Arquitectura de referencia

| Componente | Implementación y responsabilidad |
| --- | --- |
| `packages/shared/` | TypeScript y Zod para contratos de contenido, entidades, estadísticas, eventos y validación. |
| `apps/server/` | Node.js, Fastify, Socket.IO y Prisma. El servidor decide movimiento, combate, permisos, economía y progreso. |
| `apps/client/` | Phaser 3, Vite y Tailwind. El navegador representa el mundo, captura entradas y muestra las respuestas del servidor. |
| `apps/studio-editor/` | React, Vite, Tailwind y Canvas o Phaser. Aplicación privada con JWT y comprobaciones de rol en el backend. |
| `packages/world-renderer/` | Capas y representación de personajes compartidas entre el cliente y la vista de mapas en Phaser. |
| PostgreSQL 17 y Redis | PostgreSQL conserva los datos duraderos. Redis gestiona sesiones efímeras, caché y notificaciones entre procesos. |
| `assets/` | Sistema de archivos local con recursos, mapas JSON y manifiestos versionados. Nginx sirve las revisiones públicas. |
| `docker-compose.yml` y `deploy/` | Ubuntu 26.04 LTS con Docker Compose y Nginx. Puertos internos 3000 para el cliente, 2567 para API y WebSocket, y 4000 para Studio. El acceso privado de staff emplea VPN o restricción de IP además de la autenticación de aplicación. |

## Cómo ejecutar y cerrar un micromilestone

1. Tomar la siguiente casilla en orden. Las referencias de bloque indican qué entregables reutiliza. Preparar la cuenta, mapa o dato de ejemplo que mencione la comprobación.
2. Implementar el cambio y reproducir el resultado escrito tras la flecha. Usar una prueba automatizada para reglas repetibles, dos sesiones para interacciones multijugador y una captura o registro para comportamiento visual u operativo.
3. Ejecutar la compilación y las pruebas afectadas. Marcar la casilla al disponer de evidencia y asociarla al identificador del hito en el commit o en el registro de prueba.
4. Conservar el flujo Git del plan original en el repositorio de implementación. Tras preparar y revisar los cambios del hito, sustituir el identificador y la descripción del ejemplo por los reales.

```bash
git add .
git diff --cached --stat
git commit -m "feat(MM-0001): definir el recorrido de la primera sesión"
git push origin main
```

El remoto real del proyecto es `https://github.com/GammaYoshimura/sherwood.git`. La preparación de Git se completa en el bloque 02. El primer commit puede incorporar las decisiones de alcance del bloque 01 que se hayan documentado antes de inicializar el repositorio.

<a id="fase-0"></a>

## Fase 0 · Cimientos e infraestructura

**Evidencia de salida.** Clon limpio, migración aplicada y pruebas de contratos en verde.

[01 · Alcance de la primera versión](#bloque-01) · [02 · Monorepo y flujo de entrega](#bloque-02) · [03 · Servicios locales y persistencia](#bloque-03) · [04 · Contratos del mundo y del protocolo](#bloque-04)

<a id="bloque-01"></a>

### 01 · Alcance de la primera versión

**Origen del bloque** — Ampliación del alcance. **Base de trabajo** — Punto de partida.

- [ ] **MM-0001** Delimitar la primera sesión → El recorrido dibujado une registro, elección de personaje, primera misión, combate, botín y entrega.
- [ ] **MM-0002** Fijar el catálogo inicial → El inventario de producción enumera aldea, taberna, bosque y cripta, con una función jugable para cada mapa.
- [ ] **MM-0003** Dibujar las conexiones del mundo → Cada conexión tiene origen, destino y punto de regreso identificados.
- [ ] **MM-0004** Definir la progresión inicial → La ficha de versión propone niveles 1 a 10 y señala el nivel previsto al entrar en la cripta.
- [ ] **MM-0005** Describir los cuatro arquetipos → Guerrero, Mago, Pícaro y Clérigo tienen un recurso, un papel y una habilidad distintiva.
- [ ] **MM-0006** Escribir el recorrido cooperativo → Dos personajes pueden formar grupo, combatir en la cripta y resolver el reparto de recompensas.
- [ ] **MM-0007** Delimitar las zonas de combate entre jugadores → La ficha del mundo identifica un área de duelo voluntario y los santuarios donde se impide el daño entre jugadores.
- [ ] **MM-0008** Fijar la unidad de moneda → La especificación usa enteros en cobre y muestra equivalencias de 100 cobres por plata y 100 platas por oro.
- [ ] **MM-0009** Establecer el objetivo de capacidad → El escenario inicial describe 100 conexiones simultáneas, con 40 personajes en un mismo mapa.
- [ ] **MM-0010** Definir los navegadores de entrega → La matriz de pruebas incluye escritorio con teclado y ratón, resolución mínima propuesta de 1280 × 720 y navegador por motor.
- [ ] **MM-0011** Acordar los objetivos de recuperación → La ficha de operación propone perder como máximo 15 minutos de datos y recuperar el servicio en 2 horas.
- [ ] **MM-0012** Preparar el guion de aceptación → Una lista de acciones y resultados permite a otra persona repetir la primera sesión desde una cuenta vacía.

<a id="bloque-02"></a>

### 02 · Monorepo y flujo de entrega

**Origen del bloque** — MM-001. **Base de trabajo** — [01](#bloque-01).

- [x] **MM-0013** Crear los espacios de trabajo → pnpm descubre apps/server, apps/client, apps/studio-editor y packages/shared desde la raíz.
- [ ] **MM-0014** Reservar el directorio de contenido → assets/ distingue fuentes, archivos compilados y ejemplos con una convención documentada.
- [x] **MM-0015** Fijar Node y pnpm → Una instalación desde un clon limpio usa las versiones declaradas y respeta el archivo de bloqueo.
- [x] **MM-0016** Configurar TypeScript común → Las cuatro unidades heredan comprobación estricta y resuelven los tipos compartidos.
- [ ] **MM-0017** Exponer comandos raíz de desarrollo → Cada aplicación arranca de forma independiente con un comando identificado.
- [x] **MM-0018** Configurar compilaciones de producción → Un comando raíz genera los tres artefactos y comprueba el paquete compartido.
- [ ] **MM-0019** Configurar formato y lint → Un archivo de ejemplo mal formateado produce un diagnóstico con ruta y línea.
- [ ] **MM-0020** Configurar el ejecutor de pruebas → Una prueba del paquete compartido corre desde la raíz y un fallo devuelve salida distinta de cero.
- [ ] **MM-0021** Crear la plantilla de variables → Cada servicio local tiene sus variables y valores de ejemplo identificables.
- [x] **MM-0022** Excluir secretos y temporales → Git ignora credenciales locales, cachés y resultados de compilación según el listado de archivos.
- [x] **MM-0023** Inicializar el repositorio de trabajo → La rama main existe y el esqueleto inicial está versionado y compila.
- [x] **MM-0024** Configurar el remoto del proyecto → git remote get-url origin apunta a https://github.com/GammaYoshimura/sherwood.git.
- [ ] **MM-0025** Establecer el patrón de commit por hito → Un registro de muestra vincula identificador MM, cambio acotado y verificación ejecutada.
- [ ] **MM-0026** Crear la integración continua → Un cambio de muestra dispara instalación reproducible, lint, tipos, pruebas y compilación.
- [x] **MM-0027** Documentar el arranque local → Una segunda instalación llega a las tres aplicaciones siguiendo el README desde un directorio vacío.

<a id="bloque-03"></a>

### 03 · Servicios locales y persistencia

**Origen del bloque** — MM-002. **Base de trabajo** — [02](#bloque-02).

- [x] **MM-0028** Definir PostgreSQL 17 en Compose → La comprobación de salud pasa y una conexión local ejecuta SELECT 1.
- [ ] **MM-0029** Definir Redis en Compose → La instancia responde PONG en la red prevista y vuelve a aceptar conexiones tras reiniciar.
- [ ] **MM-0030** Persistir PostgreSQL en un volumen → Una fila de prueba sigue presente después de recrear el contenedor.
- [x] **MM-0031** Aislar los servicios de datos → El servidor de juego alcanza ambas bases a través de la red interna de Compose.
- [x] **MM-0032** Conectar Prisma al servidor → El cliente generado realiza una consulta con la configuración del entorno de prueba.
- [x] **MM-0033** Modelar User y su rol → Una cuenta nueva tiene rol PLAYER y la columna admite también GM y ADMIN.
- [x] **MM-0034** Modelar Character y su propietario → Un usuario puede tener dos personajes y cada ficha referencia exactamente a su dueño.
- [x] **MM-0035** Elegir la clave normalizada de identidad → Dos altas equivalentes según la regla de mayúsculas entran en conflicto por restricción de base de datos.
- [x] **MM-0036** Versionar la migración inicial → Una base vacía llega al esquema de referencia con el historial de migraciones.
- [ ] **MM-0037** Crear datos de demostración → La semilla local produce los mismos identificadores al aplicarla dos veces.
- [ ] **MM-0038** Aislar los datos de pruebas → Dos ejecuciones simultáneas reciben bases o esquemas independientes.
- [ ] **MM-0039** Probar la transacción de alta de personaje → Un fallo intermedio revierte tanto la ficha como sus registros iniciales.
- [ ] **MM-0040** Implementar disponibilidad del servidor → El chequeo de preparación identifica qué dependencia obligatoria está caída.
- [ ] **MM-0041** Probar recuperación de conexiones → Tras reiniciar PostgreSQL, la siguiente consulta del servidor vuelve a completarse.

<a id="bloque-04"></a>

### 04 · Contratos del mundo y del protocolo

**Origen del bloque** — MM-003. **Base de trabajo** — [03](#bloque-03).

- [ ] **MM-0042** Definir identificadores compartidos → Las pruebas distinguen ID de entidad en ejecución, plantilla de contenido y personaje persistido.
- [ ] **MM-0043** Definir Entity y Stats → Un personaje de muestra valida posición, mapa, recursos y estadísticas base.
- [ ] **MM-0044** Definir MapSchema y TileLayer → Un mapa de prueba de 3 × 2 valida seis celdas por capa y rechaza una dimensión incoherente.
- [ ] **MM-0045** Definir las referencias de tileset → Un ejemplo transforma índice local y conjunto de teselas en una referencia inequívoca.
- [ ] **MM-0046** Definir NPCDefinition → El validador acepta facción y comportamiento conocidos y señala el campo inválido de una plantilla incorrecta.
- [ ] **MM-0047** Definir ItemDefinition → Una poción y una coraza pasan sus respectivas reglas de tipo y campos obligatorios.
- [ ] **MM-0048** Definir QuestDefinition → Una misión con dos objetivos conserva sus tipos y referencias al serializarse.
- [ ] **MM-0049** Definir clases y habilidades → El contrato admite coste, recurso, alcance y nivel mínimo con unidades explícitas.
- [ ] **MM-0050** Modelar NetworkEvents → Cada mensaje de entrada y salida incluye nombre, dirección y esquema de datos.
- [x] **MM-0051** Separar las vistas públicas de entidad → El mensaje que recibe otro jugador contiene apariencia y posición y excluye inventario privado.
- [ ] **MM-0052** Establecer la versión del protocolo → Una conexión incompatible recibe un motivo de rechazo que el cliente puede mostrar.
- [ ] **MM-0053** Definir errores de dominio → Cliente y Studio traducen un mismo código de ejemplo a un mensaje comprensible.
- [ ] **MM-0054** Crear ejemplos de ida y vuelta → Los ejemplos JSON válidos conservan los datos al cargarse, guardarse y volver a validarse.
- [ ] **MM-0055** Definir el manifiesto de contenido → Un manifiesto de ejemplo identifica la versión, los mapas y las huellas de sus recursos.

<a id="fase-1"></a>

## Fase 1 · Primer mundo multijugador

**Evidencia de salida.** Grabación a dos navegadores y comprobación de posición tras reconectar.

[05 · Servidor autoritativo y salas](#bloque-05) · [06 · Cuentas y personajes](#bloque-06) · [07 · Cliente web y primer acceso](#bloque-07) · [08 · Movimiento multijugador](#bloque-08)

<a id="bloque-05"></a>

### 05 · Servidor autoritativo y salas

**Origen del bloque** — MM-004. **Base de trabajo** — [04](#bloque-04).

- [x] **MM-0056** Crear la aplicación Fastify → Un proceso local atiende la ruta de salud y cierra el puerto al apagarse.
- [ ] **MM-0057** Montar Socket.IO en el servidor → Un cliente de prueba establece una conexión y recibe la versión del protocolo.
- [ ] **MM-0058** Crear una sala por instancia de mapa → Dos mapas con el mismo tipo de entidad mantienen listados de ocupantes independientes.
- [ ] **MM-0059** Implementar el reloj de simulación → Un reloj de prueba ejecuta exactamente veinte pasos en un segundo simulado.
- [ ] **MM-0060** Acotar la recuperación de ticks atrasados → Una pausa del proceso no genera una cola de pasos que crezca indefinidamente.
- [x] **MM-0061** Asignar identificadores de entidad → Dos altas simultáneas reciben identificadores diferentes dentro de la instancia.
- [x] **MM-0062** Procesar intenciones en el tick → Una entrada recibida entre dos pasos modifica el mundo en el siguiente paso elegible.
- [ ] **MM-0063** Emitir la instantánea inicial → Un cliente nuevo reconstruye mapa, tick y entidades visibles a partir de un único mensaje inicial.
- [ ] **MM-0064** Emitir cambios incrementales → Mover una entidad deja intactas las demás en el estado reconstruido del cliente.
- [x] **MM-0065** Retirar una entidad desconectada → Los observadores reciben una sola baja y desaparece la entidad de la sala.
- [ ] **MM-0066** Reanudar una conexión interrumpida → Un ticket válido permite recuperar el personaje y obtener una instantánea completa.
- [ ] **MM-0067** Cerrar salas vacías → Una sala sin jugadores libera sus temporizadores tras el plazo configurado.
- [ ] **MM-0068** Instrumentar el ciclo → La telemetría muestra duración de paso, retraso, población y longitud de cola por instancia.
- [ ] **MM-0069** Probar aislamiento entre mapas → Dos clientes en mapas distintos reciben únicamente eventos de su propia sesión o mapa.

<a id="bloque-06"></a>

### 06 · Cuentas y personajes

**Origen del bloque** — MM-005. **Base de trabajo** — [05](#bloque-05).

- [x] **MM-0070** Registrar una cuenta → POST /api/auth/register crea un usuario PLAYER y devuelve el resultado previsto.
- [x] **MM-0071** Guardar la credencial de forma segura → La fila de prueba contiene un hash de contraseña con sal y permite verificar la clave correcta.
- [x] **MM-0072** Validar el formulario de alta en el servidor → Una dirección inválida devuelve un error de campo y deja intacto el número de cuentas.
- [x] **MM-0073** Resolver altas simultáneas → Dos solicitudes equivalentes generan una sola cuenta y una respuesta de conflicto.
- [x] **MM-0074** Iniciar sesión → POST /api/auth/login entrega una sesión válida a la credencial correcta.
- [ ] **MM-0075** Validar el JWT en el servidor → Un token fuera de vigencia produce una respuesta de sesión caducada en la ruta protegida.
- [x] **MM-0076** Renovar una sesión → La renovación rota el identificador de refresco y el anterior pierde validez.
- [x] **MM-0077** Cerrar sesión → El identificador revocado deja de servir para restablecer la conexión de juego.
- [x] **MM-0078** Limitar intentos repetidos de identificación → Una prueba controlada activa una espera temporal y el acceso se recupera al vencerla.
- [x] **MM-0079** Crear un personaje → Una ficha válida conserva propietario, nombre, clase y apariencia permitida.
- [x] **MM-0080** Listar personajes de la cuenta → Dos propietarios ven listas distintas con sus propios personajes.
- [x] **MM-0081** Validar nombres y cupos → El límite por cuenta y la unicidad de nombre se mantienen en dos peticiones simultáneas.
- [x] **MM-0082** Seleccionar un personaje en el servidor → La entrada al mapa comprueba propiedad y devuelve el punto de aparición de la ficha.
- [x] **MM-0083** Resolver la doble conexión del personaje → Dos sesiones que seleccionan la misma ficha dejan una única entidad activa según la regla documentada.
- [x] **MM-0084** Borrar un personaje con confirmación → Una confirmación válida retira la ficha del selector y repetir la solicitud conserva el mismo resultado.
- [ ] **MM-0085** Recuperar acceso a una cuenta → Un enlace de prueba de un solo uso permite cambiar la clave, caduca y revoca las sesiones previas.

<a id="bloque-07"></a>

### 07 · Cliente web y primer acceso

**Origen del bloque** — MM-006. **Base de trabajo** — [06](#bloque-06).

- [x] **MM-0086** Arrancar Phaser 3 con Vite → La compilación carga una escena de prueba en el navegador sin errores de inicialización.
- [ ] **MM-0087** Montar la interfaz HTML sobre el lienzo → El panel Tailwind recibe foco y el lienzo conserva su tamaño al abrirse.
- [x] **MM-0088** Crear la pantalla de registro → Un alta válida avanza a la siguiente pantalla y un error aparece junto al campo correspondiente.
- [x] **MM-0089** Crear la pantalla de acceso → Un usuario registrado puede entrar con teclado y volver a intentarlo tras una credencial incorrecta.
- [x] **MM-0090** Crear el selector de personajes → El selector distingue cuenta vacía, carga en curso y lista con dos fichas.
- [x] **MM-0091** Crear el formulario de personaje → Cambiar clase y apariencia actualiza el resumen que se enviará al servidor.
- [x] **MM-0092** Añadir la confirmación de borrado → Cancelar conserva la ficha y confirmar actualiza la lista desde el servidor.
- [x] **MM-0093** Implementar la entrada al mundo → La escena de juego se activa tras recibir la instantánea del personaje seleccionado.
- [ ] **MM-0094** Gestionar la sesión caducada → Volver desde una pestaña inactiva muestra acceso de nuevo cuando la renovación ya no es válida.
- [ ] **MM-0095** Mostrar pérdida de conexión → El estado cambia de conectado a reconectando y desaparece al recuperar la sesión.
- [x] **MM-0096** Implementar salida al selector → Salir libera listeners y permite entrar con otra ficha sin duplicar mensajes.
- [ ] **MM-0097** Mostrar el progreso de carga inicial → La pantalla identifica el recurso en curso y permite reintentar un fallo de descarga.

<a id="bloque-08"></a>

### 08 · Movimiento multijugador

**Origen del bloque** — MM-007. **Base de trabajo** — [07](#bloque-07).

- [x] **MM-0098** Dibujar la cuadrícula de prueba → Dos clientes muestran el mismo origen y referencian igual una celda marcada.
- [x] **MM-0099** Capturar WASD como intención → Mantener y soltar una tecla produce inicio y fin del desplazamiento correspondiente.
- [x] **MM-0100** Enviar secuencias de entrada → Cada intención lleva un número creciente y el servidor confirma la última procesada.
- [x] **MM-0101** Aplicar velocidad autoritativa → Un segundo de entrada recorre la distancia prevista por la velocidad de la ficha.
- [x] **MM-0102** Normalizar las diagonales → Un trayecto diagonal y uno recto de igual duración tienen la misma longitud.
- [x] **MM-0103** Resolver colisión con pared → Una ficha que camina contra una celda bloqueada termina en el borde transitable.
- [x] **MM-0104** Respetar límites de mapa → Intentar salir por cada uno de los cuatro lados conserva coordenadas válidas.
- [x] **MM-0105** Implementar destino por clic → Pulsar una celda accesible genera un recorrido hasta ella que respeta las colisiones del servidor.
- [ ] **MM-0106** Resolver destinos inalcanzables → Pulsar dentro de un recinto cerrado finaliza la petición con una indicación visible.
- [x] **MM-0107** Cancelar la ruta con el teclado → Una pulsación de WASD interrumpe el recorrido automático antes de ejecutar el siguiente tramo.
- [x] **MM-0108** Interpolar personajes remotos → Dos instantáneas conocidas producen la posición intermedia esperada en el fotograma de prueba.
- [ ] **MM-0109** Reconciliar el personaje local → Tras una corrección del servidor se reaplican solo las intenciones aún pendientes.
- [x] **MM-0110** Ignorar entradas duplicadas y antiguas → Reenviar una secuencia ya confirmada deja la posición final intacta.
- [x] **MM-0111** Recuperar posición al reconectar → Al volver durante un desplazamiento el cliente muestra las coordenadas de la nueva instantánea.
- [ ] **MM-0112** Probar la sesión a dos jugadores → Dos navegadores recorren el mapa, chocan con la misma pared y observan la retirada del otro al salir.

Con **Espacio**, el servidor elige entre un salto normal y una voltereta visible para los jugadores cercanos. Las dos animaciones conservan las reglas de movimiento y colisión. [Prueba de movimiento multijugador](apps/server/test/world.test.mjs)

<a id="fase-2"></a>

## Fase 2 · Sherwood Studio

**Evidencia de salida.** Un GM prepara un borrador, un ADMIN lo publica y una reversión recupera la versión anterior.

[09 · Studio privado y permisos](#bloque-09) · [10 · Biblioteca de sprites y tilesets](#bloque-10) · [11 · Editor visual de mapas](#bloque-11) · [12 · Editor de objetos y equipo](#bloque-12) · [13 · Editor de NPC, botín y apariciones](#bloque-13) · [14 · Editor de misiones y diálogos](#bloque-14) · [15 · Editor de clases y habilidades](#bloque-15) · [16 · Publicación en vivo y versiones](#bloque-16)

<a id="bloque-09"></a>

### 09 · Studio privado y permisos

**Origen del bloque** — MM-008. **Base de trabajo** — [08](#bloque-08).

- [x] **MM-0113** Crear la aplicación React del Studio → La compilación de Vite produce un artefacto independiente que abre en el puerto interno 4000.
- [x] **MM-0114** Implementar acceso de staff → Una cuenta GM autenticada llega al panel y una cuenta PLAYER ve la denegación correspondiente.
- [ ] **MM-0115** Centralizar autorización del backend → Las rutas de lectura y escritura del Studio devuelven la respuesta prevista para anónimo, PLAYER, GM y ADMIN.
- [x] **MM-0116** Definir la matriz de capacidades → El documento de roles enumera consulta, borrador, publicación, reversión y administración de roles.
- [ ] **MM-0117** Aplicar privilegios a las acciones → Un GM puede editar borradores y un ADMIN puede publicar de acuerdo con la matriz propuesta.
- [x] **MM-0118** Refrescar permisos durante la sesión → La siguiente operación de un usuario degradado de GM a PLAYER se rechaza en el servidor.
- [x] **MM-0119** Construir la navegación de módulos → Assets, mapas, NPC, objetos, misiones y clases tienen una vista accesible desde la barra lateral.
- [x] **MM-0120** Implementar listas buscables → Buscar una plantilla por nombre devuelve la ficha y conserva el filtro al regresar de la edición.
- [x] **MM-0121** Detectar cambios pendientes → Abandonar una ficha modificada ofrece guardar, descartar o permanecer en ella.
- [x] **MM-0122** Controlar ediciones concurrentes → Dos editores que parten de la misma revisión pueden identificar y resolver el segundo guardado en conflicto.
- [x] **MM-0123** Registrar cambios del staff → Cada guardado deja autor, fecha, objeto y revisión anterior y nueva en el registro.
- [ ] **MM-0124** Separar rutas públicas y privadas → El juego público carga el catálogo publicado y las rutas de borrador requieren una sesión de staff vigente.
- [x] **MM-0125** Probar la frontera de distribución → Una instalación con solo el cliente público puede jugar sin descargar el código del editor.

<a id="bloque-10"></a>

### 10 · Biblioteca de sprites y tilesets

**Origen del bloque** — MM-009. **Base de trabajo** — [09](#bloque-09).

**Disponible en desarrollo.** El módulo Recursos incluye la hoja «Aprendiz de prueba», con cinco fotogramas y las acciones preconfiguradas. La sustitución de imágenes publicadas y la protección de referencias quedan pendientes del flujo de publicación y de los editores de contenido. [Pruebas de la biblioteca](https://github.com/GammaYoshimura/sherwood/actions/runs/46067426625)

- [x] **MM-0126** Subir una imagen PNG → POST /studio/assets/upload acepta una imagen válida y devuelve un identificador estable.
- [x] **MM-0127** Validar el tipo de imagen → Un archivo de prueba cuyo contenido no corresponde a PNG devuelve un diagnóstico legible.
- [x] **MM-0128** Aplicar límites de archivo y píxeles → Dos muestras que superan cada límite se rechazan antes de añadir una entrada al catálogo.
- [x] **MM-0129** Generar rutas internas para los archivos → Dos imágenes de igual nombre original se guardan sin sobrescribirse.
- [x] **MM-0130** Crear miniaturas → La biblioteca muestra una miniatura con la relación de aspecto de cada fuente.
- [x] **MM-0131** Filtrar por uso → Elegir iconos, personajes o tilesets reduce la lista a imágenes de la categoría solicitada.
- [x] **MM-0132** Elegir cuadrícula de fotogramas → Las muestras de 16, 32 y 64 píxeles muestran límites de celda correctos.
- [x] **MM-0133** Ajustar margen y separación → Una hoja con margen de dos píxeles recorta el primer y último fotograma en el lugar previsto.
- [x] **MM-0134** Definir una animación → Una secuencia conserva nombre, fotogramas, velocidad y modo de repetición.
- [x] **MM-0135** Previsualizar acciones → El visor reproduce idle, walk, attack, cast y die y se detiene al final de una acción configurada sin bucle.
- [x] **MM-0136** Configurar el punto de anclaje → Cambiar el origen del sprite mantiene sus pies alineados con la marca de prueba.
- [x] **MM-0137** Guardar metadatos JSON → Al volver a abrir el recurso se recuperan cuadrícula, origen y secuencias.
- [ ] **MM-0138** Administrar la procedencia de recursos → La ficha muestra autor, licencia y fuente de cada recurso marcado para publicación.
- [ ] **MM-0139** Sustituir una revisión de imagen → Un borrador con arte nuevo conserva el identificador lógico y el publicado mantiene su imagen previa.
- [ ] **MM-0140** Proteger recursos en uso → El editor identifica los mapas u objetos afectados antes de retirar una imagen referenciada.

<a id="bloque-11"></a>

### 11 · Editor visual de mapas

**Origen del bloque** — MM-010. **Base de trabajo** — [10](#bloque-10).

- [x] **MM-0141** Crear y nombrar un mapa → Una ficha nueva conserva ID, dimensiones y tamaño de tesela al reabrirse.
- [x] **MM-0142** Cargar la paleta de teselas → Elegir un tileset permite seleccionar exactamente la tesela indicada por el cursor.
- [x] **MM-0143** Implementar zoom y desplazamiento → El pincel sigue señalando la celda correcta después de ampliar y mover la vista.
- [x] **MM-0144** Pintar la capa de suelo → Una pincelada de tres celdas persiste al recargar el borrador.
- [x] **MM-0145** Pintar decoración baja → Un objeto decorativo usa una capa independiente y deja intacta la tesela de suelo.
- [x] **MM-0146** Editar colisiones → Alternar una celda cambia su valor transitable y su marca visual.
- [x] **MM-0147** Pintar la capa superior → Una copa de árbol aparece sobre el muñeco de previsualización.
- [x] **MM-0148** Delimitar zonas lógicas → Santuario, PvP y disparador de transición conservan su contorno y su tipo.
- [x] **MM-0149** Implementar el bote de pintura → Un relleno de prueba cubre solo la región contigua con el mismo valor.
- [x] **MM-0150** Implementar el borrador por capa → Borrar una copa conserva suelo, decoración inferior y colisión.
- [x] **MM-0151** Seleccionar rectángulos → Copiar y pegar un área parcialmente fuera del lienzo respeta las dimensiones del mapa.
- [x] **MM-0152** Deshacer y rehacer operaciones → Un trazo y un relleno se pueden revertir por separado y restaurar en orden.
- [x] **MM-0153** Colocar portales → Cada puerta conserva mapa, celda de destino y orientación de llegada.
- [x] **MM-0154** Colocar puntos de inicio → El validador señala un inicio bloqueado e identifica su celda.
- [x] **MM-0155** Configurar prioridades de zonas solapadas → La previsualización indica qué regla se aplicará en una celda compartida por dos zonas.
- [x] **MM-0156** Guardar el mapa en el servidor → El borrador se recupera como maps/{map_id}.json dentro de su revisión.
- [x] **MM-0157** Previsualizar con el renderizador del juego → Una escena de referencia muestra el mismo orden de capas en Studio y en Phaser.

En desarrollo, abre **Claro de prueba** desde **Mapas**. Sobre el lienzo puedes encender el personaje de prueba y pasar sobre una copa, o inspeccionar el solapamiento entre el santuario y la zona PvP en la celda (3, 2). El portal de (18, 12) apunta a **Sendero de prueba**. Ambos usan el [tileset original de demostración](assets/examples/studio-claro.png).

**Redimensionar mapa** amplía o recorta los bordes derecho e inferior del borrador, con un máximo de 64 × 64 celdas. Las capas y los objetos conservan sus coordenadas. El editor protege las celdas ocupadas y el servidor valida los destinos de portales entre mapas antes de guardar. El cambio admite deshacer y rehacer.

**Vista de juego** abre el borrador actual en Phaser, con los cambios pendientes. Pulsa una celda libre o enfoca el mapa y usa las flechas para mover al personaje. En Chromium se comprobó que aparece sobre el suelo y la decoración inferior, se oculta bajo las copas y conserva su posición al pulsar una celda bloqueada.

La misma ventana permite alternar entre **Cenital 2D**, **Isométrica** y **2.5D con relieve**. Las tres vistas comparten el borrador, la posición del personaje y las colisiones. La isométrica proyecta el terreno en rombos. La variante con relieve sitúa la decoración en vertical y la ordena con el personaje según su posición. Sirve para evaluar la perspectiva con los recursos actuales.

El cliente multijugador de desarrollo usa **2.5D con relieve** en el claro de prueba. Las flechas y WASD siguen la orientación de la pantalla. Los clics se convierten a las coordenadas del mundo antes de enviarse al servidor.

Se comprobó el recorrido de edición, guardado y reapertura en Chromium. Las pruebas versionadas cubren [herramientas y prioridades](apps/studio-editor/test/map-tools.test.mjs) y [permisos, persistencia y exportación por revisión](apps/server/test/studio-maps.integration.mjs).

<a id="bloque-12"></a>

### 12 · Editor de objetos y equipo

**Origen del bloque** — MM-011. **Base de trabajo** — [10](#bloque-10).

- [x] **MM-0158** Dar de alta una plantilla de objeto → El editor conserva ID, nombre, descripción e icono elegido desde la biblioteca.
- [x] **MM-0159** Configurar rareza → Común, raro, épico y legendario sobreviven a un guardado y aparecen en la previsualización.
- [x] **MM-0160** Elegir el tipo de objeto → Arma, armadura, consumible, material y objeto de misión muestran los campos pertinentes.
- [x] **MM-0161** Definir apilamiento → Una plantilla admite un máximo positivo y el editor señala un límite inferior a uno.
- [x] **MM-0162** Vincular la ranura de equipo → Una coraza ofrece pecho y el formulario detecta una asignación incoherente.
- [x] **MM-0163** Editar bonificaciones → Fuerza, intelecto, aguante, armadura y velocidad de ataque conservan valor y unidad al reabrir.
- [x] **MM-0164** Configurar requisitos de uso → Una pieza conserva clase permitida y nivel mínimo elegido.
- [x] **MM-0165** Configurar un consumible → Una poción guarda efecto de curación, cantidad y reutilización.
- [x] **MM-0166** Elegir la apariencia equipada → La previsualización superpone el recurso equipado en la posición definida.
- [x] **MM-0167** Configurar comerciabilidad → El editor distingue equipo ligado, mercancía intercambiable y objeto de misión.
- [x] **MM-0168** Asignar valores de tienda → La previsualización muestra precios de compra y venta a partir de enteros en cobre.
- [x] **MM-0169** Duplicar una plantilla → La copia recibe otro ID y editarla conserva los valores del original.
- [x] **MM-0170** Previsualizar la ficha pública → La descripción del objeto muestra los mismos modificadores y requisitos que los datos guardados.

En desarrollo, abre **Coraza del claro** para ver las bonificaciones y desplazar su apariencia sobre el maniquí. **Poción de brezo** muestra el efecto de curación y el tiempo de reutilización. La opción **Duplicar plantilla** parte de una revisión guardada y abre una ficha independiente. Ambas plantillas son borradores del Studio. [Pruebas de tipos, recursos y persistencia](apps/server/test/studio-items.integration.mjs)

<a id="bloque-13"></a>

### 13 · Editor de NPC, botín y apariciones

Avance reciente: cada NPC puede tener un saludo editable. Al publicar el mapa, el juego permite seleccionarlo y pulsar E para hablar; el servidor comprueba que exista, sea amistoso o neutral y esté cerca. La conversación de saludo aún no es un sistema de misiones.

La publicación incluye nivel, salud, ataque, armadura y tabla de botín del NPC. Existe una primera simulación de combate, muerte y recogida; el progreso de misiones sigue pendiente.

El servidor mantiene una presencia y salud por punto de NPC publicado y envía el estado cercano a los jugadores. Se puede seleccionar un enemigo hostil o neutral y atacarlo con la tecla 2 a corta distancia; el servidor comprueba alcance, armadura y tiempo entre golpes, y reaparece tras los segundos configurados si son mayores que cero. Los agresivos hostiles detectan y persiguen; los neutrales responden al ser atacados. Los NPC móviles calculan rutas para perseguir y volver al origen, con búsqueda limitada a 2048 celdas y actualización periódica; si derrotan al jugador, este reaparece en el inicio del mapa con salud completa y tres segundos de protección. Es un primer combate: faltan comprobaciones de navegación, patrullas y misiones; el estado de los NPC no persiste al reiniciar y solo se crea una entidad por punto.

Studio permite definir alcance de ataque, tiempo máximo de persecución y velocidad de retorno, además de actitud, velocidad, percepción y radio de retorno. Las publicaciones nuevas incluyen esas reglas; falta implementar su ejecución autoritativa y la reacción neutral al recibir un ataque.

**Origen del bloque** — MM-012. **Base de trabajo** — [11](#bloque-11), [12](#bloque-12).

- [x] **MM-0171** Crear una plantilla de NPC → Nombre, título y sprite reaparecen al abrir la ficha de un vendedor.
- [x] **MM-0172** Definir la facción → Amistoso, neutral y hostil tienen reglas visibles en la previsualización.
- [x] **MM-0173** Editar recursos y nivel → El formulario conserva nivel, salud, maná y estadísticas y señala valores imposibles.
- [x] **MM-0174** Asignar comportamiento → Estático, patrulla y agresivo presentan sus parámetros específicos.
- [x] **MM-0175** Dibujar una patrulla → El autor puede ordenar al menos tres puntos y leer sus coordenadas al reabrir el mapa.
- [x] **MM-0176** Editar radios de IA → La vista de mapa dibuja los radios de percepción y retorno en la escala correcta.
- [x] **MM-0177** Crear una tabla de botín → La nueva tabla tiene un ID seleccionable desde una plantilla hostil.
- [x] **MM-0178** Configurar el porcentaje de caída → El control acepta 0,01 % y 100 % y conserva ambos valores sin redondearlos a cero.
- [x] **MM-0179** Configurar cantidades de caída → Los límites mínimo y máximo se guardan y un intervalo invertido produce un error.
- [x] **MM-0180** Definir cómo se combinan las tiradas → El editor distingue entradas independientes y grupos de elección con una previsualización de muestra.
- [x] **MM-0181** Asignar una tabla al NPC → La ficha permite navegar desde el enemigo hasta las plantillas de sus objetos.
- [x] **MM-0182** Colocar un punto de aparición → Un clic en una celda válida guarda referencia de NPC, mapa y posición.
- [x] **MM-0183** Configurar reaparición → El punto conserva segundos de espera y número máximo de entidades vivas.
- [x] **MM-0184** Validar referencias de aparición → Una plantilla retirada deja un diagnóstico con mapa y coordenadas del punto afectado.

En desarrollo, abre **Claro con NPC** y elige la herramienta **NPC**. Selecciona **Vigía del sendero** para ver sus puntos de patrulla y **Saqueador del brezo** para ver los radios. En **NPC y enemigos → Tablas de botín**, **Alijo del brezo** ofrece una tirada de muestra. Las fichas y el mapa son borradores del Studio. [Prueba de NPC, botín y apariciones](apps/server/test/studio-encounters.integration.mjs)

<a id="bloque-14"></a>

### 14 · Editor de misiones y diálogos

**Origen del bloque** — MM-013. **Base de trabajo** — [13](#bloque-13).

- [x] **MM-0185** Crear la ficha narrativa → Título, historia y nivel requerido se conservan en un borrador nuevo.
- [x] **MM-0186** Asignar NPC inicial y final → Una misión puede empezar en la aldea y terminar con otro personaje del bosque.
- [x] **MM-0187** Encadenar misiones → La misión siguiente referencia como requisito el ID estable de la anterior.
- [x] **MM-0188** Detectar ciclos de requisitos → Un ciclo de tres misiones bloquea la validación y muestra la cadena implicada.
- [x] **MM-0189** Crear un objetivo de derrotar → El autor elige plantilla de enemigo y cantidad positiva.
- [x] **MM-0190** Crear un objetivo de recolectar → La ficha identifica objeto, cantidad y política de consumo al entregar.
- [x] **MM-0191** Crear un objetivo de conversación → El objetivo guarda el NPC o nodo de diálogo que acredita la conversación.
- [x] **MM-0192** Crear un objetivo de exploración → Una zona del editor de mapas queda vinculada al objetivo y se puede localizar desde la ficha.
- [x] **MM-0193** Configurar XP y dinero → La vista previa expresa ambas recompensas por separado y conserva su valor al guardar.
- [x] **MM-0194** Configurar objetos fijos y a elegir → Una misión de muestra presenta un objeto fijo y dos alternativas excluyentes.
- [x] **MM-0195** Crear nodos de diálogo → Una conversación inicial ofrece dos respuestas con destinos distintos.
- [x] **MM-0196** Validar enlaces de conversación → Una respuesta sin destino identifica el nodo y bloquea el guardado del borrador.
- [x] **MM-0197** Previsualizar con estados simulados → La misma conversación muestra textos para misión disponible, en curso y entregable.
- [x] **MM-0198** Mostrar el uso cruzado de una misión → La vista de referencias localiza sus NPC, zonas, objetivos y sucesoras.

En desarrollo, abre **Misiones → Huellas en el brezo**. En **Vista de jugador** puedes recorrer dos ramas y cambiar el estado simulado. En **Referencias** puedes localizar **Linde del sendero** en el mapa **Claro con NPC** y abrir la misión que sigue, **El rastro del alijo**. La publicación de contenido queda en el [bloque 16](#bloque-16) y la ejecución de misiones en el [bloque 24](#bloque-24). [Prueba de misiones y diálogos](apps/server/test/studio-quests.integration.mjs)

<a id="bloque-15"></a>

### 15 · Editor de clases y habilidades

Avance: al volver a publicar el mundo, las clases incluidas en orígenes aportan al juego su salud, recurso y capacidad iniciales. La barra incorpora una recuperación provisional en la tecla 1: el servidor valida salud, coste y tiempo de espera. Aún faltan combate, daño, persistencia de salud y publicación de habilidades configurables; por tanto esta acción todavía no constituye el sistema de habilidades de Studio.

Las clases admiten aguante inicial y crecimiento previsto; al publicar, cada punto inicial aporta provisionalmente 10 puntos de salud máxima. Las clases anteriores conservan aguante cero hasta que se editen. La progresión por nivel todavía no se aplica en el juego.

El jugador puede abrir una ficha con aguante, fuerza, agilidad e intelecto iniciales publicados. Las versiones anteriores que no incluyan esos valores muestran un guion hasta volver a publicar; los atributos distintos del aguante todavía no modifican el combate.

**Origen del bloque** — MM-008, MM-021. **Base de trabajo** — [12](#bloque-12), [14](#bloque-14).

- [x] **MM-0199** Crear una plantilla de clase → El editor guarda ID, nombre, icono y recurso principal.
- [x] **MM-0200** Editar atributos iniciales → La vista previa calcula la ficha de nivel uno con los valores del borrador.
- [x] **MM-0201** Configurar crecimiento por nivel → El editor muestra los atributos previstos para niveles 1, 5 y 10.
- [x] **MM-0202** Editar la curva de experiencia → Una tabla de diez niveles identifica el XP acumulado y valida que los umbrales crezcan.
- [x] **MM-0203** Crear una habilidad dirigida → Una ficha conserva tipo de objetivo, alcance y coste con sus unidades.
- [x] **MM-0204** Configurar lanzamiento y recuperación → Tiempo de lanzamiento, reutilización propia y GCD se mantienen separados al guardar.
- [x] **MM-0205** Seleccionar un efecto admitido → El formulario acepta daño físico, mágico, curación o estado temporal con campos específicos.
- [x] **MM-0206** Definir una política de acumulación → El efecto conserva límite de acumulaciones y regla de renovación de duración.
- [ ] **MM-0207** Asignar recursos visuales y sonoros → La previsualización enlaza icono, animación y referencia de audio de muestra.
- [ ] **MM-0208** Vincular desbloqueos por nivel → La clase lista cada habilidad en su nivel de aprendizaje.
- [ ] **MM-0209** Validar combinaciones de clase → Una habilidad cuyo coste supera el recurso posible de la clase genera un diagnóstico.
- [ ] **MM-0210** Clonar un arquetipo para pruebas → La copia admite cambios de crecimiento sin modificar la clase de referencia.

<a id="bloque-16"></a>

### 16 · Publicación en vivo y versiones

**Origen del bloque** — MM-014. **Base de trabajo** — [11](#bloque-11), [12](#bloque-12), [13](#bloque-13), [14](#bloque-14), [15](#bloque-15).

- [ ] **MM-0211** Crear una revisión candidata → El Studio reúne los borradores elegidos en un manifiesto inmutable con ID de versión.
- [ ] **MM-0212** Validar el catálogo completo → Un mapa con una referencia rota detiene la publicación e indica archivo y campo.
- [ ] **MM-0213** Comparar versiones → El panel enumera altas, cambios y retiradas antes de confirmar la publicación.
- [ ] **MM-0214** Clasificar cambios de compatibilidad → Una misión activa con un objetivo retirado requiere una regla de migración o conservar la revisión anterior.
- [ ] **MM-0215** Construir el paquete de contenido → Un directorio de versión contiene JSON y recursos con las huellas del manifiesto.
- [ ] **MM-0216** Precargar la revisión en el servidor → Una sala de prueba abre el paquete y valida sus índices antes de anunciar disponibilidad.
- [x] **MM-0217** Conmutar la versión de forma atómica → Los lectores obtienen íntegramente el manifiesto anterior o el nuevo en un ensayo concurrente.
- [ ] **MM-0218** Notificar el cambio de versión → Cada proceso de juego recibe el aviso de publicación con el identificador correcto.
- [ ] **MM-0219** Recuperar avisos perdidos → Un proceso que vuelve tras la publicación compara su versión y alcanza la revisión activa.
- [ ] **MM-0220** Aplicar cambios de colisión en vivo → Una ficha que ocupaba una celda recién bloqueada reaparece en una celda transitable de la misma zona.
- [ ] **MM-0221** Actualizar recursos del cliente → Dos clientes conectados ven el nuevo sprite después de descargar la revisión.
- [ ] **MM-0222** Conservar la sesión durante la publicación → Un jugador en combate y otro con un diálogo abierto siguen conectados y con estado coherente.
- [ ] **MM-0223** Revertir a una revisión conocida → El panel reactiva la versión previa y una sala nueva carga sus referencias completas.
- [ ] **MM-0224** Registrar publicación y reversión → El historial identifica autor, motivo, versión anterior y versión resultante.
- [ ] **MM-0225** Probar un fallo a mitad de publicación → Interrumpir la preparación deja disponible la revisión previa y permite reintentar sin mezclar archivos.

En **Mapas**, el Studio muestra la revisión que está en juego y la del borrador. Con **Publicar versión**, un administrador guarda los cambios pendientes y los pone en juego en una sola acción. El cliente muestra la revisión que cargó al entrar. Los jugadores ya conectados siguen en la revisión con la que entraron. [Prueba de publicación de mapas](apps/server/test/world-maps.integration.mjs)

<a id="fase-3"></a>

## Fase 3 · Juego de rol y progresión

**En curso.** El cliente muestra las barras de salud y recurso sincronizadas por el servidor. La salud se recupera progresivamente fuera de combate, tras cinco segundos de tranquilidad; maná y energía se regeneran también durante el combate, y la ira disminuye fuera de él. Son valores provisionales, todavía no configurables en Studio. El combate ya inflige daño; faltan habilidades de combate que consuman recursos y persistencia de estos valores al reconectar.

La ira del guerrero aumenta de forma provisional al golpear y recibir daño; la acción de recuperación existente puede consumirla. El límite de persecución del NPC cuenta el tiempo continuo fuera de su alcance de ataque y no reinicia al enemigo durante un combate cuerpo a cuerpo.

Las apariciones NPC de un mapa publicado se incluyen en su manifiesto, usan la animación `idle` del sprite asignado, muestran nombre y facción, aparecen en el minimapa y responden al clic con selección, saludo o señal de hostilidad. La ficha de objetivo incluye nombre, título y facción. Aún faltan movimiento de patrulla, selección de jugadores, retratos de objetivo, diálogo configurable y combate.

**Incidencia corregida · 30/11/2026.** La publicación de **Claro del puente**, revisión 3, contiene a **Guardabosques de prueba** en la celda (11, 4). El servidor ya enviaba la definición del NPC, pero el cargador del cliente la descartaba; `de674ae` la conserva al preparar el contenido del mapa. El cliente actualizado está desplegado y saludable. Al probar, mantén una sola pestaña abierta con cada personaje: una segunda conexión al mismo personaje sustituye la primera.

**Presentación del NPC · 01/12/2026.** El círculo verde era solo un marcador provisional. `87c5ad6` incluye el PNG y los datos de animación del sprite de cada NPC en el manifiesto y valida y sirve ese recurso. **Claro del puente** se volvió a publicar como versión `9df8a68`; incluye el sprite **Aprendiz de prueba**. `d6b7a24` reproduce su animación `idle` y permite seleccionar el NPC.

**Anclaje al suelo · 30/11/2026.** La primera representación del sprite dejaba demasiado espacio entre pies y sombra. `94a7bd6` corrige la línea base según la altura de la cuadrícula del sprite y sube la sombra al centro del suelo. Desplegado en desarrollo.

La vista de juego ocupa toda la ventana. El HUD sitúa el retrato circular y las barras de salud y recurso arriba a la izquierda, con las ranuras de acción abajo. El nombre de la zona aparece bajo el minimapa, que tiene zoom independiente; la cámara se acerca y aleja con la rueda. Los avisos de conexión solo aparecen cuando son necesarios.

**Evidencia de salida.** Recorrido repetible con inventario, XP y misión conservados tras volver a entrar.

[17 · Mapas publicados, cámara y portales](#bloque-17) · [18 · Selección de objetivo e interfaz de unidad](#bloque-18) · [19 · Resolución de combate en el servidor](#bloque-19) · [20 · Habilidades, barra de acción y respuesta visual](#bloque-20) · [21 · IA, amenaza y reaparición](#bloque-21) · [22 · Mochila y equipamiento](#bloque-22) · [23 · Derechos de botín y recogida](#bloque-23) · [24 · Misiones y diálogo durante el juego](#bloque-24) · [25 · Experiencia, niveles y arquetipos](#bloque-25)

<a id="bloque-17"></a>

### 17 · Mapas publicados, cámara y portales

**Origen del bloque** — MM-015. **Base de trabajo** — [16](#bloque-16).

- [x] **MM-0226** Cargar el mapa desde el manifiesto activo → El cliente abre el mapa publicado por Studio usando su ID y versión.
- [x] **MM-0227** Comprobar integridad de recursos → Un tileset incompleto produce un error recuperable que identifica el recurso.
- [ ] **MM-0228** Ordenar suelo y decoración baja → Una escena patrón muestra el personaje sobre ambas capas.
- [ ] **MM-0229** Ordenar entidades por profundidad → Dos personajes que cruzan el mismo árbol cambian de orden al pasar su base.
- [ ] **MM-0230** Renderizar techos y copas → La copa oculta al personaje al pasar detrás y deja visibles sus pies cuando sale.
- [x] **MM-0231** Seguir al personaje con la cámara → En un recorrido por las cuatro esquinas el encuadre se mantiene dentro del mapa.
- [x] **MM-0232** Centrar mapas pequeños → Un interior menor que el área visible permanece centrado al cambiar el tamaño de ventana.
- [x] **MM-0233** Solicitar un cruce de portal → El servidor exige que la ficha esté en la zona de entrada configurada.
- [x] **MM-0234** Transferir entre salas → Tras un cruce exitoso existe una única entidad y los observadores de ambos lados ven la salida o entrada.
- [x] **MM-0235** Evitar la reentrada inmediata → Aparecer junto a la puerta de destino permite alejarse sin regresar de forma automática.
- [x] **MM-0236** Recuperar una transición fallida → Una descarga interrumpida ofrece reintento y el servidor conserva una ubicación conocida.
- [ ] **MM-0237** Liberar recursos de zona → Alternar diez veces entre taberna y bosque mantiene acotado el número de texturas cargadas.
- [x] **MM-0238** Persistir una ubicación segura → Tras un cierre y nuevo acceso la ficha reaparece en el mapa y celda transitable guardados.

Al entrar con un personaje se usan el punto de aparición y las colisiones del mapa publicado. Si la ubicación guardada sigue siendo transitable y su mapa pertenece a la versión activa, se recupera al volver a entrar.

En el Studio, la herramienta **Muros** dibuja tramos por el borde de las celdas. Una flecha en el selector y otra en el lienzo señalan el borde activo. Puedes elegir la altura, usar una tesela como material y dejar huecos para puertas. En 2.5D los tramos comparten las esquinas y tapan al personaje cuando pasa por detrás. En el juego bloquean el paso de forma automática. Los tejados y su ocultación quedan pendientes. [Prueba de movimiento y colisiones](apps/server/test/world.test.mjs)

Para probar los portales en desarrollo, publica **Claro del puente**. La publicación incluye **Sendero del puente** porque está enlazado. Al entrar, pulsa **E** sobre el círculo azul para cruzar. Pulsa **E** de nuevo en el destino para volver. El cruce guarda el mapa y la celda de llegada. [Prueba de publicación y cruce de portales](apps/server/test/world-maps.integration.mjs)

El mundo usa una cámara que sigue al personaje y ofrece zoom del 75 % al 250 % con la rueda o los botones. En Chromium se verificaron el seguimiento por las cuatro esquinas, los límites de zoom y el clic sobre el suelo con la cámara ampliada. El cliente crea los objetos de decoración al entrar en el margen de cámara y los destruye al salir. El servidor organiza jugadores en bloques de 8 × 8 celdas y envía sus posiciones a jugadores cuya área cuadrada de interés abarca hasta 24 celdas en cada eje. Esto limita las posiciones de otros jugadores, pero todavía no transmite el terreno por chunks ni precarga terreno en la dirección del movimiento. [Prueba de entrada y salida del área de proximidad](apps/server/test/world.test.mjs)

El editor permite ampliar mapas hasta 256 × 256 celdas y guarda cuerpos de hasta 32 MB. La vista del cliente se ajusta al tamaño real de la ventana y recalcula los límites de cámara al redimensionarla, sin bandas por mantener una proporción fija. En 2.5D, el suelo, la decoración y los muros se crean al entrar en el área visible y sus objetos gráficos se destruyen al alejarse; los bloques de render usan 8 × 8 celdas. Los datos del mapa siguen descargándose completos.

- [x] **MM-0591** Ampliar el formato de mapas → Editor y servidor aceptan mapas de hasta 256 × 256 celdas y el límite de carga permite guardar sus capas y muros.
- [x] **MM-0592** Cargar decoración 2.5D por proximidad → Al desplazarse entre chunks, se crean los objetos visibles y se destruyen los que quedan fuera del margen de cámara.

Las nuevas publicaciones guardan también chunks inmutables de 16 × 16 con su huella y ofrecen una ruta para descargar uno por coordenadas. Se conserva el manifiesto completo por compatibilidad: el cliente todavía recibe todas las celdas, definiciones, apariciones y sprites de NPC. El servidor simula su salud, detección y persecución, y transmite estados cercanos; aún no activa/desactiva la simulación por chunks. El cliente conserva el tamaño de baldosa al ampliar el mapa; 256 × 256 sigue siendo un límite temporal de edición y no la escala de producción prevista.

El objetivo de escala es permitir hasta **1024 celdas por lado**, con ancho y alto independientes; 1024 × 1024 es un caso de estrés y no el tamaño habitual de las zonas. Se probarán mapas pequeños, rectangulares, alargados y grandes, con capas decorativas vacías o densas, NPC dispersos o concentrados y distintas distribuciones de jugadores. La publicación debe producir chunks inmutables y versionados; el cliente solicitará el área visible con un pequeño margen y precargará chunks hacia la dirección del movimiento. El servidor mantendrá interés separado para terreno y entidades: enviará altas, cambios y bajas de jugadores/NPC cuando entren o salgan del área activa. NPC, colisiones y navegación se resolverán en servidor y cargarán los chunks vecinos necesarios en los bordes. El editor también trabajará por chunks. Las capas o reinos instanciados reutilizarán la misma versión de contenido. [Contrato y extracción de chunks](packages/shared/src/maps.ts)

- [x] **MM-0593** Definir el contrato de chunk de mapa → Un chunk de 16 × 16 celdas tiene coordenadas estables, capas, colisiones, muros y apariciones locales, y valida los bordes de mapas rectangulares.
- [x] **MM-0594** Persistir chunks en una publicación → Cada mapa nuevo publicado guarda filas inmutables de chunks con revisión, hash y borrado en cascada; el manifiesto antiguo se conserva mientras migra el cliente.
- [x] **MM-0595** Servir chunks bajo demanda → La ruta por versión y coordenadas devuelve un chunk validado con su hash y cabeceras de caché inmutable.
- [ ] **MM-0596** Resolver colisión entre chunks → El movimiento autoritativo consulta el chunk actual y carga los vecinos al cruzar un borde sin permitir pasar por una costura.
- [ ] **MM-0597** Suscribir terreno según cámara y movimiento → El cliente recibe el área visible, mantiene margen por latencia y precarga al menos un chunk en la dirección de avance. Avance: gestor de descargas con margen, precarga, concurrencia limitada y liberación; falta conectarlo a la cámara, el render y las colisiones.
- [ ] **MM-0598** Sincronizar entidades al entrar y salir del interés → El servidor envía instantáneas al suscribirse y altas/cambios/bajas incrementales al moverse entre áreas.
- [ ] **MM-0599** Activar NPC por proximidad en servidor → Los NPC se simulan solo en chunks activos, preservan reglas de reaparición y sus cambios llegan a los jugadores suscritos.
- [ ] **MM-0600** Editar mapas de hasta 1024 celdas por lado → El Studio conserva dimensiones rectangulares y carga/guarda áreas editadas sin materializar todas las capas en el navegador.
- [ ] **MM-0601** Mantener portales y límites entre chunks → Colisiones, portales, patrullas y zonas que cruzan bordes se validan y publican de forma coherente.
- [ ] **MM-0602** Comparar rendimiento entre mapas → Una matriz rectangular y cuadrada, pequeña y grande, mide bytes de chunks, latencia, memoria, fotogramas, coste de servidor y densidad de entidades; 1024 × 1024 es el estrés máximo, no el perfil típico.
- [ ] **MM-0603** Validar capas e instancias de mundo → Las instancias/reinos comparten contenido versionado sin compartir jugadores y se mantienen dentro de los objetivos medidos con la matriz de mapas.
- [ ] **MM-0604** Reducir el manifiesto de entrada → El cliente recibe dimensiones, punto inicial y referencias de recursos sin descargar las capas completas antes de pedir sus chunks. Avance: existe una ruta de metadatos sin capas, con indicador de disponibilidad para publicaciones antiguas; falta conectarla al cliente y reducir las lecturas del servidor.

#### Ampliación · Alturas y estructuras 2.5D

El mundo tendrá desniveles jugables, con colinas, acantilados, rampas, escaleras, puentes y edificios. El editor seguirá siendo cenital, con herramientas y vista previa para entender las alturas. El servidor decidirá las superficies transitables y las transiciones; la representación visual deberá coincidir con ellas. La solución debe convivir con mapas rectangulares y chunks. El salto actual es una animación: cruzar desniveles saltando requiere reglas y validación nuevas.

- [ ] **MM-0605** Definir alturas del terreno → Cada celda o vértice conserva elevación con unidades y límites documentados, incluidos los bordes de chunk.
- [ ] **MM-0606** Editar elevación en Studio → El autor eleva, rebaja y nivela un área con vista clara de cotas y deshacer.
- [ ] **MM-0607** Representar pendientes → El autor crea rampas con dirección y desnivel visibles en cenital y vista 2.5D.
- [ ] **MM-0608** Dibujar desniveles → Suelo, laderas y bordes usan materiales adecuados y no presentan grietas entre chunks.
- [ ] **MM-0609** Validar tránsito por pendientes → El servidor admite rampas conectadas y bloquea pendientes que exceden el límite configurado.
- [ ] **MM-0610** Resolver bordes y caídas → Los acantilados bloquean o permiten caída según las reglas publicadas, con llegada segura.
- [ ] **MM-0611** Proyectar entidades a su altura → Personajes, NPC, sombras y selección siguen la superficie bajo sus pies.
- [ ] **MM-0612** Ordenar objetos por profundidad y altura → Muros, personajes, árboles y desniveles se tapan de forma coherente desde la cámara.
- [ ] **MM-0613** Diseñar superficies superpuestas → Puentes, túneles y varios pisos identifican en qué superficie está cada entidad sin confundir colisiones.
- [ ] **MM-0614** Crear estructuras transitables → El editor coloca suelos, paredes, puertas y escaleras con conexiones entre plantas.
- [ ] **MM-0615** Gestionar cubiertas y visibilidad → Entrar en una estructura oculta techo y paredes necesarias y las restaura al salir.
- [ ] **MM-0616** Extender navegación de NPC → Patrullas y persecuciones usan rampas, escaleras y superficies conectadas y rodean obstáculos.
- [ ] **MM-0617** Definir salto jugable → El servidor valida altura, distancia, trayectoria, obstáculos y aterrizaje; animación y posición coinciden.
- [ ] **MM-0618** Sincronizar elevación multijugador → Clientes cercanos muestran la misma superficie y transición para personajes y NPC.
- [ ] **MM-0619** Publicar y migrar alturas → Mapas actuales se abren planos y las versiones publicadas conservan geometría y materiales.
- [ ] **MM-0620** Evaluar escenarios representativos → Recorrer colina con rampa, puente sobre camino, edificio de dos plantas y bordes entre chunks con colisiones coherentes.

<a id="bloque-18"></a>

### 18 · Selección de objetivo e interfaz de unidad

**Origen del bloque** — MM-016. **Base de trabajo** — [17](#bloque-17).

- [x] **MM-0239** Seleccionar un NPC por clic → El círculo aparece bajo la entidad elegida y la ficha enseña su nombre.
- [ ] **MM-0240** Seleccionar otro jugador → Dos personajes de apariencia idéntica muestran datos del identificador seleccionado.
- [ ] **MM-0241** Resolver sprites superpuestos → Pulsar en una superposición selecciona la entidad visible según el orden de dibujo.
- [ ] **MM-0242** Recorrer objetivos con teclado → El control alterna entre candidatos visibles de forma predecible.
- [x] **MM-0243** Limpiar la selección → Escape retira círculo y ficha sin enviar una orden de ataque.
- [ ] **MM-0244** Dibujar el retrato y el nivel → La ficha usa el icono de plantilla e indica el nivel actual del objetivo.
- [ ] **MM-0245** Representar salud y recurso → La barra muestra el valor autoritativo tras un cambio y admite una unidad sin maná.
- [ ] **MM-0246** Identificar facción en la ficha → Cada facción dispone de una indicación legible además del color.
- [ ] **MM-0247** Sincronizar pérdida de objetivo → Desaparición, muerte o cambio de mapa producen el estado de selección previsto.
- [ ] **MM-0248** Tratar entidades fuera de alcance → La ficha puede seguir visible mientras la acción muestra que la distancia impide usarla.
- [ ] **MM-0249** Separar selección e interacción → Elegir un mercader muestra su ficha y la orden de interactuar abre su diálogo.

<a id="bloque-19"></a>

### 19 · Resolución de combate en el servidor

**Origen del bloque** — MM-017. **Base de trabajo** — [18](#bloque-18).

- [ ] **MM-0250** Definir el estado de combate → El servidor representa atacante, objetivo, acción pendiente y momento de resolución.
- [ ] **MM-0251** Iniciar y detener el autoataque → Dos periodos de ataque interrumpidos por una pausa producen solo los golpes que vencen en cada periodo.
- [ ] **MM-0252** Validar alcance al impactar → Un objetivo que sale de alcance antes de resolver el golpe conserva su salud.
- [ ] **MM-0253** Resolver daño físico → Una prueba con ataque y armadura conocidos devuelve el daño indicado por la fórmula acordada.
- [ ] **MM-0254** Resolver daño mágico → Un ejemplo con defensa mágica distinta de la física usa el valor correcto.
- [ ] **MM-0255** Resolver críticos reproducibles → Una fuente de azar controlada produce el crítico y el multiplicador esperados.
- [ ] **MM-0256** Resolver curaciones → Una cura por encima de la salud faltante deja el recurso exactamente en su máximo.
- [ ] **MM-0257** Descontar el coste al resolver una acción → Dos solicitudes con recurso para una sola habilidad consumen únicamente el coste de la acción aceptada.
- [ ] **MM-0258** Validar la reutilización propia → Un segundo intento prematuro devuelve el instante en que la habilidad vuelve a estar disponible.
- [ ] **MM-0259** Aplicar la reutilización global → Dos habilidades que comparten GCD respetan su ventana común.
- [ ] **MM-0260** Interrumpir un lanzamiento → Una interrupción permitida cancela el efecto y aplica la política de coste acordada.
- [ ] **MM-0261** Aplicar un beneficio temporal → El modificador entra al comenzar y desaparece exactamente al vencer su duración simulada.
- [ ] **MM-0262** Aplicar un perjuicio periódico → El registro contiene el número previsto de pulsos antes de la expiración.
- [ ] **MM-0263** Resolver acumulaciones y renovaciones → Reaplicar un estado en su último tick respeta el límite y la duración definidos por Studio.
- [ ] **MM-0264** Arbitrar daño entre jugadores → Dos fichas con consentimiento pueden combatir en el área designada y quedan protegidas en el santuario.
- [ ] **MM-0265** Registrar una sola muerte → Dos impactos en el mismo tick producen un único evento de muerte atribuible.
- [ ] **MM-0266** Reaparecer tras la derrota → La ficha vuelve al punto seguro con los recursos previstos y los contadores de combate reiniciados.

<a id="bloque-20"></a>

### 20 · Habilidades, barra de acción y respuesta visual

**Origen del bloque** — MM-017. **Base de trabajo** — [19](#bloque-19).

- [ ] **MM-0267** Crear diez ranuras de acción → La barra ordena las teclas 1 a 9 y 0 y muestra cada icono asignado.
- [ ] **MM-0268** Asignar habilidades aprendidas → Arrastrar una habilidad válida actualiza la ranura y persiste tras reconectar.
- [ ] **MM-0269** Liberar una ranura → Quitar el vínculo vacía el botón y conserva la habilidad en el repertorio.
- [ ] **MM-0270** Activar con clic o tecla → Ambas entradas producen la misma intención de servidor para la misma ranura.
- [ ] **MM-0271** Proteger la escritura en chat → Pulsar números dentro del campo de texto conserva el mensaje sin activar la barra.
- [ ] **MM-0272** Dibujar reutilización individual → La cuenta atrás deriva del vencimiento indicado por el servidor.
- [ ] **MM-0273** Dibujar el GCD → Una acción aceptada sombrea las demás ranuras afectadas por el intervalo global.
- [ ] **MM-0274** Informar de falta de recurso → La ranura comunica por texto o icono qué recurso impide activar la habilidad.
- [ ] **MM-0275** Mostrar la barra de lanzamiento → Inicio, finalización e interrupción coinciden con los eventos recibidos.
- [ ] **MM-0276** Mostrar daño flotante → Un impacto crea una cifra en la entidad correcta y la retira al terminar.
- [ ] **MM-0277** Distinguir críticos y curaciones → Un crítico destaca por tamaño y una cura muestra signo positivo además de su color.
- [ ] **MM-0278** Mostrar estados activos → Cada icono de beneficio o perjuicio conserva origen, duración y acumulaciones.
- [ ] **MM-0279** Alinear animaciones con resultados → Un golpe cancelado interrumpe la animación correspondiente y deja intacta la salud mostrada.

<a id="bloque-21"></a>

### 21 · IA, amenaza y reaparición

**Origen del bloque** — MM-018. **Base de trabajo** — [19](#bloque-19).

- [ ] **MM-0280** Inicializar un enemigo en reposo → Un enemigo recién creado registra IDLE y conserva posición mientras no haya estímulos.
- [ ] **MM-0281** Recorrer una patrulla → PATROL visita los puntos en el orden de la plantilla y reanuda el recorrido al completar la vuelta.
- [ ] **MM-0282** Adquirir un objetivo → Entrar en el radio de un hostil elegible provoca la transición a AGGRO/CHASE.
- [ ] **MM-0283** Resolver persecución → El enemigo se acerca a un personaje que se mueve alrededor de un obstáculo transitable.
- [ ] **MM-0284** Atacar dentro de alcance → ATTACK usa la cadencia de la plantilla y cesa cuando el objetivo deja de ser válido.
- [ ] **MM-0285** Acumular amenaza por daño → Dos atacantes con impactos conocidos generan las cantidades previstas en la tabla de amenaza.
- [ ] **MM-0286** Contabilizar amenaza por curación → Curar a un aliado en combate genera la amenaza definida frente a los enemigos implicados.
- [ ] **MM-0287** Resolver empates de amenaza → Dos fichas con el mismo valor producen una elección estable en corridas repetidas.
- [ ] **MM-0288** Retirar objetivos ausentes → Al salir la ficha perseguida, el enemigo elige la siguiente válida o inicia el retorno.
- [ ] **MM-0289** Aplicar la distancia de retorno → Salir del perímetro de aparición activa EVADE/RESET.
- [ ] **MM-0290** Completar el reinicio → Volver al origen restaura salud y limpia amenaza antes de reanudar la patrulla.
- [ ] **MM-0291** Procesar el estado DEAD → La entidad derrotada deja de actuar y su aparición queda marcada como pendiente.
- [ ] **MM-0292** Ejecutar RESPAWN → Al vencer el temporizador aparece exactamente una entidad viva en el punto válido.
- [ ] **MM-0293** Respetar el tope de población → Un ciclo de muerte y reapertura de sala nunca supera las apariciones simultáneas configuradas.

<a id="bloque-22"></a>

### 22 · Mochila y equipamiento

**Origen del bloque** — MM-019. **Base de trabajo** — [20](#bloque-20).

Avance: la mochila permite arrastrar objetos, intercambiar casillas, fusionar pilas compatibles y dividirlas por la mitad con Mayús. Las operaciones se serializan por personaje y quedan guardadas en la base de datos. [Prueba de integración](apps/server/test/inventory-move.integration.mjs). La interacción completa en el navegador y la reconexión tras intercambios siguen pendientes de verificar.

- [ ] **MM-0294** Crear slots persistentes de mochila → Un personaje nuevo recibe la capacidad inicial definida y los índices sobreviven al reconectar.
- [ ] **MM-0295** Crear instancias de objeto → Dos espadas de la misma plantilla ocupan instancias distinguibles.
- [ ] **MM-0296** Apilar cantidades compatibles → Recibir tres pociones sobre una pila de cuatro deja siete cuando el máximo lo permite.
- [ ] **MM-0297** Distribuir el exceso de pila → Una entrada que supera el máximo ocupa una segunda casilla con la cantidad restante.
- [ ] **MM-0298** Mover un objeto por arrastre → El servidor confirma la nueva casilla y la interfaz recupera la anterior ante un rechazo.
- [x] **MM-0299** Dividir una pila → Separar dos unidades de cinco conserva tres en el origen y dos en el destino.
- [ ] **MM-0300** Intercambiar casillas ocupadas → Una operación confirmada permuta ambas instancias y se mantiene tras reconectar.
- [ ] **MM-0301** Equipar armadura → Cabeza, pecho, piernas y pies aceptan solo sus categorías autorizadas.
- [ ] **MM-0302** Equipar manos → Arma principal y secundaria o escudo respetan la regla de ocupación de ambas manos.
- [ ] **MM-0303** Equipar accesorios → Anillos y abalorios se asignan a la ranura elegida y respetan los límites configurados.
- [ ] **MM-0304** Aplicar requisitos de equipo → Un personaje de nivel o clase insuficiente recibe el motivo y conserva el objeto en la mochila.
- [ ] **MM-0305** Recalcular estadísticas derivadas → Equipar y retirar la misma pieza devuelve los valores anteriores sin acumulación residual.
- [ ] **MM-0306** Actualizar apariencia → Un observador ve el cambio de capa visual del arma al equiparla.
- [ ] **MM-0307** Desequipar con mochila llena → La solicitud conserva el equipo puesto si no hay destino disponible.
- [ ] **MM-0308** Usar un consumible → Una poción válida produce el efecto, reduce la pila en una unidad y retira una pila agotada.
- [ ] **MM-0309** Serializar cambios simultáneos → Dos movimientos concurrentes sobre la misma instancia dejan una ubicación válida y una respuesta de conflicto.

<a id="bloque-23"></a>

### 23 · Derechos de botín y recogida

La recogida es voluntaria: el jugador decide qué objetos recoger; «recoger todo» será una opción adicional. Los objetos que no elija permanecen hasta que caduque el contenedor. El inventario se conserva al reconectar y, si está lleno, el objeto queda en el botín. Studio permite configurar las tablas de objetos, probabilidades y cantidades, así como el tiempo de reaparición de cada punto de NPC.

Avance: al publicar se incorporan las tablas vinculadas a los NPC y las revisiones de sus objetos. La primera implementación genera botín personal temporal al derrotar al enemigo, permite recoger cada entrada por separado y guarda una mochila de 24 casillas por personaje. La interacción desde un cadáver visible, el equipamiento y el reparto en grupo siguen pendientes de desarrollo.

**Origen del bloque** — MM-019. **Base de trabajo** — [21](#bloque-21), [22](#bloque-22).

- [ ] **MM-0310** Crear el contenedor de botín → Una muerte elegible genera un contenedor ligado al evento único de derrota.
- [ ] **MM-0311** Evaluar probabilidades de la tabla → Tiradas de borde reproducibles comprueban entradas de 0,01 % y 100 %.
- [ ] **MM-0312** Sortear la cantidad → Una tirada controlada alcanza tanto el mínimo como el máximo inclusivos definidos.
- [ ] **MM-0313** Persistir el resultado de la tirada → Cerrar y abrir la ventana muestra las mismas instancias y cantidades.
- [ ] **MM-0314** Asignar derechos de recogida → La ficha participante puede ver el botín reservado y un tercero recibe la respuesta prevista.
- [ ] **MM-0315** Validar distancia de saqueo → Intentar recoger desde otra zona deja el contenido y la mochila intactos.
- [ ] **MM-0316** Abrir la ventana desde el cadáver → Un clic elegible muestra icono, cantidad y disponibilidad de cada entrada.
- [ ] **MM-0317** Transferir un objeto de manera atómica → La misma operación retira la pieza del contenedor y la añade a la mochila.
- [ ] **MM-0318** Resolver dos recogidas simultáneas → Dos solicitudes por la última pieza dan un único propietario final.
- [ ] **MM-0319** Tratar la falta de espacio → El objeto queda pendiente en el contenedor y la interfaz indica cuánto espacio necesita.
- [ ] **MM-0320** Recoger todo → Una ventana con varias piezas refleja cuáles entraron y cuáles siguen disponibles.
- [ ] **MM-0321** Caducar un contenedor → Al vencer el plazo se cierra la interacción y el mundo recupera el espacio de la entidad.

<a id="bloque-24"></a>

### 24 · Misiones y diálogo durante el juego

**Origen del bloque** — MM-020. **Base de trabajo** — [23](#bloque-23).

- [ ] **MM-0322** Calcular disponibilidad en el servidor → Cumplir el nivel y la misión previa activa la oferta correcta.
- [ ] **MM-0323** Mostrar indicadores sobre NPC → El estado disponible muestra ! y el entregable muestra ? sobre el personaje adecuado.
- [ ] **MM-0324** Iniciar conversación válida → Una ficha dentro de alcance ve el nodo de diálogo correspondiente a su progreso.
- [ ] **MM-0325** Elegir una rama de diálogo → Seleccionar una respuesta conduce al nodo previsto y conserva el contexto de misión.
- [ ] **MM-0326** Aceptar una misión → Dos clics sobre aceptar generan un único registro activo.
- [ ] **MM-0327** Contar derrotas acreditadas → Dos entregas del mismo evento de muerte incrementan una sola vez el objetivo.
- [ ] **MM-0328** Contar objetos de misión → Ganar o perder el objeto requerido actualiza el progreso según la regla de posesión.
- [ ] **MM-0329** Acreditar conversación → Hablar con el NPC indicado completa el objetivo y repetir el diálogo conserva su valor.
- [ ] **MM-0330** Acreditar exploración → Cruzar la zona correcta registra el descubrimiento una sola vez.
- [ ] **MM-0331** Implementar el diario con tecla L → El diario muestra historia, objetivos y progreso tras cerrar y abrir la sesión.
- [ ] **MM-0332** Implementar el seguimiento lateral → Marcar y desmarcar una misión modifica el tracker y persiste en la ficha.
- [ ] **MM-0333** Entregar objetos requeridos → La entrega consume exactamente la cantidad pedida cuando así lo define la plantilla.
- [ ] **MM-0334** Elegir la recompensa → El servidor admite una sola alternativa válida y suma los objetos fijos.
- [ ] **MM-0335** Liquidar la misión de forma atómica → Un fallo intermedio revierte consumo, recompensas y estado de entrega en conjunto.
- [ ] **MM-0336** Abandonar y readmitir → El jugador ve qué progreso se pierde y la siguiente aceptación aplica la política definida.
- [ ] **MM-0337** Probar la cadena entre mapas → Una ficha completa los cuatro tipos de objetivo, entrega y desbloquea la siguiente misión.

<a id="bloque-25"></a>

### 25 · Experiencia, niveles y arquetipos

**Origen del bloque** — MM-021. **Base de trabajo** — [24](#bloque-24).

- [ ] **MM-0338** Acreditar experiencia por evento → Una derrota y una entrega conceden sus valores configurados y dejan origen auditable.
- [ ] **MM-0339** Resolver un umbral exacto → Alcanzar el valor del siguiente nivel activa una única subida.
- [ ] **MM-0340** Resolver varias subidas juntas → Una recompensa grande aplica todos los niveles intermedios en orden.
- [ ] **MM-0341** Aplicar el nivel máximo inicial → Una ficha en nivel 10 mantiene recursos y barra de progreso según la regla del tope.
- [ ] **MM-0342** Actualizar atributos al subir → La ficha del servidor coincide con la previsualización de crecimiento del Studio.
- [ ] **MM-0343** Aprender habilidades automáticamente → Al superar un nivel de desbloqueo aparece una única entrada nueva en el repertorio.
- [ ] **MM-0344** Presentar la subida de nivel → La animación y el aviso sonoro se emiten una vez por evento visible.
- [ ] **MM-0345** Configurar al Guerrero → Su golpe inicial consume el recurso definido y funciona con su equipo de inicio.
- [ ] **MM-0346** Configurar al Mago → Su hechizo de inicio usa maná, tiempo de lanzamiento y daño mágico configurados.
- [ ] **MM-0347** Configurar al Pícaro → Su ataque inicial y recuperación de energía permiten repetir la rotación prevista.
- [ ] **MM-0348** Configurar al Clérigo → Su cura inicial restaura vida a un objetivo aliado válido.
- [ ] **MM-0349** Guardar la progresión → Salir justo después de subir conserva nivel, XP, atributos y habilidad aprendida.
- [ ] **MM-0350** Verificar paridad de fichas → Para cada clase, las estadísticas de niveles 1, 5 y 10 coinciden con las exportadas por Studio.

<a id="fase-4"></a>

## Fase 4 · Comunidad y economía

**Evidencia de salida.** Partida en grupo, conversación privada, intercambio y subasta conciliados.

[26 · Chat y herramientas de convivencia](#bloque-26) · [27 · Consola de GM y moderación](#bloque-27) · [28 · Moneda y vendedores](#bloque-28) · [29 · Intercambio directo y subastas](#bloque-29) · [30 · Grupos y reparto](#bloque-30) · [31 · Hermandades, amistades y presencia](#bloque-31)

<a id="bloque-26"></a>

### 26 · Chat y herramientas de convivencia

**Origen del bloque** — MM-022. **Base de trabajo** — [25](#bloque-25).

Avance: el juego incorpora «Decir» y «General · mapa». El servidor entrega mensajes de hasta 200 caracteres a personajes del mismo mapa; «Decir» limita además la distancia a 24 celdas. Ambos canales comparten límite de frecuencia. Queda por comprobar el recorrido con varios jugadores y completar los demás canales y herramientas de moderación.

- [ ] **MM-0351** Definir el mensaje de chat → El servidor asigna autor, hora, canal e identificador antes de distribuir un mensaje.
- [ ] **MM-0352** Entregar /decir por proximidad → Un personaje cercano recibe el mensaje y otro fuera del radio queda fuera de la entrega.
- [ ] **MM-0353** Entregar /gritar por mapa → Dos personajes alejados en el mismo mapa lo reciben y un personaje de otra instancia queda fuera.
- [ ] **MM-0354** Entregar /susurrar → Solo las dos partes ven el mensaje y el autor recibe un aviso si el destino está desconectado.
- [ ] **MM-0355** Entregar /comercio → El canal alcanza a los jugadores suscritos al ámbito comercial configurado.
- [ ] **MM-0356** Reservar /grupo a miembros → Con una membresía de prueba, solo el grupo de origen recibe la conversación.
- [ ] **MM-0357** Reservar /hermandad a miembros → Un cambio de afiliación actualiza los destinatarios del siguiente mensaje.
- [ ] **MM-0358** Crear pestañas y filtros → Ocultar comercio conserva los mensajes de proximidad en el historial visible.
- [ ] **MM-0359** Tratar textos como contenido → Un nombre con caracteres especiales y un mensaje con marcado se muestran literalmente.
- [ ] **MM-0360** Acotar longitud y frecuencia → Los límites configurados producen avisos comprensibles al alcanzarse.
- [ ] **MM-0361** Silenciar a otro jugador → La lista de ignorados se conserva al reconectar y filtra sus mensajes.
- [ ] **MM-0362** Reportar un mensaje → El reporte registra el ID del mensaje, el motivo y el denunciante para el moderador.
- [ ] **MM-0363** Aplicar silencio temporal → El destinatario ve la duración y vuelve a escribir al expirar la medida.
- [ ] **MM-0364** Identificar al personal en chat → La marca de GM procede del rol verificado y se presenta de forma accesible.

<a id="bloque-27"></a>

### 27 · Consola de GM y moderación

**Origen del bloque** — MM-022. **Base de trabajo** — [26](#bloque-26).

- [ ] **MM-0365** Crear el registro de comandos de staff → Cada orden declara sintaxis, capacidad requerida y validación de argumentos.
- [ ] **MM-0366** Implementar /teleport → Un GM mueve una ficha a una celda transitable y ambos clientes ven el cambio de mapa.
- [ ] **MM-0367** Implementar /giveitem → La orden concede una cantidad válida y aplica las reglas de espacio de la mochila.
- [ ] **MM-0368** Implementar /spawn → La plantilla aparece en una posición válida y queda identificada como aparición manual.
- [ ] **MM-0369** Implementar /level → La ficha alcanza el nivel elegido y actualiza atributos y habilidades con la lógica de progresión.
- [ ] **MM-0370** Implementar /invisible → Los jugadores ordinarios dejan de recibir la presencia del GM mientras el registro conserva su actividad.
- [ ] **MM-0371** Auditar cada orden → La consulta de auditoría muestra operador, objetivo, motivo, hora y resultado.
- [ ] **MM-0372** Comprobar autorización por comando → Una cuenta PLAYER y un rol revocado reciben denegación ante todas las órdenes de staff.
- [ ] **MM-0373** Gestionar reportes → Un moderador puede asignar, investigar y cerrar un reporte dejando una resolución.
- [ ] **MM-0374** Aplicar y levantar una suspensión → El acceso de la cuenta refleja la medida activa y su levantamiento documentado.
- [ ] **MM-0375** Proteger acciones administrativas repetidas → Reintentar la misma concesión identificada tras una interrupción conserva una sola entrega de objetos.

<a id="bloque-28"></a>

### 28 · Moneda y vendedores

**Origen del bloque** — MM-023. **Base de trabajo** — [27](#bloque-27).

- [ ] **MM-0376** Crear el monedero del personaje → La base representa el saldo en cobre con un entero y rechaza resultados negativos.
- [ ] **MM-0377** Formatear las tres denominaciones → 12345 unidades se muestran como 1 oro, 23 platas y 45 cobres.
- [ ] **MM-0378** Registrar movimientos de moneda → Una entrada y una salida se reconcilian con la diferencia entre saldos inicial y final.
- [ ] **MM-0379** Crear el catálogo de mercader en Studio → Un autor asigna objetos, precios y cantidades disponibles a un NPC.
- [ ] **MM-0380** Configurar reposición de stock → Un producto agotado recupera la cantidad prevista cuando vence el intervalo de prueba.
- [ ] **MM-0381** Abrir la tienda por interacción → La ficha ve los precios publicados solo al interactuar con un vendedor accesible.
- [ ] **MM-0382** Comprar una unidad → Una transacción descuenta el coste, reduce stock y entrega una unidad.
- [ ] **MM-0383** Comprar varias unidades → Cantidad, capacidad de mochila y precio total se validan en una sola operación.
- [ ] **MM-0384** Rechazar una compra sin fondos → El jugador recibe el motivo y el stock conserva su valor previo.
- [ ] **MM-0385** Vender una pila parcial → El mercader abona el valor previsto y la mochila conserva el resto.
- [ ] **MM-0386** Restringir objetos no vendibles → Un objeto marcado como ligado a una misión queda en la mochila al intentar venderlo.
- [ ] **MM-0387** Dirimir la última unidad de stock → Dos compras concurrentes dejan un único comprador y una única salida de existencias.
- [ ] **MM-0388** Reconciliar el libro económico → La suma de movimientos del día de prueba explica la variación de moneda en circulación.

<a id="bloque-29"></a>

### 29 · Intercambio directo y subastas

**Origen del bloque** — MM-023. **Base de trabajo** — [28](#bloque-28).

- [ ] **MM-0389** Invitar a un intercambio → Un jugador cercano recibe la invitación con identidad del solicitante y tiempo de vencimiento.
- [ ] **MM-0390** Editar la oferta de intercambio → Las dos partes ven las mismas instancias, cantidades y moneda propuestas.
- [ ] **MM-0391** Invalidar confirmaciones al editar → Cambiar una cantidad después de la primera aceptación exige que ambas partes vuelvan a confirmar.
- [ ] **MM-0392** Reservar bienes ofrecidos → Una pieza comprometida en el intercambio queda indisponible para otra transacción incompatible.
- [ ] **MM-0393** Liquidar el intercambio → Al confirmar las dos partes, los saldos y objetos se transfieren en una única transacción.
- [ ] **MM-0394** Cancelar por distancia o desconexión → La operación termina y los bienes reservados vuelven a estar disponibles.
- [ ] **MM-0395** Resolver un fallo durante la liquidación → Al reconectar, las dos fichas ven la misma operación confirmada o cancelada.
- [ ] **MM-0396** Dar de alta una subasta → El vendedor fija precio inicial, duración y objeto que pasa a custodia.
- [ ] **MM-0397** Buscar lotes públicos → Filtrar por tipo y ordenar por precio devuelve lotes activos con paginación estable.
- [ ] **MM-0398** Registrar una puja válida → La oferta supera el mínimo y su importe queda reservado al postor.
- [ ] **MM-0399** Liberar una puja superada → Un postor desplazado recupera exactamente el importe que tenía reservado.
- [ ] **MM-0400** Cerrar por vencimiento → Un trabajo reanudable asigna el objeto al ganador y el ingreso neto al vendedor.
- [ ] **MM-0401** Devolver un lote sin pujas → El vencimiento crea una entrega recuperable para el vendedor aunque esté desconectado.
- [ ] **MM-0402** Reclamar una entrega pendiente → Una mochila llena conserva la entrega y un segundo intento exitoso no la duplica.
- [ ] **MM-0403** Resolver ofertas en el límite de cierre → El reloj del servidor fija un único ganador aunque dos peticiones coincidan con el vencimiento.
- [ ] **MM-0404** Conciliar las custodias → Cada lote cerrado tiene un único destino para el objeto, el precio y la comisión configurada.

<a id="bloque-30"></a>

### 30 · Grupos y reparto

**Origen del bloque** — MM-024. **Base de trabajo** — [29](#bloque-29).

- [ ] **MM-0405** Crear un grupo → La ficha creadora queda identificada como líder y recibe un ID de grupo único.
- [ ] **MM-0406** Invitar a un jugador → La invitación nombra al grupo y vence tras el plazo definido.
- [ ] **MM-0407** Aceptar o declinar → Cada invitación recibe un único resultado y no se reutiliza después de resolverse.
- [ ] **MM-0408** Aplicar capacidad máxima → Dos aceptaciones simultáneas para la última plaza dejan el grupo dentro del límite.
- [ ] **MM-0409** Transferir el liderazgo → El nuevo líder obtiene los controles correspondientes y el anterior los pierde.
- [ ] **MM-0410** Gestionar salida y expulsión → Una ficha que abandona o es expulsada desaparece de panel, reparto y destinatarios del chat.
- [ ] **MM-0411** Elegir sucesor al desconectar el líder → Tras la ventana de gracia el grupo sigue operable con un único líder.
- [ ] **MM-0412** Dibujar los marcos de grupo → Cada miembro muestra nombre, clase, conexión y valores de salud actualizados.
- [ ] **MM-0413** Repartir XP con criterio de cercanía → Dos miembros cercanos y uno en otra zona obtienen los importes de la regla publicada.
- [ ] **MM-0414** Repartir botín por turnos → Tres muertes consecutivas asignan el derecho en el orden visible para el grupo.
- [ ] **MM-0415** Resolver desconexión durante el reparto → Una ausencia temporal deja un destinatario único y una política de reasignación comprobable.
- [ ] **MM-0416** Acoplar membresía real con /grupo → Un antiguo miembro deja de recibir mensajes inmediatamente tras su salida.
- [ ] **MM-0417** Disolver el grupo vacío → Al salir el último miembro se cancelan invitaciones y se libera el estado compartido.

<a id="bloque-31"></a>

### 31 · Hermandades, amistades y presencia

**Origen del bloque** — MM-025. **Base de trabajo** — [30](#bloque-30).

- [ ] **MM-0418** Crear una hermandad → La entidad persiste con nombre único y un único fundador como líder.
- [ ] **MM-0419** Invitar y admitir miembros → Una invitación válida enlaza al personaje con la hermandad tras aceptarla.
- [ ] **MM-0420** Definir rangos y facultades → Líder, oficial y miembro tienen controles acordes a la matriz guardada.
- [ ] **MM-0421** Cambiar un rango → El permiso efectivo del miembro cambia en su siguiente operación.
- [ ] **MM-0422** Transferir el liderazgo de hermandad → La transacción mantiene en todo momento un líder activo.
- [ ] **MM-0423** Mostrar el censo → La lista paginada presenta nombre, rango, nivel y presencia sin duplicados.
- [ ] **MM-0424** Conectar el canal /hermandad → La salida de un miembro tiene efecto en el siguiente envío real.
- [ ] **MM-0425** Cambiar el mensaje del día → Un oficial autorizado actualiza el texto y los miembros lo ven al entrar.
- [ ] **MM-0426** Gestionar salida y disolución → La confirmación del líder resuelve la disolución y libera el nombre según la regla publicada.
- [ ] **MM-0427** Solicitar amistad → La persona destinataria decide y los dos extremos reflejan la aceptación.
- [ ] **MM-0428** Evitar solicitudes duplicadas → Dos peticiones cruzadas producen una única relación coherente.
- [ ] **MM-0429** Mostrar presencia de amigos → Entrar, desconectar y reconectar actualiza la lista sin mostrar dos sesiones de la misma ficha.
- [ ] **MM-0430** Eliminar o bloquear un contacto → Quitar la amistad retira la presencia compartida y bloquear impide nuevas invitaciones.
- [ ] **MM-0431** Verificar persistencia social → Reiniciar el servidor conserva rangos y relaciones y reconstruye la presencia de quienes regresan.

<a id="fase-5"></a>

## Fase 5 · Contenido y preparación de producción

**Evidencia de salida.** Candidata jugable, informe de carga y restauración cronometrada en una máquina limpia.

[32 · Contenido jugable de la versión 1.0](#bloque-32) · [33 · Audio, minimapa y accesibilidad](#bloque-33) · [34 · Rendimiento y estabilidad](#bloque-34) · [35 · Despliegue en Ubuntu y publicación web](#bloque-35) · [36 · Observabilidad, copias y restauración](#bloque-36)

<a id="bloque-32"></a>

### 32 · Contenido jugable de la versión 1.0

**Origen del bloque** — Ampliación del alcance. **Base de trabajo** — [31](#bloque-31).

- [ ] **MM-0432** Preparar la guía visual → Las muestras fijan escala de tesela, silueta de personaje, paleta y convenciones para superficies transitables.
- [ ] **MM-0433** Producir la aldea → Una ficha aparece en el santuario, localiza al mentor, al mercader y la salida al bosque.
- [ ] **MM-0434** Producir la taberna → La puerta permite entrar y volver y un NPC ofrece un diálogo completo en el interior.
- [ ] **MM-0435** Producir el bosque → Dos caminos transitables unen el acceso, el objetivo de exploración y la entrada de la cripta.
- [ ] **MM-0436** Producir la cripta → La ruta desde la entrada hasta la sala final tiene regreso practicable desde cada encuentro.
- [ ] **MM-0437** Preparar el área de duelo → Dos participantes reconocen los límites señalizados y pueden retirar su consentimiento fuera del combate.
- [ ] **MM-0438** Crear enemigos normales → Tres familias presentan siluetas, parámetros de combate y botines distinguibles en juego.
- [ ] **MM-0439** Crear el encuentro final → El guardián de la cripta anuncia una habilidad evitable y reinicia el encuentro tras la derrota del grupo.
- [ ] **MM-0440** Escribir las ocho misiones iniciales → El catálogo contiene ocho entregables, cubre los cuatro tipos de objetivo e incluye una cadena que llega a la cripta.
- [ ] **MM-0441** Dotar a las cuatro clases → Cada clase dispone de equipo inicial y al menos tres habilidades utilizables antes del nivel máximo.
- [ ] **MM-0442** Poblar la economía inicial → Cada clase encuentra una mejora equipable, un consumible comprable y un objeto vendible durante el recorrido.
- [ ] **MM-0443** Ajustar la experiencia del itinerario → Una ficha nueva que sigue el recorrido alcanza el nivel de acceso previsto para el encuentro final.
- [ ] **MM-0444** Medir la dificultad por clase → Una partida por arquetipo registra nivel, duración, consumibles y derrotas ante el mismo encuentro de referencia.
- [ ] **MM-0445** Revisar textos en español → Los nombres de NPC, objetivos, ubicaciones y recompensas coinciden entre diálogo, diario y mapa.
- [ ] **MM-0446** Publicar el paquete candidato desde Studio → Un miembro del staff reproduce una edición de mapa, NPC, objeto y misión y la carga en el entorno de prueba.

<a id="bloque-33"></a>

### 33 · Audio, minimapa y accesibilidad

El cliente incluye un primer minimapa plegable del mapa publicado: muestra terreno y muros, el personaje, los portales y los jugadores cercanos recibidos del servidor. El norte corresponde al eje Y decreciente del mapa del editor; la vista permanece orientada igual al cambiar el zoom. Falta validar visualmente sus coordenadas y ampliar los puntos de interés antes de dar por terminados los hitos de minimapa.

**Origen del bloque** — MM-026. **Base de trabajo** — [32](#bloque-32).

- [ ] **MM-0447** Importar audio desde Studio → Un archivo admitido tiene ID, duración, vista previa y referencia de procedencia.
- [ ] **MM-0448** Asignar música por zona → El editor permite elegir una pista y escucharla al entrar en el mapa publicado.
- [ ] **MM-0449** Activar audio mediante interacción → El primer gesto habilita sonido en un navegador con reproducción automática restringida.
- [ ] **MM-0450** Mezclar música y efectos → Dos deslizadores independientes conservan sus valores después de recargar.
- [ ] **MM-0451** Sonorizar acciones → Espada, hechizo, pasos y confirmación de interfaz emiten el efecto correspondiente una vez por evento.
- [ ] **MM-0452** Suavizar transiciones musicales → Cruzar una puerta repetidamente termina con una sola pista activa.
- [x] **MM-0453** Dibujar el minimapa → La esquina superior derecha muestra el mapa con el norte y la orientación documentados.
- [ ] **MM-0454** Representar puntos de interés → Mercader, portal y misión aparecen con símbolos distintos definidos por el contenido.
- [ ] **MM-0455** Convertir coordenadas del minimapa → Los marcadores coinciden con tres celdas de referencia y con la posición del jugador.
- [ ] **MM-0456** Ofrecer controles reasignables → Una tecla alternativa de movimiento y otra de acción funcionan y persisten tras reiniciar.
- [ ] **MM-0457** Revisar el foco de los paneles → Login, selector, mochila y diálogos se recorren con teclado y devuelven el foco al cerrar.
- [ ] **MM-0458** Ofrecer alternativa al arrastre → Un jugador puede mover o equipar un objeto mediante selección y acción de teclado.
- [ ] **MM-0459** Añadir señales equivalentes de audio → La advertencia del jefe y el error de interfaz son perceptibles con el juego silenciado.
- [ ] **MM-0460** Respetar movimiento reducido → Desactivar sacudidas y destellos mantiene visibles el daño y las señales del encuentro.
- [ ] **MM-0461** Probar legibilidad a escala → Ventana mínima y texto ampliado mantienen alcanzables el chat, los objetivos y el botón de entrega.

<a id="bloque-34"></a>

### 34 · Rendimiento y estabilidad

**Origen del bloque** — MM-026. **Base de trabajo** — [33](#bloque-33).

- [ ] **MM-0462** Preparar carga sintética reproducible → Un guion identifica semilla, duración, acciones y mezcla de personajes usados.
- [ ] **MM-0463** Medir la sala concurrida → Con 40 fichas en el mapa se registran por separado coste del tick, memoria y tráfico.
- [ ] **MM-0464** Medir la población objetivo → 100 sesiones durante 30 minutos mantienen p95 de simulación por debajo de 40 ms y se registra el máximo.
- [ ] **MM-0465** Medir la acción bajo latencia → Con 120 ms de ida y vuelta añadidos, movimiento y habilidades convergen con el estado del servidor.
- [ ] **MM-0466** Acotar difusión de entidades → Un jugador recibe altas y bajas al entrar o salir entidades de su zona de interés.
- [ ] **MM-0467** Perfilar la entrada al mapa → La captura identifica las descargas más costosas y separa tiempos de red y renderizado.
- [ ] **MM-0468** Optimizar el renderizado de la zona más densa → El equipo de referencia mantiene una mediana de al menos 50 FPS en el recorrido acordado.
- [ ] **MM-0469** Acotar memoria en navegación prolongada → Tras veinte cruces y un periodo de reposo se comparan texturas, listeners y memoria con la línea base.
- [ ] **MM-0470** Inspeccionar consultas de alta frecuencia → El informe de la carga enumera las consultas más lentas con sus planes de ejecución.
- [ ] **MM-0471** Verificar paginación de catálogos → Una búsqueda en un catálogo grande mantiene orden estable y respuesta acotada por página.
- [ ] **MM-0472** Ensayar reconexión simultánea → Recuperar 100 sesiones distribuye reintentos y conserva un solo personaje activo por ficha.
- [ ] **MM-0473** Ejecutar una prueba de duración → Cuatro horas de movimiento, comercio y combate dejan un informe de memoria y errores por intervalo.
- [ ] **MM-0474** Comprobar integridad tras la carga → Un conciliador confirma unicidad de instancias, saldos no negativos y una sola recompensa por evento.

<a id="bloque-35"></a>

### 35 · Despliegue en Ubuntu y publicación web

**Origen del bloque** — MM-027. **Base de trabajo** — [34](#bloque-34).

- [ ] **MM-0475** Inventariar la instalación de destino → La ficha de preproducción recoge Ubuntu 26.04 LTS, CPU, RAM, disco y nombres de host elegidos.
- [ ] **MM-0476** Crear deploy/setup-ubuntu.sh → Una máquina de ensayo limpia termina con Docker, Compose, Nginx, Certbot y ufw disponibles.
- [ ] **MM-0477** Hacer repetible el aprovisionamiento → Una segunda ejecución conserva servicios, certificados y volúmenes existentes.
- [ ] **MM-0478** Construir imágenes de entrega → Las tres aplicaciones se identifican por el mismo commit y el manifiesto registra sus imágenes exactas.
- [ ] **MM-0479** Separar entornos y secretos → Preproducción y producción usan credenciales y volúmenes propios y pueden arrancar de forma independiente.
- [ ] **MM-0480** Preparar el sistema de archivos de assets → El servidor lee versiones publicadas y la cuenta del Studio escribe únicamente en los directorios previstos.
- [ ] **MM-0481** Configurar el proxy del juego → deploy/nginx.conf enruta play al cliente interno en 3000 y sirve los recursos publicados.
- [ ] **MM-0482** Configurar el proxy de la API → api llega al servidor en 2567 y mantiene una sesión WebSocket a través de Nginx.
- [ ] **MM-0483** Configurar el acceso privado al Studio → studio llega al puerto interno 4000 desde la red de staff y pide identificación de aplicación.
- [ ] **MM-0484** Aplicar firewall → Las comprobaciones desde el exterior y desde la red de gestión coinciden con la matriz de puertos documentada.
- [ ] **MM-0485** Activar HTTPS y WSS → Los tres nombres de host presentan sus certificados previstos y la conexión de juego se negocia sobre TLS.
- [ ] **MM-0486** Ensayar renovación de certificados → La comprobación de renovación finaliza y la recarga de Nginx conserva un punto de entrada válido.
- [ ] **MM-0487** Ordenar migraciones y arranque → El simulacro con dos procesos ejecuta la migración una vez antes de admitir tráfico nuevo.
- [ ] **MM-0488** Ensayar reversión de aplicación → Se recupera la imagen previa con un esquema compatible y un cliente vuelve a entrar al mapa.
- [ ] **MM-0489** Redactar deploy/README_DEPLOY.md → Otra persona instala, actualiza y revierte en preproducción siguiendo los comandos y comprobaciones descritos.

<a id="bloque-36"></a>

### 36 · Observabilidad, copias y restauración

**Origen del bloque** — MM-027. **Base de trabajo** — [35](#bloque-35).

- [ ] **MM-0490** Estructurar los registros → Un ID de operación permite seguir una entrega de misión entre API, sala y escritura persistente.
- [ ] **MM-0491** Evitar datos privados en registros → Las muestras de autenticación y recuperación omiten contraseñas, tokens y contenido de credenciales.
- [ ] **MM-0492** Construir el panel operativo → El panel muestra sesiones, errores de acceso, latencia, retraso de tick y saturación de base de datos.
- [ ] **MM-0493** Alertar de indisponibilidad → Una interrupción de prueba avisa al responsable y la recuperación cierra el incidente.
- [ ] **MM-0494** Alertar de capacidad de disco → Una medición simulada de espacio bajo identifica volumen y procedimiento de intervención.
- [ ] **MM-0495** Programar copias base de PostgreSQL → La ejecución automática crea un respaldo identificable y verifica su legibilidad en almacenamiento separado.
- [ ] **MM-0496** Archivar los registros WAL → Una escritura testigo se puede recuperar en una restauración a un instante situado entre dos copias base.
- [ ] **MM-0497** Respaldar assets y revisiones → El archivo restaurable conserva manifiestos, imágenes, audio y las huellas originales.
- [ ] **MM-0498** Proteger y rotar las copias → Una cuenta de restauración puede leer la copia cifrada y la retención conserva las generaciones definidas.
- [ ] **MM-0499** Vigilar la frescura de copias → Interrumpir un ciclo de archivado genera una alerta antes de superar el objetivo de pérdida de datos.
- [ ] **MM-0500** Restaurar en un entorno vacío → Una instalación independiente levanta datos y la versión de contenido referenciada por las fichas.
- [ ] **MM-0501** Recuperar tras perder Redis → Las sesiones se reconstruyen o piden nuevo acceso y los bienes confirmados coinciden con PostgreSQL.
- [ ] **MM-0502** Medir la recuperación de extremo a extremo → El acta registra hora del último dato recuperado y tiempo hasta el primer acceso jugable, frente a 15 min y 2 h.
- [ ] **MM-0503** Documentar la guardia → Cada alerta tiene responsable, acción inicial, criterio de escalado y comprobación de recuperación.

<a id="fase-6"></a>

## Fase 6 · Beta, lanzamiento y operación

**Evidencia de salida.** Acta de apertura, revisión de la primera semana y responsables de mantenimiento asignados.

[37 · Validación integral y beta](#bloque-37) · [38 · Apertura pública y operación continua](#bloque-38)

<a id="bloque-37"></a>

### 37 · Validación integral y beta

**Origen del bloque** — Ampliación del alcance. **Base de trabajo** — [36](#bloque-36).

- [ ] **MM-0504** Crear cuentas de prueba por rol → PLAYER, GM y ADMIN reproducen exclusivamente las acciones de su matriz en el entorno candidato.
- [ ] **MM-0505** Probar los navegadores previstos → La misma ficha entra, combate, usa chat y entrega una misión en Chromium, Firefox y WebKit de escritorio.
- [ ] **MM-0506** Probar el recorrido desde cero → Una persona sin datos previos alcanza su primera recompensa siguiendo solo la interfaz.
- [ ] **MM-0507** Probar una sesión cooperativa completa → Dos cuentas forman grupo, superan el encuentro final y comprueban XP y botín propios.
- [ ] **MM-0508** Probar economía con cierre inesperado → Reiniciar tras una confirmación de comercio conserva la propiedad y los saldos finales de ambas fichas.
- [ ] **MM-0509** Probar una actualización con datos antiguos → Una copia de la versión anterior migra y conserva personajes, inventarios y misiones activas.
- [ ] **MM-0510** Probar los controles de privacidad → Una solicitud de cuenta de prueba sigue el flujo documentado de consulta y gestión de sus datos.
- [ ] **MM-0511** Revisar licencias de la versión candidata → Cada recurso distribuido figura en el inventario con licencia y atribución cuando procede.
- [ ] **MM-0512** Preparar el soporte al jugador → El juego permite ubicar contacto, normas de convivencia y formulario de incidencias.
- [ ] **MM-0513** Abrir una beta acotada → La cohorte de prueba recibe acceso y sus sesiones quedan diferenciadas en las métricas.
- [ ] **MM-0514** Clasificar incidencias de beta → Cada informe reproducible tiene gravedad, responsable, versión y resultado esperado.
- [ ] **MM-0515** Verificar correcciones críticas → Cada fallo de pérdida de progreso, bloqueo de acceso o duplicación tiene una repetición satisfactoria en la candidata.
- [ ] **MM-0516** Congelar la candidata → Commit, imágenes, migraciones, protocolo y manifiesto quedan anotados como una combinación reproducible.
- [ ] **MM-0517** Celebrar la revisión de salida → El acta registra resultados de carga, restauración y recorrido y una decisión con responsable identificado.

<a id="bloque-38"></a>

### 38 · Apertura pública y operación continua

**Origen del bloque** — Ampliación del alcance. **Base de trabajo** — [37](#bloque-37).

- [ ] **MM-0518** Preparar la ventana de apertura → La hoja de lanzamiento fija horario, responsables, contacto y condición de reversión.
- [ ] **MM-0519** Tomar la copia previa al lanzamiento → El operador identifica la copia base, el punto temporal y el manifiesto recuperables.
- [ ] **MM-0520** Desplegar la candidata aprobada → Las huellas en producción coinciden con las registradas en la revisión de salida.
- [ ] **MM-0521** Ejecutar la prueba de humo privada → Una cuenta de prueba completa acceso, movimiento, combate, entrega y reconexión en producción.
- [ ] **MM-0522** Abrir el acceso por tandas → Cada incremento de población deja registro de usuarios, errores y retraso del tick antes de ampliar.
- [ ] **MM-0523** Vigilar las primeras transacciones → El informe de apertura reconcilia compras, intercambios y recompensas de una muestra identificada.
- [ ] **MM-0524** Aplicar el procedimiento de incidencia → Un simulacro identifica quién frena el acceso, preserva evidencias, comunica estado y decide la recuperación.
- [ ] **MM-0525** Verificar el canal de estado → Un aviso de prueba visible desde fuera del juego muestra hora, alcance y próxima actualización.
- [ ] **MM-0526** Revisar el primer día → La guardia registra incidentes, saturación máxima, tasa de acceso y tiempos de respuesta.
- [ ] **MM-0527** Revisar la primera semana → El informe recoge avance por nivel, misiones abandonadas, fuentes y gastos de oro y solicitudes de soporte.
- [ ] **MM-0528** Ensayar el primer parche de contenido → Staff versiona un ajuste de misión en preproducción, valida progreso previo y comprueba su reversión.
- [ ] **MM-0529** Programar mantenimiento periódico → El calendario asigna responsables a restauraciones de prueba, revisión de capacidad, parches y moderación.
- [ ] **MM-0530** Cerrar la entrega 1.0 → La ficha final enlaza la versión instalada, evidencia de aceptación, manual operativo y pendientes con responsable.

<a id="ampliacion-facciones-razas"></a>

## Ampliación · Facciones, razas y clases

Estos bloques amplían el alcance de la versión 1.0. Sus identificadores continúan la numeración existente para preservar referencias. Los bloques se ejecutan cuando sus dependencias están disponibles, antes de la validación de beta. Las facciones, razas, reglas sociales y zonas concretas se decidirán al diseñar el mundo.

<a id="bloque-39"></a>

### 39 · Modelo de facciones y razas

**Base de trabajo** — bloques 02, 03, 04.

- [x] **MM-0531** Definir la identidad de facción → Cada facción tiene ID estable, nombre, descripción, emblema y estado de disponibilidad.
- [x] **MM-0532** Definir la identidad de raza → Cada raza tiene ID estable, nombre, descripción, icono y estado de disponibilidad.
- [x] **MM-0533** Asignar raza a facción → Una raza selecciona una facción existente y el contrato conserva ambos identificadores.
- [ ] **MM-0534** Definir relaciones entre facciones → Una matriz expresa relaciones amistosas, neutrales u hostiles entre dos facciones.
- [ ] **MM-0535** Validar relaciones entre facciones → Una relación incompleta o contradictoria produce un error que identifica ambas facciones.
- [ ] **MM-0536** Definir relaciones con NPC → Un NPC usa una facción identificable y una relación consultable para cada facción de jugador.
- [ ] **MM-0537** Conservar identidades al renombrar → Renombrar una raza o facción mantiene intactas las referencias por ID.
- [ ] **MM-0538** Definir disponibilidad de razas → Una raza oculta deja de ofrecerse para personajes nuevos y conserva sus fichas existentes.
- [x] **MM-0539** Definir combinaciones permitidas → La matriz por raza lista las clases seleccionables mediante identificadores estables.
- [ ] **MM-0540** Validar referencias de clases → Eliminar o retirar una clase usada por una raza produce un diagnóstico con su nombre.
- [ ] **MM-0541** Describir rasgos raciales → Una raza conserva nombre, descripción y referencias a sus rasgos configurables.
- [ ] **MM-0542** Definir apariencia por raza → Cada raza referencia sus apariencias y recursos visuales disponibles.
- [ ] **MM-0543** Definir zona inicial racial → Una raza referencia un mapa publicado y un punto de aparición identificable.
- [ ] **MM-0544** Validar el punto inicial → Un inicio bloqueado, fuera del mapa o inexistente identifica raza, mapa y coordenadas.
- [ ] **MM-0545** Definir reglas de compatibilidad → Una revisión incompatible de raza o facción exige migración o conservación de la anterior.

<a id="bloque-40"></a>

### 40 · Herramientas de facciones y razas en Studio

En desarrollo, las fichas permiten definir relaciones amistosas, neutrales u hostiles y elegir mapa y coordenadas de inicio para una raza. El servidor rechaza relaciones recíprocas contradictorias y posiciones bloqueadas. Quedan pendientes la validación de la matriz completa, la publicación del origen y su uso al crear personajes.

**Base de trabajo** — bloques 09, 10, 11, 15, 39.

- [ ] **MM-0546** Crear catálogo de facciones → Un GM crea, busca y reabre una facción como borrador versionado.
- [ ] **MM-0547** Editar ficha de facción → Nombre, descripción y emblema se conservan tras guardar y reabrir.
- [ ] **MM-0548** Configurar relaciones → El editor muestra una matriz editable y valida cada relación antes de guardar.
- [ ] **MM-0549** Crear catálogo de razas → Un GM crea, busca y reabre una raza como borrador versionado.
- [ ] **MM-0550** Vincular facción a raza → La ficha ofrece facciones existentes y conserva la elegida tras reabrir.
- [ ] **MM-0551** Seleccionar clases por raza → El autor activa y desactiva clases y ve las combinaciones resultantes.
- [ ] **MM-0552** Configurar apariencias raciales → El autor selecciona las apariencias disponibles y previsualiza sus recursos.
- [ ] **MM-0553** Asignar rasgos a una raza → Una lista permite seleccionar rasgos existentes y consultar sus descripciones.
- [ ] **MM-0554** Elegir mapa inicial → La ficha selecciona un mapa existente y muestra sus puntos de aparición.
- [ ] **MM-0555** Seleccionar punto inicial → El autor localiza el punto de una raza sobre el mapa y guarda su referencia.
- [ ] **MM-0556** Mostrar dependencias de raza → La ficha enlaza facción, clases, apariencias, rasgos y mapa inicial.
- [ ] **MM-0557** Mostrar dependencias de facción → La ficha enumera razas, NPC y contenido que usan esa facción.
- [ ] **MM-0558** Previsualizar selección de personaje → El equipo recorre facción, raza, apariencia y clase con los borradores cargados.
- [ ] **MM-0559** Validar una publicación racial → Una combinación sin clase o un inicio no válido bloquea la publicación con detalle.
- [ ] **MM-0560** Versionar y revertir contenido → Publicar y revertir conserva las referencias completas de facciones y razas.

<a id="bloque-41"></a>

### 41 · Creación de personaje y mundo

Al publicar un mapa, se incluyen los orígenes disponibles cuya raza tiene facción, clases y punto inicial válido en un mapa de esa versión. El cliente ofrece esas combinaciones y el servidor valida la selección y guarda la posición inicial. Los personajes anteriores conservan sus datos. La ficha visual completa, las apariencias por raza y la gestión de versiones de identidad siguen pendientes. [Prueba de creación con origen](apps/server/test/character-origins.integration.mjs)

**Base de trabajo** — bloques 06, 07, 16, 17, 39, 40.

- [ ] **MM-0561** Mostrar facciones disponibles → La creación presenta nombre, emblema y descripción de cada facción habilitada.
- [ ] **MM-0562** Filtrar razas por facción → Elegir facción actualiza la lista y evita seleccionar razas ajenas.
- [ ] **MM-0563** Mostrar ficha racial → Elegir raza presenta descripción, rasgos, apariencias y lugar de origen.
- [ ] **MM-0564** Filtrar clases por raza → El formulario presenta exclusivamente las clases permitidas para la raza elegida.
- [ ] **MM-0565** Seleccionar apariencia racial → La vista previa cambia de apariencia sin perder la selección de raza.
- [x] **MM-0566** Validar combinaciones en servidor → Una petición manipulada con raza o clase no permitida recibe rechazo y no crea ficha.
- [ ] **MM-0567** Guardar facción y raza → La ficha persistida conserva sus identificadores y versión de contenido.
- [ ] **MM-0568** Mantener personajes anteriores → La migración asigna un origen definido a personajes previos y conserva su progreso.
- [x] **MM-0569** Crear personaje en su origen → Un personaje nuevo aparece en el mapa y punto inicial de su raza.
- [ ] **MM-0570** Recuperar ubicación posterior → Tras desplazarse y volver a entrar, el personaje recupera la ubicación guardada.
- [ ] **MM-0571** Resolver origen no disponible → Un inicio retirado devuelve un error recuperable sin crear una ficha incompleta.
- [ ] **MM-0572** Mostrar identidad de otros personajes → La ficha visible de otro jugador presenta raza y facción según la configuración.
- [ ] **MM-0573** Aplicar actitud de NPC → Un NPC responde con la relación correspondiente a la facción del personaje.
- [ ] **MM-0574** Aplicar restricciones de contenido → Una misión o entrada restringida muestra el motivo cuando el personaje no cumple el requisito.
- [ ] **MM-0575** Probar dos orígenes completos → Dos personajes de razas distintas aparecen en sus zonas y conservan selección y posición tras reconectar.

<a id="bloque-42"></a>

### 42 · Reglas sociales, pruebas y entrega

**Base de trabajo** — bloques 18, 19, 24, 25, 26, 37, 39, 40, 41.

- [ ] **MM-0576** Definir reglas de agrupación → La configuración decide si personajes de facciones distintas pueden formar grupo.
- [ ] **MM-0577** Validar invitaciones de grupo → Una invitación prohibida informa el motivo a quien la envía.
- [ ] **MM-0578** Definir comunicación entre facciones → La configuración determina los canales y destinatarios accesibles por facción.
- [ ] **MM-0579** Aplicar reglas de comercio → Una transacción entre facciones respeta la política y conserva saldos ante rechazo.
- [ ] **MM-0580** Definir política PvP → Las reglas por zona y relación determinan cuándo se permite atacar a otro jugador.
- [ ] **MM-0581** Validar ataques en servidor → Un ataque prohibido entre facciones no aplica daño ni consume recursos.
- [ ] **MM-0582** Mostrar actitud y objetivos → La interfaz identifica la relación con texto o icono además del color.
- [ ] **MM-0583** Restringir misiones por identidad → Una misión puede requerir facción o raza y explica un requisito no cumplido.
- [ ] **MM-0584** Aplicar reputación inicial → El personaje recibe los valores iniciales definidos para su facción y raza.
- [ ] **MM-0585** Guardar cambios de reputación → Una recompensa modifica reputación una sola vez y persiste tras reconectar.
- [ ] **MM-0586** Comprobar rasgos raciales → Un rasgo configurado aplica su efecto permitido con validación autoritativa.
- [ ] **MM-0587** Cubrir cambios de contenido activo → Publicar una revisión conserva o migra la identidad y progreso de personajes existentes.
- [ ] **MM-0588** Probar reversión de contenido → Revertir una versión conserva la lectura de fichas y ubicaciones de prueba.
- [ ] **MM-0589** Probar permisos de autoría → GM edita borradores y ADMIN publica conforme a los permisos del Studio.
- [ ] **MM-0590** Validar recorrido de facciones → Dos jugadores de facciones distintas completan creación, inicio, interacción y reconexión en la candidata.
