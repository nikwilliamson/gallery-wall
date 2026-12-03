# Salon Visual Refresh (Direction G) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the planner look like design direction G (warm palette, one typeface, the wall as a room, pieces with depth, thumbnails in the lists) with no change in behaviour, and with every repeated look defined once.

**Architecture:** Colours move into CSS tokens (`globals.css`) and the canvas theme (`canvas/theme.ts`); nothing else may name a colour, and a lint rule enforces it. Repeated looks become shared components and constants in a new `apps/web/src/ui/` folder, and existing call sites are moved onto them before any restyling, so each restyle is a one-file change. The room and the shadows are new SVG layers drawn with presentation attributes only.

**Tech Stack:** React 19, Tailwind 4, shadcn/Radix primitives, SVG canvas, Vitest, Playwright, ESLint 10.

**Spec:** `docs/superpowers/specs/2026-12-02-visual-refresh-design.md` (tokens table and constraints). Visual reference: https://claude.ai/artifact/KJud1CFJ9Aeih8TUBAKkhv#artboard-Refresh

## Global Constraints

- No behaviour change. Every accessible name, `data-testid`, `data-part`, `data-piece` and `data-layer` stays as it is.
- Colours appear only in `apps/web/src/styles/globals.css` and `apps/web/src/canvas/theme.ts`. Component class names use token classes (`bg-background`, `text-muted-foreground`, `bg-warning`…), never a hex value or a Tailwind palette class (`bg-neutral-200`, `text-amber-950`).
- The selected, pressed and segmented looks are written once, in `apps/web/src/ui/`. No other file contains the string `bg-primary/10`.
- Canvas SVG uses presentation attributes only (A-29). No CSS classes, no `style`.
- The PNG export keeps `font-family="ui-sans-serif, system-ui…"`: `canvasTheme.labelFontFamily` does not change.
- CSP in `apps/web/index.html` does not change. The font is bundled, not linked.
- Text contrast stays at 4.5:1. `e2e/a11y.spec.ts` must pass with zero serious or critical findings.
- All commands run from the repo root unless a step says otherwise. The full check is `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`.

## Review Focus

1. **Many pieces while dragging.** Fifty shadowed pieces must drag as smoothly as before. Pinned by Task 6's perf run.
2. **PNG export.** The exported picture must still draw with no stylesheet, with shadows and tints and without the floor. Pinned by Task 6's export test.
3. **Round and irregular pieces.** A round mirror or polygon object must cast a shadow of its own shape, not a box, and get a sensible thumbnail. Pinned by Task 3's thumb tests and Task 6's e2e check.
4. **Extreme sizes in thumbnails.** A 72" shelf 1" thick, or a 5 × 7 beside a 24 × 36, must still give a visible thumbnail (never under 3px on a side). Pinned by Task 3's thumb tests.
5. **Zoomed far out or in.** The floor must fill the pane at every zoom and pan, with seams that stay hairlines. Pinned by Task 5's layer test.

## Who runs each task

| Task | Model | Effort | Why |
|---|---|---|---|
| 1 Tokens, font, lint guard | sonnet | medium | Mechanical, values given |
| 2 Shared UI primitives | sonnet | high | Touches about 20 files; must not change behaviour |
| 3 Thumbnails | sonnet | medium | Small pure function plus two list restyles |
| 4 Top bar and panel hierarchy | sonnet | medium | Class changes in a few files |
| 5 Room: floor, fit, wall outline | opus | high | Canvas layers, pan and zoom, pointer pass-through |
| 6 Shadows and art tints | opus | high | SVG filters, export, drag performance |
| 7 Full check and screenshots | sonnet | medium | Run suites, compare with the reference |

Tasks run in order. 3 and 4 may run in parallel after 2; 5 and 6 are sequential (both edit `WallSvg.tsx` and `theme.ts`).

---

### Task 1: Tokens, typeface and the lint guard

