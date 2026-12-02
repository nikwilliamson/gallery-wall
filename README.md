# Salon

A to-scale gallery wall planner. Describe a wall (its size, trim, doors, windows, switches and vents), add your pieces at their real sizes, and arrange them by hand or automatically until nothing collides and it looks right. It runs in the browser, keeps everything in that browser, and needs no account.

A new wall opens as an example room and walks you through two steps: **Set up your room** (change the example to your wall, or start from a blank one) and **Choose your frames** (say how many of each size you have, and have them arranged for you). Both can be skipped. After that, **Edit wall** in the top bar is where the wall itself is changed: one panel with its size, trim, spacing and wall features. Doors, switches and the rest are part of the wall while you plan, and can only be moved there.

A wall can also hold optional **layout areas** (where pieces are arranged) and **keep-clear areas** (which auto-arrange leaves alone; a piece that overlaps one gets an amber warning). **Suggest areas** proposes them from the clear stretches between doors and windows. A whole-wall arrange sends each piece to the area it fits best and arranges every area in one step.

**Live:** https://nikwilliamson.github.io/gallery-wall/

## Run it

Node 22 or later and pnpm 10.

```sh
pnpm install
pnpm dev              # the planner at http://localhost:5173
```

```sh
pnpm lint
pnpm typecheck
pnpm test             # unit tests (Vitest)
pnpm test:coverage    # the same, with the coverage thresholds on the two packages
pnpm build
pnpm e2e              # Playwright, against a production build served under a sub-path
```

The first `pnpm e2e` needs a browser: `pnpm --filter @salon/web exec playwright install chromium`.

`#/debug` is the layout engine's own page: a wall as JSON in, the arrangement out.
`#/frames` draws every frame in the retailer list (`items/frameInventory.csv`) as the planner would, for checking the list.

## Layout

```
packages/geometry   units, rectangles, keep-outs, collisions, snapping, alignment. No DOM.
packages/layout     the arrangement engine: Grid, Row, Salon, Symmetric. No DOM.
apps/web            the planner (React, SVG canvas, Zustand, IndexedDB)
  src/doc           the wall document: schema, migrations, pure edits
  src/store         document store with undo, UI store, actions
  src/interaction   the pointer state machine, keymap, snapping
  src/canvas        the wall drawn as SVG, in layers
  src/panels        library, layers, inspector
  src/wallEdit      the Edit wall panel and new-wall onboarding
  src/app           start-up, saved walls, File menu, exports
  src/worker        the engine in a Web Worker
  e2e               Playwright specs
docs                the PRD, the plan, the gate, spikes and screenshots
```

Dependencies run one way: `geometry ← layout ← apps/web`.

## Where things are decided

- `docs/PRD.md`: what Salon is for.
- `docs/PLAN.md`: the implementation plan, every scope change, and what each milestone built.
- `docs/gate-v1.md`: the v1 gate: the automated journey, how to run it locally and against the deployed site, and the manual pass.

## Not built yet, on purpose

- **v1.1:** the hang guide (where each nail goes, hang order) and the PDF.
- **v1.5:** photos of the artwork, 1:1 paper templates, a shopping list, a share link, sloped ceilings.

Until v1.1, Salon plans the wall; it does not yet tell you where to put the nails.
