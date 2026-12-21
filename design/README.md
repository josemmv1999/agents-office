# agent-office design kit

Approved visual resources for the web. They are integrated as is: they are not redesigned or "interpreted".
The full phase 1 specification is in the document "agent-office · Phase 1 specification".

## Contents

| Folder               | What is there                                                                    | Use                                                              |
| -------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `sprites/`           | Pixel art SVGs, 1:1 with the mockup                                              | Copy the markup into the components' templates                   |
| `theme/_tokens.scss` | Palette as CSS variables (`--bs-*` and `--ao-*`)                                 | `web/src/styles/`                                                |
| `theme/_floor-styles.scss` | Walls, floor, furniture and ornament of each floor style                   | `web/src/styles/`, last                                          |
| `theme/_pixel.scss`  | Bevelled Bootstrap buttons, scene, signs, blackboard, paper, LED, animations     | `web/src/styles/`, after Bootstrap                               |
| `mockup/`            | The 5 mockup screens (`.dc.html`)                                                | Read only: structure and texts. They do not open outside the canvas |
| `preview/`           | Page that shows everything together                                              | Open `preview/index.html` in the browser                         |

`preview/theme.css` is generated. To regenerate it, from `design/`:

```
npx sass --no-source-map preview/theme.scss preview/theme.css
```

## Sprites

| File                                                      | What it is                                       | On-screen size                            |
| --------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------- |
| `desk-working.svg`                                        | Typing, blue monitor                             | 120 × 130 px (viewBox 24 × 26, scale ×5)  |
| `desk-blocked.svg`                                        | Hand raised, yellow monitor                      | 120 × 130                                 |
| `desk-done.svg`                                           | Relaxed, smiling, green monitor                  | 120 × 130                                 |
| `desk-failed.svg`                                         | Hands on head, red monitor                       | 120 × 130                                 |
| `desk-stopped.svg`                                        | Asleep on the desk with Zs, monitor off          | 120 × 130                                 |
| `decor-frame.svg`, `decor-plant.svg`, `decor-cabinet.svg` | Decoration behind the monitor (one per desk)     | 120 × 130, same grid                      |
| `boss-office.svg`                                         | The boss's glass office with its desk            | 240 × 130 (viewBox 48 × 26)               |
| `boss-bust.svg`                                           | The boss's bust for the phase 2 speech bubble    | 80 × 65                                   |
| `office-night.svg`                                        | Office in the dark (PC asleep)                   | Full width (viewBox 96 × 26)              |
| `building-roof.svg`                                       | Roof: water tank, air conditioning, antenna      | 240 × 80 (viewBox 48 × 16)                |
| `building-elevator.svg`                                   | Elevator on each storey's landing                | 80 × 130 (viewBox 16 × 26)                |
| `building-lobby.svg`, `building-lobby-night.svg`          | Ground floor: entrance and porter, awake/asleep  | 320 × 130 (viewBox 64 × 26)               |
| `review-<phase>.svg` (`checks`, `reviewing`, `fixing`, `approved`, `stopped`) | Reviewer of one PR, a pose per phase | 64 × 72 (viewBox 16 × 18) |

### Reviews and DeepSeek

- The review board is a `.ao-whiteboard` with one `.ao-review` per PR: the reviewer sprite, the branch
  (`.ao-review__branch`), "ronda N de M" and the phase text. The reviewer uses the same look variables as the desks.
- Poses: `checks` waits next to an hourglass, `reviewing` reads the sheet, `fixing` hands it back with red marks,
  `approved` gives a thumb up with a green stamp, `stopped` crosses its arms with a red stamp on the floor.
- A DeepSeek agent is the same desk sprite inside `.ao-look--deepseek`, which sets `--agent-shirt` and `--agent-tie` to
  `--ao-deepseek-shirt` and `--ao-deepseek-tie`. Hair and skin keep the index cycle.
- Both are in the "Revisiones y DeepSeek" section of `preview/index.html`.

### The building

`preview/building.html` shows the office as the cross-section of a building, by day and in the dark. From top to bottom:
`.ao-building__roof` with the roof sprite, `.ao-building__body` (the facades are its side padding) with one
`.ao-storey` per floor and `.ao-lobby`, and `.ao-building__street`.

- Each storey: its blackboard as the top row, then `.ao-storey__landing` with the elevator, the boss's office and the
  rooms, as in phase 1. Below 40rem the elevator is not drawn and the rooms take the whole width.
