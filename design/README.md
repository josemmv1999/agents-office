# Kit de diseño de agent-office

Recursos visuales aprobados para la web. Se integran tal cual: no se rediseñan ni se "interpretan".
La especificación completa de la fase 1 está en el documento "agent-office · Especificación de la fase 1".

## Contenido

| Carpeta              | Qué hay                                                                         | Uso                                                             |
| -------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `sprites/`           | SVG pixel art 1:1 con el mockup                                                 | Copiar el marcado en las plantillas de los componentes          |
| `theme/_tokens.scss` | Paleta como variables CSS (`--bs-*` y `--ao-*`)                                 | `web/src/styles/`                                               |
| `theme/_pixel.scss`  | Botones Bootstrap con bisel, escena, carteles, pizarra, papel, LED, animaciones | `web/src/styles/`, después de Bootstrap                         |
| `mockup/`            | Las 5 pantallas del mockup (`.dc.html`)                                         | Solo lectura: estructura y textos. No se abren fuera del canvas |
| `preview/`           | Página que muestra todo junto                                                   | Abrir `preview/index.html` en el navegador                      |

`preview/theme.css` es generado. Para regenerarlo, desde `design/`:

```
npx sass --no-source-map theme/_pixel.scss preview/theme.css
```

## Sprites

| Fichero                                                   | Qué es                                           | Tamaño en pantalla                        |
| --------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------- |
| `desk-working.svg`                                        | Tecleando, monitor azul                          | 120 × 130 px (viewBox 24 × 26, escala ×5) |
| `desk-blocked.svg`                                        | Mano levantada, monitor amarillo                 | 120 × 130                                 |
| `desk-done.svg`                                           | Relajado, sonriendo, monitor verde               | 120 × 130                                 |
| `desk-failed.svg`                                         | Manos en la cabeza, monitor rojo                 | 120 × 130                                 |
| `desk-stopped.svg`                                        | Dormido sobre la mesa con zetas, monitor apagado | 120 × 130                                 |
| `decor-frame.svg`, `decor-plant.svg`, `decor-cabinet.svg` | Decoración detrás del monitor (una por mesa)     | 120 × 130, misma rejilla                  |
| `boss-office.svg`                                         | Despacho acristalado del jefe con su mesa        | 240 × 130 (viewBox 48 × 26)               |
| `boss-bust.svg`                                           | Busto del jefe para el bocadillo de la fase 2    | 80 × 65                                   |
| `office-night.svg`                                        | Oficina a oscuras (PC dormido)                   | Ancho completo (viewBox 96 × 26)          |

### Cómo se montan en Angular

- Un `DeskComponent` de presentación con `input.required<Agent>()`. Su plantilla lleva el SVG en línea, no `<img>`: así funcionan las variables y las animaciones.
- El SVG de la mesa se compone por capas, en este orden: decoración → muñeco (`@switch` por `state`) → monitor, mesa, panel y placa.
- El color del monitor: `working` `--ao-working`, `blocked` `--ao-blocked`, `done` `--ao-done`, `failed` `--ao-failed`, `stopped` `--ao-screen-off`.
- La placa lleva el nombre del agente: `<text x="12" y="23.7" text-anchor="middle" font-family="Silkscreen" font-size="2.1">`.
- Los `<style>` de dentro de los SVG solo sirven para la vista previa. En la app, las animaciones salen de `_pixel.scss` (`.ao-tap-l`, `.ao-wave`, `.ao-zz-1`…) y el `<style>` no se copia.
- Aspecto de cada muñeco: variables `--agent-hair`, `--agent-skin`, `--agent-shirt` y `--agent-tie` en las clases `.hair`, `.skin`, `.shirt` y `.tie`. Se asigna por índice de mesa, en ciclo:

| Look | Pelo      | Piel      | Camisa    | Corbata   |
| ---- | --------- | --------- | --------- | --------- |
| 1    | `#4A3A2A` | `#E8B98F` | `#F4F4F0` | `#2B5797` |
| 2    | `#C9A15A` | `#F0C9A0` | `#BFD8F2` | `#3B3B46` |
| 3    | `#2A2A28` | `#B9825A` | `#F4F4F0` | `#A8402E` |
| 4    | `#8C4A2A` | `#E8B98F` | `#E6DCC3` | `#4F7A3A` |

- La decoración también va en ciclo: marco, archivador, planta.
- Bajo cada mesa, la línea de estado: `.ao-state-dot--<state>` + el texto traducido. El color nunca va solo.

## Reglas visuales

1. Nada de tarjetas blancas con esquinas redondeadas, sombras suaves, degradados ni chips pastel. Todo es parte de la oficina: carteles, pizarra, papel, corcho.
2. `border-radius: 0` en todo. Contorno de 2 px `--ao-outline` y sombra dura.
3. Animaciones solo con `steps()`, y paradas con `prefers-reduced-motion`. Sin transiciones suaves.
4. Fuentes: VT323 para el texto (mínimo 18 px) y Silkscreen para carteles, placas y etiquetas.
5. Botones: clases de Bootstrap (`btn`, `btn-primary`), siempre `type="button"`. Planta seleccionada con `is-lit`, carga con `is-loading` y `[disabled]`.
6. Colores solo desde las variables de `_tokens.scss`. Si hace falta uno nuevo, se añade allí.
7. Sprites con `shape-rendering: crispEdges` y sin librerías de dibujo ni de animación.
8. Sin logos, nombres ni personajes de ninguna serie.
