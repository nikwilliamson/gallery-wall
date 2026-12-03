# Salon visual refresh (direction G)

**Reference:** artboard "G Refresh" on the design canvas, https://claude.ai/artifact/KJud1CFJ9Aeih8TUBAKkhv#artboard-Refresh

## What this is

A visual refresh of the planner. No new features, no changed behaviour, no changed wall documents. Every existing control keeps its accessible name, its `data-testid` and its place in the three-column layout.

## What changes

1. **Identity.** One typeface (Instrument Sans, self-hosted), a warm neutral palette, ink-coloured primary buttons, blue kept for selection and focus only.
2. **Hierarchy.** Panel titles are larger and darker than their contents. The top bar is taller, with a real wordmark and one primary action ("Arrange automatically").
3. **The wall as a room.** The canvas surround is a pale ceiling tone, a wood floor runs under the wall across the whole pane, the wall is fitted larger, and its outline is lighter.
4. **Pieces with depth.** Every gallery piece casts a soft shadow. A frame's opening gets one of four pale tints, fixed per piece, so a cluster does not read as a row of identical grey boxes.
5. **Pictures in the lists.** Library frame and canvas sizes are tiles with a to-scale thumbnail. Each Layers row starts with a thumbnail of its piece.
6. **No drift.** Colours live in tokens only. Repeated looks (segmented controls, selected rows, headings, floating canvas chips, warning boxes, thumbnails) each live in one shared component or constant, and a lint rule rejects raw colours in component class names.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--background` | `#fbfaf8` | panels, top bar |
| `--foreground` | `#1f1e1c` | text, primary button fill |
| `--popover`, `--card` | `#ffffff` | menus, dialogs, floating chips |
| `--muted`, `--secondary`, `--accent` | `#eceae5` | hover, quiet fills |
| `--muted-foreground` | `#66635c` | secondary text |
| `--border` | `#dedcd6` | dividers |
| `--input` | `#cfccc4` | field and outline-button borders |
| `--primary`, `--ring` | `#2447d6` | selection, focus, pressed toggles |
| `--primary-foreground` | `#ffffff` | |
| `--destructive` | `#a3261c` | |
| `--canvas` (new) | `#f8f6f1` | canvas surround |
| `--warning` / `--warning-border` / `--warning-foreground` (new) | `#fffbeb` / `#fcd34d` / `#451a03` | notices (same values as today's amber classes) |
| `--overlap` / `--too-close` (new) | `#dc2626` / `#b45309` | collision dots (same as the canvas marks) |

Canvas theme (`canvas/theme.ts`): `wallStroke #b9b4a8`, `wallStrokeWidth 2`, `selectionStroke`, `ghostStroke`, `ghostFill`, `readoutFill #2447d6`, `sizeTagText #1c3ab0`, floor `#b9956a` with seams `#8a6b45` at 35% every 24", shadow black at 30%, offset 3/8" down, blur 5/16". Art tints: `#d5dde6`, `#e6dcc8`, `#d7dfd0`, `#e8d6cf`.

## Constraints

- Canvas SVG stays presentation-attribute only (A-29); the PNG export keeps its system font stack and gains the shadows and tints, but not the floor.
- CSP is unchanged: fonts are served from the app's own origin.
- Text contrast stays at 4.5:1; the axe suite must stay clean.
- Dragging stays smooth: the existing perf specs must not regress by more than 15%.

## Not in this refresh

Layout thumbnails for auto-arrange, small-screen layout, dark mode, larger controls in the inspector, the shopping-list dialog, spelling consistency, and the colour pickers. They are in the audit and can follow separately.