**Files:**
- Modify: `apps/web/src/styles/globals.css`, `apps/web/src/main.tsx`, `apps/web/package.json`, `eslint.config.js`
- Modify (migrate palette classes): `apps/web/src/app/PlannerPage.tsx:80`, `apps/web/src/app/StaleTabNotice.tsx:26`, `apps/web/src/panels/layers/ItemLayers.tsx:17`, `apps/web/src/panels/inspector/ItemInspector.tsx:29`, `apps/web/src/panels/inspector/ShelfFields.tsx:55`, `apps/web/src/panels/inspector/LayoutRunStatus.tsx:54`, `apps/web/src/frames/FrameTile.tsx:78`, `apps/web/src/canvas/Canvas.tsx:206`

**Interfaces:**
- Produces: token classes `bg-canvas`, `bg-warning`, `border-warning-border`, `text-warning-foreground`, `bg-overlap`, `border-too-close`, `text-too-close`; font family `'Instrument Sans Variable'` as `--font-sans`.

- [ ] **Step 1: Add the lint guard first, and watch it fail.** In `eslint.config.js` add a block for `files: ['apps/web/src/**/*.tsx']`, `ignores: ['apps/web/src/debug/**']`, with `no-restricted-syntax` on both `Literal` and `TemplateElement` whose text matches:

```
/(?:bg|text|border|ring|fill|stroke|outline|from|to|via)-(?:neutral|gray|slate|zinc|stone|red|orange|amber|yellow|green|blue|indigo|violet|purple|pink|rose)-\d{2,3}|\[#[0-9a-fA-F]{3,8}\]/
```

Message: `Use a colour token from styles/globals.css, not a palette class or hex value.`

Run: `pnpm lint`. Expected: FAIL, naming the eight files listed above.

- [ ] **Step 2: Install the font.** `pnpm --filter @salon/web add @fontsource-variable/instrument-sans@5.3.0`, then `import '@fontsource-variable/instrument-sans';` in `main.tsx` above the globals import.

- [ ] **Step 3: Rewrite the `:root` tokens** in `globals.css` to the spec's table, as hex. Set `--font-sans: 'Instrument Sans Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`. Add the six new tokens and register each in `@theme inline` as `--color-canvas`, `--color-warning`, `--color-warning-border`, `--color-warning-foreground`, `--color-overlap`, `--color-too-close`. Leave the `.dark` block and the sidebar and chart tokens untouched.

- [ ] **Step 4: Migrate the eight files.** `amber-50 → warning`, `amber-300 → warning-border`, `amber-950 → warning-foreground`, `red-600 → overlap`, `amber-700 → too-close`, `neutral-200 → canvas`.

- [ ] **Step 5: Verify.** Run: `pnpm lint && pnpm typecheck && pnpm test`. Expected: PASS. Run: `pnpm --filter @salon/web exec playwright test a11y smoke`. Expected: PASS, and the build output contains an `instrument-sans` `.woff2` under `assets/`.

- [ ] **Step 6: Commit.** `git commit -m "style: warm tokens, Instrument Sans, and a lint guard against raw colours"`

### Task 2: Shared UI primitives, and move every call site onto them

**Files:**
- Create: `apps/web/src/ui/states.ts`, `apps/web/src/ui/Segmented.tsx`, `apps/web/src/ui/headings.tsx`, `apps/web/src/ui/CanvasChip.tsx`, `apps/web/src/ui/Callout.tsx`
- Delete: `apps/web/src/panels/PanelHeading.tsx`
- Modify: `eslint.config.js`, `apps/web/src/components/ui/button.tsx`, and every file `grep -rl "bg-primary/10" apps/web/src` lists (12 today: `app/TopBar.tsx`, `canvas/Canvas.tsx`, `panels/library/GalleryPieces.tsx`, `panels/layers/ItemLayers.tsx`, `panels/layers/FixtureLayers.tsx`, and seven under `panels/inspector/`), plus `panels/LeftPanel.tsx`, `wallEdit/OnboardingPanel.tsx`, `wallEdit/EditWallPanel.tsx`, `app/PlannerPage.tsx`, `app/StaleTabNotice.tsx`, `panels/inspector/ShelfFields.tsx`, `panels/inspector/LayoutRunStatus.tsx`

**Interfaces:**
- Produces:
  - `states.ts`: `export const SELECTED_ROW = 'bg-primary/10 font-medium text-foreground'`, `export const PRESSED = 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'`, `export const SEGMENT_ON = 'data-[state=on]:bg-primary/10 data-[state=on]:text-primary aria-checked:bg-primary/10 aria-checked:text-primary'`.
  - `Segmented.tsx`: `Segmented` and `SegmentedItem`, taking the same props as `ToggleGroup` and `ToggleGroupItem`; `Segmented` defaults `variant="outline"`, `size="sm"`, `spacing={0}`; `SegmentedItem` appends `SEGMENT_ON`.
  - `headings.tsx`: `PanelHeading({ children, meta?: ReactNode })` (h2), `GroupHeading({ children })` (h3), `SubHeading({ children })` (h4). In this task they keep today's classes exactly.
  - `CanvasChip.tsx`: `CanvasChip({ tone?: 'neutral' | 'accent', className?, ...p })` rendering a `<p>`; neutral is `rounded-md bg-popover px-2 py-1 text-xs text-muted-foreground shadow-xs`, accent is `rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary`.
  - `Callout.tsx`: `Callout({ className?, ...p })` rendering a `<div>` with `border border-warning-border bg-warning text-warning-foreground`.

