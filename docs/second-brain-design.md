# Second Brain design spec (locked)

This is the contract for two tabs of the Second Brain workspace: **Dashboard** and **Agent Network**. It locks the visual and structural rules for the **Neon Dusk demo** (sample 1) and the **Kanban software factory** (sample 2). Where a sample and real data disagree, real data wins, and the difference is recorded under [Decisions](#decisions).

Change this file first, then the code. `client/src/neon.spec.ts` reads the token table below and fails when `client/src/neon.css` drifts from it.

## Tokens

All colors live in `client/src/neon.css` on `.nd`. Components never carry a hex value, except an agent's own stored color.

| Token        | Value     | Use                                                |
| ------------ | --------- | -------------------------------------------------- |
| `--nd-bg`    | `#05050e` | Stage background, graph void, and inset drop wells |
| `--nd-bg2`   | `#0a0a14` | Control fills, disabled controls, and inset rows   |
| `--nd-panel` | `#0d0d1c` | Panels, note cards, featured dock, stations, board |
| `--nd-line`  | `#262640` | 1px hairline borders                               |
| `--nd-pink`  | `#ff5da2` | Neon pink accent: live borders, dots, review       |
| `--nd-pink2` | `#ff2e88` | Primary button fill and high-contrast glow         |
| `--nd-lav`   | `#a78bfa` | Lavender accent: structure, spokes, tags           |
| `--nd-lav2`  | `#c4b5fd` | Structural headings, numbers, active outlines      |
| `--nd-text`  | `#eceaf8` | Body text                                          |
| `--nd-muted` | `#a5a2c4` | Secondary text                                     |
| `--nd-dim`   | `#8d8ab0` | Labels, timestamps, and disabled control ink       |
| `--nd-edge`  | `#5b5b8c` | Control borders (3:1 minimum on `--nd-panel`)      |

The first eight come from the Neon Dusk palette. The last four are derived so that text reaches 4.5:1 and a control's edge reaches 3:1 on every dark surface, including disabled buttons.

**Pink (`#ff5da2`) means live or waiting for you. Lavender (`#a78bfa`) means structure.**

The stage stays locked to Neon Dusk in both light and dark app themes. It remaps the shared semantic roles (`--text-primary`, `--surface-primary`, …) on `.nd`, so `Button` and `Input` from `@librechat/client` inherit the palette without component restyling.

## Type, shape, glow

- **JetBrains Mono** throughout every element on the stage (headings, body, controls, badges, code, dialogs), self-hosted with the latin, latin-ext, vietnamese and symbol subsets.
- Smallest text: 12px (`0.75rem`) for uppercase labels and tags, 13px (`0.8125rem`) for body copy.
- **Square corners throughout** (`border-radius: 0` on panels, cards, tags, buttons, inputs, avatars, meters). No rounded cards or pills.
- **1px hairline borders** with **subtle neon glow** (`box-shadow` scaled by `--nd-glow`, never a blur over text) on panels, cards, accents and live edges.

## Dashboard (sample 1 — Neon Dusk demo)

Top to bottom:

1. **Header**: `MINDFERRY / SECOND BRAIN`, real `NOTES`, `LINKS`, `AGENTS`, `ORPHANS` stat cells, closed by a glowing pink-to-lavender neon horizon rule.
2. **Graph hero**: radial note-graph stage over a `#05050e` constellation void as the hero element. The glowing core crystal (`index.md`) sits at the exact `(50%, 50%)` geometric center inside concentric hairline orbital frames, with its `index.md` badge anchored beneath so spokes originate from the crystal center; `#0d0d1c` square note cards flank both sides with glowing connection ports; radial SVG spokes (with a pink glow halo on the active spoke) connect `(50, 50)` to every card and cross-link arcs connect hero notes that cite one another in `note.links`. Selecting a card features it.
3. **Featured note inspector**: `#0d0d1c` panel docked cleanly below the radial graph canvas inside the hero so it never obscures the core node or spokes. Shows title, excerpt, square topic tag, source, date, link count (with outgoing/incoming breakdown when linked), previous, pause/play, next and `M/N` position across all vault sizes.
4. **Side/secondary panels**, 4 × 2: `VAULT`, `AGENTS`, `THEME`, `SYNC`, `GRAPH HEALTH`, `CLIPPER`, `NOTEBOOKS`, `API`.
5. **Ticker strip**: always mounted at the bottom (`LATEST`), scrolling real recent agent task and note updates with smooth edge fades, seamless wraparound for any item count, hover-pause, and an explicit pause/play control (or showing an honest zero-activity state when no tasks or notes exist yet).

| Shown                         | Source                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Notes, links, orphans, health | `GET /api/hub/notes`, approved notes, through `dashboardStats`                 |
| Hero cards & cross-links      | Up to 2 proposed notes (pink), then approved notes by link count + wikilinks   |
| VAULT                         | Approved notes grouped by category, or by source when uncategorized            |
| AGENTS, ticker                | `GET /api/hub/agents` + recent `GET /api/hub/notes`                            |
| THEME                         | Hue, glow, density, graph cards. Presentation only; Reset returns to this spec |
| SYNC                          | `GET /api/hub/sync-status`                                                     |
| CLIPPER                       | The five newest articles saved to the Library, when the Library is on          |
| NOTEBOOKS                     | `GET /api/hub/notebooks`                                                       |
| API                           | This deployment's MCP endpoint and read routes                                 |

## Agent Network (sample 2 — Kanban software factory)

Top to bottom:

1. **Header**: `AGENT / FACTORY`, real `AGENTS`, `TASKS`, `REVIEW`, `DONE` stat cells, and the glowing pink-to-lavender rule.
2. **Pipeline**: `01 INGEST → 02 TRIAGE → 03 BUILD → 04 REVIEW → 05 SHIP` conveyor with framed neon `→` connectors (`↓` when stacked on narrow mobile) and real counts. `REVIEW` glows neon pink when its count is above zero.
3. **Agent stations + `STATION +` bay**: one baseline-aligned numbered station per registered agent (`Kem`, `Lyra`, `Mimi`, `OpenClaw`, plus any added agent) showing name, provider/connector, status, role, real skills tags, room assignments, current task, queue load, review gate, pause/resume and expandable rules/sharing/profile controls, followed by a full-header interactive `STATION +` (`+ Add agent`) registration bay.
4. **Kanban board**: proportioned `INGEST // NEW TASK` intake bar (title, optional detail, assignee, optional room) feeding `TODO`, followed by `TODO`, `IN PROGRESS`, `REVIEW`, `DONE` `#0d0d1c` columns with stage subtitles and `#05050e` drop wells. Rejected tasks render in their own `REJECTED` strip when present.
5. **Rooms**, then **Activity**: `ROOMS` bay with active-room selection (`All rooms` or a single selected room), interactive station-member selection (locking the lead station in `members` on both creation and room roster updates), lead task splitting, `@mention` messages, token-budget meter and max-round stop gate, followed by the real chronological task/handoff/evidence/dispatch/review trail.

| Stage  | Count               |
| ------ | ------------------- |
| INGEST | Every task received |
| TRIAGE | `todo`              |
| BUILD  | `in_progress`       |
| REVIEW | `review`            |
| SHIP   | `done`              |

### Review gates

- A task enters `DONE` from the board only through `Approve`. The `DONE` column refuses drops, and a task in `REVIEW` cannot be dragged out.
- `Approve` and `Reject` can be undone from the status notice that follows.
- Each station shows its gate. Gate on: a dispatched agent's result waits in `REVIEW`. Gate off: it goes straight to `DONE`, matching server `sharing.requiresReview`.
- A room stops at its token budget or its last round until approved or resumed.

## Responsive

Breakpoints follow `.nd`'s own width through container queries, because the same workspace also renders inside dialogs and side panels.

| Stage width  | Hero                                   | Panels | Stations | Kanban | Pipeline              |
| ------------ | -------------------------------------- | ------ | -------- | ------ | --------------------- |
| 860px and up | Left cards, centered core, right cards | 4      | 4        | 4      | 5-col row with `→`    |
| 520 to 859px | Centered core, then cards in 2 columns | 2      | 2        | 2      | 5-col row with `→`    |
| Under 520px  | One column                             | 1      | 1        | 1      | Stacked rows with `↓` |

The page never scrolls sideways. Everything drag can do also has a keyboard-accessible button.

## Motion

Spokes flow, the core breathes, the featured inspector advances every 6 seconds and the ticker scrolls. With `prefers-reduced-motion: reduce`, all motion starts stopped, and the featured inspector and ticker move only when explicitly played. Anything that moves automatically can be paused.

## States

Each data panel renders its own loading, error and empty state, so a failed request never reads as zero or healthy. Sync health is shown only when the server reports it. A failed mutation reports inline next to the control and leaves state unchanged.

## Decisions

- **Four default stations (`Kem`, `Lyra`, `Mimi`, `OpenClaw`), not five.** `packages/api/src/hub/agentNetwork.ts` merges legacy `duet` into `Lyra` (`provider: "Claude Duet"`) and `hermes` into `Mimi` (`provider: "Hermes Agent"`). Any agent registered via `+ Add agent` receives its own station.
- **The Kanban lives on Agent Network only.** Sample 1 is the Second Brain dashboard; its `AGENTS` panel surfaces live counts and opens Agent Network.
- **`index.md` is the vault core node label** at the center of the graph hero, not a standalone file route.
- **The ticker is labelled `LATEST`**, reflecting the newest loaded real task and note updates rather than a synthetic stream, and stays mounted when empty with an explicit zero-activity message.
