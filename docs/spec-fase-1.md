# agent-office · Especificación de la fase 1

14/12/2026 · Exportada del documento de claude.ai. Si cambia algo, se actualiza aquí.

## Objetivo y alcance

La fase 1 ("Ver") muestra las plantas, salas y agentes de Claude Code con su estado, y permite saber si el PC está dormido y despertarlo. No lanza agentes ni conversa con ellos: eso llega en fases posteriores y no se adelanta nada.

- **Planta** = un proyecto. **Sala** = un departamento: una carpeta del PC dada de alta en la configuración.
- **Agente** = una sesión de Claude Code en segundo plano (`claude --bg`) cuya carpeta está dentro de una sala.
- **Jefe de planta** = uno por planta. En la fase 1 solo se dibuja en su despacho; su trabajo (sugerir Opus o DeepSeek) empieza en la fase 2.
- Se usa desde el móvil, la tablet y el ordenador con las mismas funciones; solo cambia el layout.
- La implementación la hará DeepSeek. Cada PR la revisa una persona: cambios legibles, máximo 400 líneas, sin commits ni merges sin su OK.

## Arquitectura y seguridad

La web se sirve desde la Raspberry, que siempre está encendida; el PC solo se consulta a través de ella. Todo el tráfico va por Tailscale y no hay puertos abiertos en el router.

```
Móvil/portátil ──Tailscale──▶ Raspberry · gateway ──Tailscale──▶ PC · agent-server
                                      │                               ▲
                                      └──── Wake-on-LAN por cable ────┘
```

La Raspberry es la única puerta al PC: si el PC no responde, ella misma lo despierta por cable.

- **gateway** (Raspberry, Node + TypeScript): sirve la web, envía el Wake-on-LAN por cable, sabe si el PC responde y reenvía las peticiones al PC.
- **agent-server** (PC, Windows, Node + TypeScript): lee la configuración de departamentos, consulta el CLI de Claude y evita que Windows se suspenda mientras hay agentes trabajando.
- **web** (Angular 22): la oficina en pixel art.
- **shared**: los tipos del contrato entre las tres partes.

### Reglas de seguridad (no se negocian)

1. Los dos servidores escuchan solo en `127.0.0.1` y se publican en la red de Tailscale con `tailscale serve`. Nada de `tailscale funnel`.
2. Las ACL de Tailscale solo dejan llegar al PC desde la Raspberry. No hay pantalla de login: el acceso lo controla Tailscale.
3. Se rechaza cualquier `Origin` distinto del permitido. Una petición que cambia algo sin `Origin` válido se rechaza.
4. El CLI se ejecuta con `execFile`/`spawn` y `shell: false`, con argumentos fijos. Nunca se monta un comando de shell con texto.
5. La web envía ids, nunca rutas. Las rutas viven solo en la configuración local de agent-server.
6. Nunca se saltan los permisos de los agentes: ni `--dangerously-skip-permissions`, ni `bypassPermissions`, ni cambios en sus settings. Aprobar permisos queda fuera: la oficina avisa y la persona entra en la sesión.
7. La MAC, las rutas y cualquier credencial van en configuración local, fuera de git.
8. No se leen ni se parsean los ficheros de `~/.claude/jobs/`.

## Decisiones cerradas

Todas las decisiones abiertas de la fase 1 están tomadas. Se aplican tal cual en el código y en la instalación.

| Tema | Decisión | Consecuencia |
| --- | --- | --- |
| Sesiones que se muestran | Solo en segundo plano (`kind: 'background'`) | Las interactivas se descartan; son las únicas con `state` |
| Cuando no se usa el PC | Se suspende | Wake-on-LAN probado desde suspensión; los agentes se pausan y siguen al despertar |
| Suspensión con agentes trabajando | Se evita, en la fase 1 | agent-server pide a Windows que no se suspenda mientras haya algún agente en `working` |
| Arranque de agent-server | Tarea del Programador de tareas al iniciar sesión, con el usuario del PC | Usa las credenciales del CLI de ese usuario; no hace falta servicio |
| Login | No hay pantalla de login | El acceso lo controla Tailscale |
| Tema visual | Solo claro | Oficina de día; la noche solo aparece con el PC dormido |