- [ ] **Step 1: Extend the lint guard, and watch it fail.** Add to the Task 1 block a second pattern, `/bg-primary\/1[05]/`, with `ignores` extended by `apps/web/src/ui/**` and `apps/web/src/components/ui/**`. Message: `Use SELECTED_ROW, PRESSED or Segmented from src/ui.` Run: `pnpm lint`. Expected: FAIL in the 12 files.

- [ ] **Step 2: Create the five files** as specified above.

- [ ] **Step 3: Move call sites.** Each `ToggleGroup` that hand-writes the on-state classes becomes `Segmented` / `SegmentedItem`. Each selected list row uses `SELECTED_ROW`; the Edit wall button uses `PRESSED`. The local `GroupHeading` in `LeftPanel.tsx`, `SubHeading` in `GalleryPieces.tsx`, the heading in `OnboardingPanel.tsx:168` and the Edit wall panel's heading import from `ui/headings`. The five floating paragraphs in `Canvas.tsx` (lines 268, 279, 286, 291, 297) become `CanvasChip`, keeping their `data-testid`, `role` and positioning classes. The four warning boxes become `Callout`.

- [ ] **Step 4: Ink primary buttons.** In `button.tsx` the `default` variant becomes `bg-foreground text-background hover:bg-[color-mix(in_oklch,var(--foreground),white_18%)]`.

- [ ] **Step 5: Verify nothing moved.** Run: `pnpm lint && pnpm typecheck && pnpm test && pnpm e2e`. Expected: PASS with no spec edited. `grep -rl "bg-primary/10" apps/web/src` lists only files under `ui/` and `components/ui/`.

- [ ] **Step 6: Commit.** `git commit -m "refactor: one home for selected, segmented, heading, chip and callout styles"`

### Task 3: To-scale thumbnails in the library and Layers

**Files:**
- Create: `apps/web/src/ui/thumb.ts`, `apps/web/src/ui/thumb.test.ts`, `apps/web/src/ui/PieceThumb.tsx`
- Modify: `apps/web/src/panels/library/GalleryPieces.tsx` (`SizeChips`), `apps/web/src/panels/layers/ItemLayers.tsx` (row, line 342 on)