- The review board hangs between the landing and the boss's office: a `.ao-whiteboard` inside `.ao-storey__reviews`, which
  paints the wall behind it. Below 40rem it takes a whole row.
- In the dark (`.ao-building--night`), each storey is a `.ao-plaque` with the floor name and `office-night.svg`; the
  lobby uses `building-lobby-night.svg`. The wake notice goes above the building, under the header.
- The reception plate says "portería" in the sprite; in the app it is a translated text, like the desk plates.

### Floor styles

`preview/floor-styles.html` shows one storey per style. A style is a class on the storey, `ao-style--<style>`, that sets
five variables and points to its sprites in `sprites/floor-styles/`:

| File | What it is | Size |
| --- | --- | --- |
| `<style>-wall.svg` | Wall behind the sign, repeats sideways; its last rows go behind the desks | 120 × 56 (viewBox 24 × 11.2) |
| `<style>-room.svg` | Wall, baseboard and floor of one row of desks, repeats both ways | 120 × 154 (viewBox 24 × 30.8) |
| `<style>-decor.svg` | Ornament behind the monitor (every style but `office`) | 120 × 130, desk grid |
| `<style>-furniture.svg` | Furniture piece after the last desk | 120 × 130, desk grid |

- They are CSS backgrounds, served from `/floor-styles/`, not inline markup: they have no variables or animations.
- The last rows of the floor have no pattern: the state line is written there. Text on the floor uses
  `--ao-floor-ink`, with at least 4.5 of contrast in every style.
- `office` is the default. The other styles hide `.ao-desk__decor`, the inline ornament of the desk, and draw their own
  as the background of `.ao-desk__sprite`.
- The furniture is an empty `.ao-furniture` as the last child of `.ao-zone__floor`.
- To add a style: its four sprites, a line in the `$styles` map and its name in the contract.

### How they are put together in Angular

- A presentational `DeskComponent` with `input.required<Agent>()`. Its template has the SVG inline, not `<img>`: that way the variables and animations work.
- The desk SVG is built in layers, in this order: decoration → figure (`@switch` on `state`) → monitor, desk, panel and plate.
- The monitor color: `working` `--ao-working`, `blocked` `--ao-blocked`, `done` `--ao-done`, `failed` `--ao-failed`, `stopped` `--ao-screen-off`.
- The plate has the agent's name: `<text x="12" y="23.7" text-anchor="middle" font-family="Silkscreen" font-size="2.1">`.
- The `<style>` blocks inside the SVGs are only for the preview. In the app, the animations come from `_pixel.scss` (`.ao-tap-l`, `.ao-wave`, `.ao-zz-1`…) and the `<style>` is not copied.
- Look of each figure: variables `--agent-hair`, `--agent-skin`, `--agent-shirt` and `--agent-tie` on the classes `.hair`, `.skin`, `.shirt` and `.tie`. It is assigned by desk index, in a cycle:

| Look | Hair      | Skin      | Shirt     | Tie       |
| ---- | --------- | --------- | --------- | --------- |
| 1    | `#4A3A2A` | `#E8B98F` | `#F4F4F0` | `#2B5797` |
| 2    | `#C9A15A` | `#F0C9A0` | `#BFD8F2` | `#3B3B46` |
| 3    | `#2A2A28` | `#B9825A` | `#F4F4F0` | `#A8402E` |
| 4    | `#8C4A2A` | `#E8B98F` | `#E6DCC3` | `#4F7A3A` |

- The decoration also cycles: frame, cabinet, plant.
- Under each desk, the state line: `.ao-state-dot--<state>` + the translated text. Color never goes alone.

## Visual rules

1. No white cards with rounded corners, soft shadows, gradients or pastel chips. Everything is part of the office: signs, blackboard, paper, corkboard.
2. `border-radius: 0` everywhere. 2 px `--ao-outline` outline and a hard shadow.
3. Animations only with `steps()`, and stopped with `prefers-reduced-motion`. No smooth transitions.
4. Fonts: VT323 for text (at least 18 px) and Silkscreen for signs, plates and labels.
5. Buttons: Bootstrap classes (`btn`, `btn-primary`), always `type="button"`. Selected floor with `is-lit`, loading with `is-loading` and `[disabled]`.
6. Colors only from the `_tokens.scss` variables. If a new one is needed, it is added there.
7. Sprites with `shape-rendering: crispEdges` and no drawing or animation libraries.
8. No logos, names or characters from any series.