## Contrato compartido (shared)

Los tipos viven en `shared/` y los consumen las tres partes. La web nunca recibe una ruta de disco.

```typescript
export type AgentState = 'working' | 'blocked' | 'done' | 'failed' | 'stopped';
export type PcStatus = 'unknown' | 'online' | 'offline' | 'waking';

export interface Department { id: string; name: string }
export interface Floor { id: string; name: string; departments: Department[] }

export interface Agent {
  id: string;              // id corto del CLI (el de claude attach)
  name: string | null;
  departmentId: string;
  state: AgentState;
  waitingFor: string | null;
  startedAt: number;       // ms Unix
}

export interface OfficeSnapshot { floors: Floor[]; agents: Agent[]; updatedAt: number }
export interface PcStatusResponse { status: PcStatus }
export interface ApiError { error: 'cli' | 'pc-offline' | 'origin' | 'not-found' }
```

### Endpoints

| Servidor | Método y ruta | Respuesta | Errores |
| --- | --- | --- | --- |
| agent-server | `GET /api/health` | `{ ok: true }` | — |
| agent-server | `GET /api/office` | `OfficeSnapshot` | `502 { error: 'cli' }` |
| gateway | `GET /api/pc/status` | `PcStatusResponse` | — |
| gateway | `POST /api/pc/wake` | `202 PcStatusResponse` | `403 { error: 'origin' }` |
| gateway | `GET /api/office` | reenvía la de agent-server | `503 { error: 'pc-offline' }` |

### Lo que devuelve el CLI