**Interfaces:**
- Produces:
  - `thumbSize(w: number, h: number, scale: number, minPx?: number): { w: number; h: number }`: whole pixels, each side at least `minPx` (default 3).
  - `fitScale(w: number, h: number, boxPx: number): number`: the scale at which the longer side is `boxPx`.
  - `LIBRARY_SCALE`: pixels per sixteenth such that 36" is 50px.
  - `PieceThumb({ w, h, scale, shape?: 'rect' | 'ellipse', fill, stroke, strokePx?: number })`: an `aria-hidden` span drawn with inline `style` width, height, background and border (sizes are data, so inline style is right; colours come in as props from the piece's own colours or `currentColor`).

- [ ] **Step 1: Write the failing tests** in `thumb.test.ts`:

```ts
it('keeps proportion', () => expect(thumbSize(16 * 16, 20 * 16, LIBRARY_SCALE)).toEqual({ w: 22, h: 28 }));
it('never drops under the minimum', () => expect(thumbSize(72 * 16, 1 * 16, fitScale(72 * 16, 16, 18))).toEqual({ w: 18, h: 3 }));
it('fits the longer side to the box', () => expect(fitScale(10 * 16, 8 * 16, 18) * 10 * 16).toBeCloseTo(18));
it('survives a zero size', () => expect(thumbSize(0, 0, 1)).toEqual({ w: 3, h: 3 }));
```

- [ ] **Step 2: Run** `pnpm test thumb`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement** `thumb.ts` and `PieceThumb.tsx`.

- [ ] **Step 4: Run** `pnpm test thumb`. Expected: PASS.

- [ ] **Step 5: Library tiles.** `SizeChips` becomes a `grid-cols-4 gap-1.5` of buttons `h-[84px]`, column layout, thumbnail above the size text, both bottom-aligned; thumbnail uses `LIBRARY_SCALE`, the current orientation, `stroke` `currentColor` at 2px and `fill` `var(--popover)` for frames, solid `var(--muted)` for canvases. The button keeps `data-piece`, `title`, `ENTRY` and the drag handlers.

- [ ] **Step 6: Layers rows.** Row height `h-7 → h-8`. Before the name, a 20px square holding `PieceThumb` at `fitScale(w, h, 18)`: frames use their frame colour as stroke and mat colour (or `var(--popover)`) as fill; round mirrors and circles use `shape="ellipse"`; TVs are solid `var(--foreground)`; shelves and objects solid `var(--muted-foreground)`. Group rows get no thumbnail.

- [ ] **Step 7: Verify.** Run: `pnpm lint && pnpm typecheck && pnpm --filter @salon/web exec playwright test items frames groups shelves keyboard a11y onboarding`. Expected: PASS.

- [ ] **Step 8: Commit.** `git commit -m "feat: to-scale thumbnails in the library and Layers"`

### Task 4: Top bar and panel hierarchy

**Files:**
- Modify: `apps/web/src/app/TopBar.tsx`, `apps/web/src/ui/headings.tsx`, `apps/web/src/panels/inspector/fields.tsx:85-95` (`Section`), `apps/web/src/app/SaveStatus.tsx`

- [ ] **Step 1: Top bar.** Header `h-11 → h-14`, `px-3 → px-4`. Wordmark `text-lg font-bold tracking-tight`. `EditWall` and the History buttons go from `size="sm"` / `icon-sm` to `default` / `icon` (32px). `ArrangeButton` becomes `variant="default"` and moves to the right-hand group, last. Order on the right: SaveStatus, History, UnitToggle, Arrange.

- [ ] **Step 2: Save status.** Add a 14px lucide `Check` before "Saved" (`aria-hidden`); keep `data-testid="save-status"` and its text unchanged.

- [ ] **Step 3: Headings.** `PanelHeading`: `flex items-baseline justify-between px-3 pt-3.5 pb-2 text-[15px] font-semibold text-foreground`, no bottom border, `meta` in `text-xs font-normal text-muted-foreground`. `Section` title in `fields.tsx`: `text-sm font-semibold`. `GroupHeading` and `SubHeading` unchanged.

- [ ] **Step 4: Verify.** Run: `pnpm --filter @salon/web exec playwright test planner history-modes edit-wall a11y smoke keyboard`. Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "style: taller top bar, primary Arrange, clearer panel titles"`

### Task 5: The room: floor, larger fit, lighter wall outline

**Files:**
- Create: `apps/web/src/canvas/layers/RoomLayer.tsx`, `apps/web/src/canvas/layers/RoomLayer.test.tsx`
- Modify: `apps/web/src/canvas/theme.ts`, `apps/web/src/canvas/WallSvg.tsx:252-256`, `apps/web/src/canvas/Canvas.tsx:30`

**Interfaces:**
- Produces:
  - Theme fields: `floorFill: '#b9956a'`, `floorSeamStroke: '#8a6b45'`, `floorSeamOpacity: 0.35`, `floorSeamPx: 1`, `floorSeamSpacing: 384` (24" in sixteenths), `roomReach: 40` (how many wall-widths the floor runs past the wall each way).
  - `RoomLayer({ bounds: Rect, theme: CanvasTheme, pxPerUnit: number })`: a `<g data-layer="room" pointerEvents="none">` with one `<rect data-part="floor">` from the wall's floor line downward and `roomReach` wall-widths to each side, and seams as one `<path data-part="seams">`.

- [ ] **Step 1: Write the failing test** (render to static markup, as `wallMarkup.tsx` does):

```ts
it('lays a floor under the wall and far past both ends', () => {
  // wall 4480 × 1584 sixteenths
  const floor = rectOf(markup, '[data-part="floor"]');
  expect(floor.y).toBe(1584);
  expect(floor.x).toBeLessThanOrEqual(-4480 * 40);
  expect(floor.x + floor.width).toBeGreaterThanOrEqual(4480 * 41);
  expect(floor.height).toBeGreaterThanOrEqual(1584 * 40);
});
it('never takes a click', () => expect(markup).toContain('data-layer="room" pointer-events="none"'));
it('keeps seams a hairline at any zoom', () => {
  expect(strokeWidth(render({ pxPerUnit: 0.05 }))).toBeCloseTo(20);
  expect(strokeWidth(render({ pxPerUnit: 2 }))).toBeCloseTo(0.5);
});
it('is left out of the clean picture', () => expect(wallSvgMarkup(doc, size)).not.toContain('data-layer="room"'));
```

- [ ] **Step 2: Run** `pnpm test RoomLayer`. Expected: FAIL.

- [ ] **Step 3: Implement** `RoomLayer`, and render it in `WallSvg` before `WallLayer`, only when `!clean`. Seams are drawn only across the span the floor covers within 3 wall-widths of the wall, so the path stays short.

- [ ] **Step 4: Theme and fit.** `wallStroke '#b9b4a8'`, `wallStrokeWidth 2`. `selectionStroke`, `ghostStroke`, `ghostFill`, `readoutFill` to `'#2447d6'`; `sizeTagText '#1c3ab0'`. `FIT_PADDING_PX 56 → 32`.

- [ ] **Step 5: Run** `pnpm test`. Expected: PASS (update `viewport.test.ts` only if it imports `FIT_PADDING_PX`; it takes padding as an argument today).

- [ ] **Step 6: Verify interaction.** Run: `pnpm --filter @salon/web exec playwright test pan selection placement snapping measure off-wall wall-setup scale-cue gesture-guard`. Expected: PASS. A marquee started on the floor must still select, and a library piece dropped on the floor must still be refused as before.

- [ ] **Step 7: Commit.** `git commit -m "feat: the wall stands in a room, fitted larger"`

### Task 6: Shadows and art tints

**Files:**
- Create: `apps/web/src/canvas/items/artTint.ts`, `apps/web/src/canvas/items/artTint.test.ts`
- Modify: `apps/web/src/canvas/theme.ts`, `apps/web/src/canvas/WallSvg.tsx`, `apps/web/src/canvas/layers/ItemsLayer.tsx` (`ItemGroup`), `apps/web/src/canvas/layers/MovingLayer.tsx`, `apps/web/src/canvas/items/FrameView.tsx`, `apps/web/src/app/exportImage.test.ts`

**Interfaces:**
- Produces:
  - Theme fields: `shadowColor: '#000000'`, `shadowOpacity: 0.3`, `shadowDy: 6`, `shadowDx: 2`, `shadowBlur: 5` (sixteenths, so the shadow is a real 3/8" drop at every zoom), `artTints: ['#d5dde6', '#e6dcc8', '#d7dfd0', '#e8d6cf']`.
  - `artTint(id: string, tints: readonly string[]): string`: a stable pick by a string hash of `id`.
  - `PIECE_SHADOW_ID = 'salon-piece-shadow'`; `WallSvg` renders `<defs><filter id={PIECE_SHADOW_ID} x="-20%" y="-20%" width="140%" height="150%"><feDropShadow …/></filter></defs>` in both the live and the clean form.

- [ ] **Step 1: Write the failing tests.**

```ts
// artTint.test.ts
it('is stable for an id', () => expect(artTint('abc', T)).toBe(artTint('abc', T)));
it('uses every tint across many ids', () => expect(new Set(ids100.map((id) => artTint(id, T))).size).toBe(4));
it('returns a tint for an empty id', () => expect(T).toContain(artTint('', T)));
// exportImage.test.ts, added
it('draws shadows and tints with no stylesheet', () => {
  expect(svg).toContain('<filter id="salon-piece-shadow"');
  expect(svg).toMatch(/data-kind="item"[^>]*filter="url\(#salon-piece-shadow\)"/);
  expect(svg).not.toContain('class=');
});
```

- [ ] **Step 2: Run** `pnpm test artTint exportImage`. Expected: FAIL.

- [ ] **Step 3: Implement.** `filter={`url(#${PIECE_SHADOW_ID})`}` on each item's `<g>` in `ItemGroup` and on the item groups in `MovingLayer`. `FrameView`'s opening uses `artTint(item.id, theme.artTints)` in place of `theme.openingFill`. Every tint keeps `itemLabelFill` (#3d4148) at 4.5:1 or better; assert it in `artTint.test.ts` with a contrast helper.

- [ ] **Step 4: Run** `pnpm test`. Expected: PASS.

- [ ] **Step 5: Shapes.** Run: `pnpm --filter @salon/web exec playwright test items objects shelves tv files groups`. Expected: PASS. Add to `e2e/items.spec.ts` one check that a round mirror's group carries the filter attribute.

- [ ] **Step 6: Drag performance.** From `apps/web`: on the commit before this task run `pnpm exec playwright test -c playwright.perf.config.ts snap-drag` three times and note the median frame time it prints; repeat on this task's commit. Expected: within 15%. If it is worse, remove the filter from `MovingLayer` only (pieces lose their shadow while held), re-run, and record both numbers in the commit message.

- [ ] **Step 7: Commit.** `git commit -m "feat: pieces cast a shadow, and frame openings carry a tint"`

### Task 7: Full check, screenshots, and the comparison

**Files:**
- Modify: `docs/screenshots/*.png` (regenerated), `README.md` only if a screenshot it links was renamed

- [ ] **Step 1: Full check.** Run: `pnpm lint && pnpm typecheck && pnpm test:coverage && pnpm e2e`. Expected: PASS.

- [ ] **Step 2: Refresh the pictures.** Run: `SALON_SCREENSHOTS=1 pnpm e2e`. Expected: every file in `docs/screenshots` rewritten.

- [ ] **Step 3: Compare with the reference.** Open `pnpm dev` at 1440 × 900 with the example room and nine frames arranged, one selected. Check against the G artboard: palette and typeface; top bar order; panel titles; library tiles; Layers thumbnails; floor under the wall; shadows; selection in `#2447d6`. Report each difference found; fix those that are token or class values, list the rest.

- [ ] **Step 4: Drift check.** `grep -rnE "#[0-9a-fA-F]{6}" apps/web/src --include="*.tsx" | grep -v "src/debug/"` shows only data (the frame and mat colour catalogues), no styling. `grep -rl "bg-primary/10" apps/web/src` shows only `ui/` and `components/ui/`.

- [ ] **Step 5: Commit.** `git commit -m "docs: screenshots for the visual refresh"`
