# S3: Snapping performance

Question (PLAN.md section 4): does a drag hold 60 fps with every guide type on? Targets: snap math under 0.2 ms, frame under 8 ms on a laptop.

## Result

**The math target is met by two orders of magnitude. The frame target is met on the mean and only just on p95.** As predicted, the frame is rendering, not math. Measured in headless Chromium only (Playwright 1.65, Apple M3 Max, load average about 3 from other work on the machine). Safari and a phone were not measured.

| | Measured | Target |
| --- | --- | --- |
| `snapMove`, 200 neighbors + 20 fixtures, 10,000 calls | mean 1.5 µs | < 200 µs |
| `buildSnapIndex`, same wall | median 0.28 ms, worst 0.71 ms | < 5 ms |
| Drag frame, 200 pieces, snapping on (3 runs × 357 moves) | mean 4.7–4.8 ms, p95 7.4–7.7 ms, max 8.9–9.5 ms | < 8 ms |
| Same, Cmd/Ctrl held (snapping off, 2 runs) | mean 5.1–5.2 ms, p95 7.2–7.5 ms | |

"Frame" is all main-thread work from one pointer move to the next (script, style, layout, paint, commit), one move per animation frame, from a Chrome trace. Run-to-run noise is larger than any difference here: the same build measured a 2.0 ms mean and a 4.9 ms mean in consecutive runs, and snapping off is not faster than snapping on.

Where a frame goes (trace events and a sampling CPU profile of an unminified build): all JavaScript, React included, is about 0.3 ms per move. The rest is Chrome: paint 1.0–1.5 ms, layerize 0.3 ms, style and layout 0.3 ms, and pointer-event dispatch (hit testing, the forced layout behind `getBoundingClientRect`).

## What changed

| Stage | Frame mean | Frame p95 | Handler mean |
| --- | --- | --- | --- |
| M1.4, before snapping (1 run, 119 moves) | 2.5 ms | 6.8 ms | 0.72 ms |
| Snapping wired, no fixes (3 runs) | 2.0–4.9 ms | 3.0–9.0 ms | 0.64–1.51 ms |
| After the fixes (3 runs) | 4.7–4.8 ms | 7.4–7.7 ms | 1.06–1.12 ms |

The trace numbers cannot separate these stages: the noise swamps them. The fixes were chosen from the profile and a micro-benchmark, which can:

1. **Collision preview was O(n²) on every pointer move.** `previewCollisions` re-checked all 200 pieces against each other: 0.54 ms per move, 400 times the snap math. `collisionPreviewer` (`apps/web/src/interaction/preview.ts`) now works out the static pieces' collisions once per drag and each frame only adds the moving pieces: 0.011 ms per move. A unit test checks it against the full computation on every frame of plain, copy and fixture drags.
2. **The library ghost re-rendered the whole wall each move**, because `Canvas` read it from the transient store and passed it down. It is now drawn by its own subscriber in the gesture overlay.
3. **Guides and readouts have their own small subscriber** (`SnapOverlay`), and the store replaces the guide list and the readouts only when they differ, so the wall and the moving pieces are not re-rendered per frame.
4. **Wall, trim, centerline and fixture layers are memoized**, and `WallSvg` keeps the layer split between renders, so a change of collision colours reconciles the items layer only.

Not needed: throttling the collision recompute to animation frames (it is now cheaper than the snap index lookup).

## Re-measured, 2026-12-02

After readouts were changed to measure to the nearest thing of any kind and wall features were given snapping of their own (`docs/PLAN.md`, scope changes of 2026-12-02 (4)), the same script, once, same machine: frame mean 2.81 ms, p95 5.72 ms, max 8.76 ms; handler mean 0.78 ms; rendering mean 1.32 ms (357 moves, snapping on). Inside the noise described above, and not worse than the figures in the table. The per-frame work added is one lookup per readout to say what kind of thing it measures to.

## If more headroom is wanted

Paint is the remaining cost and it scales with the number of pieces, because an SVG repaints as one surface when the moving group's transform changes. The lever is to split the canvas into two stacked `<svg>` elements, static wall underneath and moving layer plus guides on top, so the static one is a cached texture during a drag. That is a canvas restructure and belongs in its own change. Re-measure in Safari and on a phone before deciding.

## Reproduce

- Math: `pnpm vitest run --project geometry test/snap.bench.test.ts --reporter=verbose` (the test asserts mean < 0.5 ms and build < 5 ms, and prints the numbers).
- Frame: from `apps/web`, `pnpm exec playwright test -c playwright.perf.config.ts`. `S3_SNAP=off` holds the modifier, `S3_CLEAR=1` drags clear of the grid, `S3_DEBUG=1` prints time by trace event, `S3_PROFILE=1` prints a CPU profile. The script is `apps/web/e2e/perf/snap-drag.perf.ts`; `pnpm e2e` does not run it.
