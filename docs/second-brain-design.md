# Second Brain design spec (locked)

This is the contract for two tabs of the Second Brain workspace: **Dashboard** and **Agent Network**. It was locked from two reference samples supplied as written descriptions: "Neon Dusk demo" (sample 1) and "Kanban software factory" (sample 2). Where a sample and real data disagree, real data wins, and the difference is recorded under [Decisions](#decisions).

Change this file first, then the code. `client/src/neon.spec.ts` reads the token table below and fails when `client/src/neon.css` drifts from it.

## Tokens

All colors live in `client/src/neon.css` on `.nd`. Components never carry a hex value, except an agent's own stored color.

| Token        | Value     | Use                                       |
| ------------ | --------- | ----------------------------------------- |
| `--nd-bg`    | `#05050e` | Stage, bottom of the gradient             |
| `--nd-bg2`   | `#0a0a14` | Stage, top of the gradient; Kanban column |
| `--nd-panel` | `#0d0d1c` | Panel, card, callout                      |
| `--nd-line`  | `#262640` | Hairline                                  |
| `--nd-pink`  | `#ff5da2` | Live text                                 |
| `--nd-pink2` | `#ff2e88` | Live edge, glow and primary button        |
| `--nd-lav`   | `#a78bfa` | Structure: spokes, edges, idle dots       |
| `--nd-lav2`  | `#c4b5fd` | Structure: headings, numbers, tags        |
| `--nd-text`  | `#eceaf8` | Body text                                 |
| `--nd-muted` | `#a5a2c4` | Secondary text                            |
| `--nd-dim`   | `#8d8ab0` | Labels and timestamps                     |
| `--nd-edge`  | `#5b5b8c` | Edge of a control                         |

The first eight are from sample 1. The last four are derived so that text reaches 4.5:1 and a control's edge reaches 3:1 on the panel.

**Pink means live or waiting for you. Lavender means structure.** Nothing else is pink, so a pink edge can always be acted on.

The stage is dark in both app themes. It overrides the shared semantic roles (`--text-primary`, `--surface-primary`, …) on its own root, so `Button` and `Input` from `@librechat/client` are used as they are.

## Type, shape, glow

- **JetBrains Mono** for everything on the stage, self-hosted with the latin, latin-ext, vietnamese and symbol subsets.
- Smallest text: 12px for labels, 13px for anything read as a sentence.
- Corners are square. The tag pill is the only rounded shape.
- Edges are 1px hairlines. Glow is a box-shadow scaled by `--nd-glow`, never a blur over text.

## Dashboard (sample 1)

Top to bottom:

1. **Header**: `MINDFERRY / SECOND BRAIN`, then NOTES, LINKS, AGENTS, ORPHANS, closed by a pink-to-lavender gradient rule.
2. **Graph hero**: glowing core labelled `index.md` in the middle, note cards in a column on each side, one SVG spoke from the core to each card. A card shows title, excerpt, tag pill and link count. Selecting a card features it.
3. **Featured callout**: under the core. Title, text, tag, source, date, link count; previous, pause/play, next and position.
4. **Panels**, 4 × 2: VAULT, AGENTS, THEME, SYNC / GRAPH HEALTH, CLIPPER, NOTEBOOKS, API.
5. **Ticker**, with its own pause button.

| Shown                         | Source                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Notes, links, orphans, health | `GET /api/hub/notes`, approved notes, through `dashboardStats`                 |
| Hero cards                    | Up to 2 proposed notes (pink), then approved notes by link count               |
| VAULT                         | Approved notes grouped by category, or by source when uncategorized            |
| AGENTS, ticker                | `GET /api/hub/agents`                                                          |
| THEME                         | Hue, glow, density, graph cards. Presentation only; Reset returns to this spec |
| SYNC                          | `GET /api/hub/sync-status`                                                     |
| CLIPPER                       | The five newest articles saved to the Library, when the Library is on          |
| NOTEBOOKS                     | `GET /api/hub/notebooks`                                                       |
| API                           | This deployment's MCP endpoint and read routes                                 |

## Agent Network (sample 2)

Top to bottom:

1. **Header**: `AGENT / FACTORY`, then AGENTS, TASKS, REVIEW, DONE, and the gradient rule.
2. **Pipeline**: INGEST → TRIAGE → BUILD → REVIEW → SHIP. REVIEW turns pink when its count is above zero.
3. **Agent stations**: one per registered agent, numbered. Name / provider, status, current task, load, pause and review. Rules, skills, sharing, review gate, visibility and profile open below. The last tile adds an agent.
4. **Kanban**: new-task form, then TODO, IN PROGRESS, REVIEW, DONE. Rejected tasks sit in their own strip.
5. **Rooms**, then **Activity**.

| Stage  | Count               |
| ------ | ------------------- |
| INGEST | Every task received |
| TRIAGE | `todo`              |
| BUILD  | `in_progress`       |
| REVIEW | `review`            |
| SHIP   | `done`              |

### Review gates

- A task enters DONE from the board only through Approve. The DONE column refuses drops, and a task in REVIEW cannot be dragged out.
- Approve and Reject can be undone from the notice that follows.
- Each station shows its gate. Gate on: a dispatched agent's result waits in REVIEW. Gate off: it goes straight to DONE. This is what the server does with `sharing.requiresReview`.
- A room stops at its token budget or its last round until you approve or resume.

## Responsive

Breakpoints follow the stage's own width through container queries, because the same tabs also open in a dialog and in the sidebar.

| Stage width  | Hero                                   | Panels | Kanban | Pipeline            |
| ------------ | -------------------------------------- | ------ | ------ | ------------------- |
| 860px and up | Cards, core, cards, with spokes        | 4      | 4      | One row with arrows |
| 520 to 859px | Core, callout, then cards in 2 columns | 2      | 2      | One row             |
| Under 520px  | One column                             | 1      | 1      | Stacked rows        |

The page never scrolls sideways. Everything drag can do also has a button.

## Motion

Spokes flow, the core breathes, the callout advances every 6 seconds and the ticker scrolls. With reduced motion, all of it starts stopped, and the callout and ticker move only when asked. Anything that moves by itself can be paused.

## States

Each data panel has its own loading, error and empty text, so a failed request never reads as "nothing here" or as healthy. Sync health is shown only when the server reports it. A failed action says so next to the control and leaves the item where it was.

## Decisions

- **Four stations, not five.** Sample 2 names Duet beside Lyra. The registry merged Duet into Lyra, whose provider is `Claude Duet`, and maps the id `duet` to `lyra`. A separate Duet station would be invented data. Any agent added to the registry gets a station.
- **The Kanban lives on Agent Network only.** Sample 1 has no board. The Dashboard's AGENTS panel shows the counts and links to it.
- **`index.md` is a label** for the vault's index, not a file that can be opened.
- **The ticker is labelled LATEST**, because it shows the most recent loaded updates and is not a live stream.