`claude agents --json --all` devuelve un array, comprobado con una salida real el 14/12/2026 y con la [documentación de agent view](https://code.claude.com/docs/en/agent-view):

- Siempre: `cwd` (en Windows, con barras invertidas), `kind` (`interactive` o `background`) y `startedAt` (ms Unix).
- Solo en segundo plano: `id` (id corto, el de `claude attach`) y `state`, que vale `working`, `blocked`, `done`, `failed` o `stopped`: los mismos valores que `AgentState`.
- Mientras el proceso vive: `pid` y `status` (`busy`, `waiting` o `idle`). Una sesión terminada ya no los trae.
- Con `status: 'waiting'`: `waitingFor`, que puede valer `permission prompt`, `input needed`, `sandbox request`, `worker request` o `dialog open`.
- Opcionales: `sessionId` y `name`.

Ejemplo real de una sesión en segundo plano terminada:

```json
{ "id": "0e92924f", "cwd": "C:\\Users\\usuario\\proyectos\\agents-office", "kind": "background", "startedAt": 1797280833462, "sessionId": "0e92924f-25c9-4af3-9ab7-e9b42e9e53a8", "name": "revisor", "state": "done" }
```

Una entrada con un `state` que no está en esa lista se descarta. `waitingFor` solo se copia al `Agent` si viene como texto; si no, `null`.

## agent-server (PC)

agent-server traduce la salida del CLI de Claude a un `OfficeSnapshot` y mantiene el PC despierto mientras algún agente trabaja. Es de solo lectura en la fase 1.

1. **Configuración local** (fuera de git): plantas y, en cada una, departamentos con `{ id, name, path }`. Al arrancar se valida: `id` en formato slug y sin repetir, `path` absoluto y existente. Si algo falla, el servidor no arranca.
2. **Módulo CLI**, el único que llama a `claude`: `execFile(claudePath, ['agents', '--json', '--all'], { shell: false, timeout })`. En Windows, `claude` es un `.cmd` de npm que `execFile` sin shell no puede lanzar, así que la configuración local lleva `claudePath`: la ruta absoluta del ejecutable real (por ejemplo `…\node_modules\@anthropic-ai\claude-code\bin\claude.exe`), validada al arrancar como fichero existente. La salida se parsea como `unknown` y se valida con type guards; lo que no encaja se descarta.
3. **Filtro**: solo `kind === 'background'`.
4. **Del agente a la sala**: se normalizan las rutas (barras, mayúsculas y minúsculas en Windows, `path.resolve`). Un `cwd` igual a la ruta de un departamento o dentro de ella pertenece a ese departamento; si encajan varios, gana la ruta más larga. Esto cubre los worktrees en `.claude/worktrees/`. Un agente fuera de todos los departamentos se ignora.
5. **Caché**: una sola llamada al CLI a la vez; el resultado se reutiliza unos 3 s para que varias pestañas no lancen varios procesos.
6. **Mantener despierto**: agent-server consulta el CLI por su cuenta cada 30 s, aunque nadie tenga la web abierta, y reutiliza la caché del punto 5. Si hay algún agente en `working`, pide a Windows que no se suspenda; si no queda ninguno, retira la petición. `blocked` no cuenta: el agente espera a la persona y puede pausarse. Si la consulta falla, se mantiene lo que hubiera. Mecanismo, comprobado en el PC el 15/12/2026:
   - Un módulo propio lanza `powershell.exe` con `spawn`, `shell: false`, `windowsHide: true` y argumentos fijos: `-NoLogo -NoProfile -NonInteractive -Command <script>`. El script es una constante del código, sin nada que venga de fuera:
     ```powershell
     $ErrorActionPreference = 'Stop'; Add-Type -Namespace AgentOffice -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'; if ([AgentOffice.Power]::SetThreadExecutionState([uint32]'0x80000001') -eq 0) { exit 1 }; [Console]::Out.WriteLine('ready'); [void][Console]::In.ReadToEnd()
     ```
   - `0x80000001` es `ES_CONTINUOUS | ES_SYSTEM_REQUIRED`: impide la suspensión por inactividad, pero no la que pide la persona (botón, menú Inicio). La pantalla puede apagarse. Sin `ES_DISPLAY_REQUIRED` ni `ES_AWAYMODE_REQUIRED`.
   - La petición dura lo que vive el proceso hijo, que se queda esperando en su stdin. Para retirarla, agent-server cierra el stdin y el hijo termina. Si agent-server se cae, el stdin se cierra solo y el hijo termina también: nunca queda el PC despierto por un proceso huérfano.
   - Como mucho un proceso hijo a la vez. Si el hijo muere solo o no escribe `ready`, se registra y se vuelve a intentar en la siguiente consulta.
   - En otro sistema que no sea Windows, el módulo no hace nada.
7. **Red**: escucha en `127.0.0.1`, rechaza `Origin` no permitido y se publica con `tailscale serve`.

Tests con Vitest: validación de la configuración, parseo del JSON (entradas buenas, malas y vacías), asignación de rutas (prefijos parecidos como `web` y `web-old`, mayúsculas, worktrees), filtro de interactivas, rechazo de `Origin` y la lógica de mantener despierto con el proceso falseado: se pide al pasar a `working`, no se lanza un segundo hijo, se retira cuando ya no queda ninguno y se reintenta si el hijo muere.

## gateway (Raspberry)

El gateway es lo único que la web ve. Sabe si el PC responde, lo despierta y le reenvía las peticiones.

1. **Web**: sirve la build de Angular.
2. **`GET /api/pc/status`**: llama a `/api/health` del PC por Tailscale con un timeout de unos 2 s. Si responde, `online`; si no, `offline`. Durante unos 120 s después de enviar el Wake-on-LAN, y mientras el PC no responda, devuelve `waking`.
3. **`POST /api/pc/wake`**: exige un `Origin` válido. La MAC sale de la configuración local y se valida con una expresión regular. Ejecuta `execFile('wakeonlan', [mac], { shell: false })`, que es lo que ya está probado. Si ya está en `waking`, no lo vuelve a enviar.
4. **`GET /api/office`**: se reenvía al PC. Si el PC no responde, `503 { error: 'pc-offline' }`.
5. **Red**: escucha en `127.0.0.1` y se publica con `tailscale serve`.

Tests con Vitest: estados `online`, `offline` y `waking` (con reloj falseado), rechazo del wake sin `Origin` o con uno ajeno, MAC inválida, no reenviar durante `waking`, y el 503 del reenvío.

## web (Angular 22)

La web es una sola pantalla, la oficina, con un store que consulta el gateway periódicamente. En la fase 1 solo hay una acción: despertar el PC.

### OfficeStore (NgRx SignalStore)

- Estado inicial con valores planos: `{ floors: [], agents: [], selectedFloorId: null, pcStatus: 'unknown', updatedAt: null, isLoadingOffice: false, isWaking: false, error: null }`, con `error: 'loading' | 'waking' | null`.
- `pollOffice` (`rxMethod`): un `timer` que, con `switchMap`, pide `/api/pc/status` y, solo si el PC está `online`, también `/api/office`. Un único `tapResponse` al final. Se arranca en `withHooks.onInit`; nada de `effect`.
- `wakePc` (`rxMethod`): `POST /api/pc/wake`; con la respuesta, `pcStatus` pasa a `waking` y el sondeo sigue.
- `computed`: planta seleccionada, agentes por sala y recuento por estado de la planta.
- Si la planta seleccionada desaparece de la configuración, se cae a la primera (`linkedSignal`).

### Pantalla

- Botones de planta tipo ascensor; la planta actual se ilumina.
- Pizarra con el recuento del día.
- Planta continua: el despacho del jefe y luego una zona por sala, con su cartel colgado y sus mesas.
- Cada mesa: muñeco con la postura del estado, monitor del color del estado, placa con el nombre y, debajo, un cuadradito de color y el texto del estado.
- Con el PC `offline` o `waking`: la oficina a oscuras con la nota de aviso y el botón Despertar.
- Los grids responden al ancho del contenedor (container queries). Mismos componentes en móvil y ordenador; nada se oculta.

### Normas que aplican

- Componentes standalone y `OnPush`; `inject()` en campos privados `readonly #`.
- Textos con ngx-translate; ningún texto visible a mano.
- Iconos solo con `<app-icon name="…" />` del set propio de `web/public/icons/`.
- Botones: clases de Bootstrap (`btn btn-primary`, `btn btn-outline-primary`) con el tema pixel encima; siempre `type="button"`; deshabilitado con `[disabled]`; loading como clase del propio botón.
- Tests con Vitest del store: sondeo con PC `online` y `offline`, error de carga y despertar.

## Diseño visual

Todo lo visual está en `design/` y se integra tal cual: sprites, tema SCSS y reglas en `design/README.md`. Resumen:

La oficina es pixel art en vista frontal, con el ambiente de una oficina corporativa de los 2000 y sin logos ni personajes de ninguna serie. La interfaz forma parte de ese mundo: nada de tarjetas blancas con esquinas redondeadas.

| Estado | Postura | Monitor | Texto |
| --- | --- | --- | --- |
| `working` | Tecleando | Azul `#3A6FD8` | trabajando |
| `blocked` | Mano levantada | Amarillo `#E3B437` | te espera |
| `done` | Relajado, sonriendo | Verde `#7FA65A` | terminado |
| `failed` | Manos en la cabeza | Rojo `#E24B4A` | falló |
| `stopped` | Dormido sobre la mesa, con zetas | Apagado | parado |

- Sprites SVG propios a base de rectángulos, con `shape-rendering: crispEdges`. Sin librerías de dibujo ni de animación.
- Animaciones CSS con `steps()`; se paran con `prefers-reduced-motion`.
- Fuentes: VT323 para el texto (18 px o más) y Silkscreen para carteles y placas.
- Botones en bloque con bisel y sombra dura de 2 px; sin esquinas redondeadas; transiciones instantáneas.
- El jefe: traje oscuro, corbata roja y pelo gris, en un despacho acristalado con persianas.

## Reparto en PRs

La fase 1 son 8 PRs de 400 líneas como máximo (añadidas más borradas), tests incluidos. El lockfile y el código que genera Angular CLI no cuentan. Van en este orden.

| Nº | Parte | Qué incluye | Tests clave |
| --- | --- | --- | --- |
| 1 | shared + agent-server | Tipos, esqueleto, configuración validada, `127.0.0.1`, `/api/health` | Configuración inválida, rechazo de `Origin` |
| 2 | agent-server | Módulo CLI, parseo, filtro, asignación a salas, caché, `/api/office` | JSON malo, rutas parecidas, interactivas fuera |
| 3 | agent-server | Mantener despierto mientras haya agentes en `working` | Se pide y se retira en el momento justo |
| 4 | gateway | Esqueleto, estáticos, `Origin`, `/api/pc/status`, reenvío de `/api/office` | `online`, `offline`, 503 |
| 5 | gateway | `POST /api/pc/wake`, MAC validada, estado `waking` | Sin `Origin`, MAC mala, no reenviar |
| 6 | web | Esqueleto, ngx-translate, `app-icon`, tema pixel de Bootstrap, `OfficeStore` con sondeo | Store: sondeo, error, despertar |
| 7 | web | Oficina: botones de planta, pizarra, despacho del jefe, salas, mesas y sprites | Recuentos y agrupación por sala |
| 8 | web | Oficina a oscuras, nota de aviso y botón Despertar; revisión en móvil y ordenador | Estados del botón en el store |

Si una PR no cabe en 400 líneas, se parte antes de empezar. La 7 es la más probable: los sprites pueden ir en una PR propia.

## Instalación y puesta en marcha

Lo normal es suspender el PC y despertarlo con Wake-on-LAN desde la Raspberry, por cable. Encenderlo desde apagado queda como plan B y exige el paso de la BIOS.

### PC (Windows 11, ASUS PRIME B550-PLUS, red Realtek)

- [x] Disco duro en "Nunca", inicio rápido desactivado, Wake-on-LAN activado en la tarjeta.
- [ ] BIOS, para encender desde apagado: Advanced → APM Configuration → `ErP Ready: Disabled` y `Power On By PCI-E: Enabled`. Probarlo apagando el PC y enviando el paquete desde la Raspberry.
- [ ] Tailscale en modo "Run unattended".
- [ ] agent-server con una tarea del Programador de tareas "al iniciar sesión" con el usuario del PC.
- [ ] `tailscale serve` publicando agent-server en la red de Tailscale.

Desde apagado, Windows se queda en la pantalla de inicio de sesión: la tarea no corre ni hay agentes hasta que alguien entre. Por eso lo normal es suspender.

### Raspberry (joseserver)

- [x] Por cable, con `wakeonlan` funcionando.
- [ ] gateway con arranque automático y publicado con `tailscale serve`.
- [ ] Configuración local con la MAC del PC (fuera de git).

### Tailscale

- [ ] ACL: al PC solo llega la Raspberry; a la Raspberry, el móvil y el portátil.

## Pendiente de verificar y fases siguientes

Antes de programar la fase 1 quedan tres cosas por comprobar; el resto pertenece a fases posteriores.

### Antes de la fase 1

- [x] Sacar una salida real de `claude agents --json --all` y confirmar los nombres de los campos antes de tipar.
- [x] Cómo pedir a Windows que no se suspenda desde Node: proceso hijo de PowerShell con `SetThreadExecutionState`, descrito en el punto 6 de agent-server. Comprobado contra la [documentación de Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-setthreadexecutionstate).
- [ ] Cómo arranca el gateway solo en la Raspberry (por ejemplo, un servicio de systemd).

### Fases siguientes

| Fase | Qué añade | Abierto |
| --- | --- | --- |
| 2 · Mandar | Solicitud de tarea en la sala; el jefe dice "simple" o "compleja"; la persona confirma Opus o DeepSeek; `claude --bg` en la carpeta | Modelo del jefe; si cada sala permite DeepSeek (propuesta: no por defecto); cuándo entra OpenCode; worktrees (`worktree.bgIsolation`) |
| 3 · Crear | "Nuevo proyecto" crea la carpeta, el repositorio git y su sala, dentro de una carpeta base | — |
| 4 · Conversar | Leer lo que responde un agente y contestarle | La documentación no explica cómo enviar un mensaje sin terminal; formato de `claude logs` |
| 5 · Avisar | Informe de cada agente al terminar, tablón del proyecto, correo diario y aviso al momento | Formato del informe; el agente `servidor` aún no menciona OpenCode ni el correo |
