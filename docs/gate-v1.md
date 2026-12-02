# v1 gate

v1 is done when both parts below pass on the **deployed** build (`docs/PLAN.md`, M1.15 and section 7):

1. the automated journey, and
2. one real wall planned by hand, 10 pieces in under 10 minutes.

## 1. The automated journey

`apps/web/e2e/gate.v1.spec.ts` is one long Playwright test that plans a wall the way a person would, through the UI alone: every step is a click or a key, and every check reads the page, a downloaded file, or the drawing's own attributes.

| Step | What it does | What it asserts |
| --- | --- | --- |
| 1. Set up the room | Opens the planner with no saved walls: onboarding, on the example room. Picks "Start from a blank wall", then in that one panel: 12' × 8', a 5" baseboard, then a door (left edge 8"), a single switch (52", 46" up) and a supply vent (110", 84" up). "Next: choose your frames", then "Skip" (the frames come from the library in step 2). | The example room is what opened (280" × 99"); the blank wall has no features or pieces. The wall then reads 144" × 96"; the panel lists the three features; onboarding closes and planning opens. |
| 2. Twelve frames | Clicks twelve standard sizes in the library: one 16 × 20, three 11 × 14, four 8 × 10, four 5 × 7. | Twelve pieces of those sizes are on the wall. They land on top of each other, so there are collision marks to begin with. |
| 3. Salon | Top bar → Arrange automatically, then Salon. | "Arranged 12 pieces." The same twelve frames, moved. **No red or amber mark** on the wall, on any piece, or in Layers. Measured from each drawn rectangle: every piece is inside the wall and above the baseboard, at least 3" from the door's casing, the switch and the vent, and at least 2" from every other piece. |
| 4. Undo | One Undo, then Redo. | Undo puts all twelve back exactly where they were before the run; Redo returns the arrangement. |
| 5. Reload | Waits for "Saved", reloads the page. | The same twelve pieces at the same rectangles, the three wall features, the wall size and baseboard, and still no collision. Neither onboarding nor Edit wall reopens. |
| 6. Export and re-import | File → Export JSON, then File → Import JSON with the downloaded file, then File → Export JSON again from the imported wall. | The download is `Untitled wall.salon.json` with 12 items and 3 fixtures. The import opens as a new wall ("Untitled wall 2") with the pieces in the same places. The second export equals the first as parsed JSON once the id, name, `createdAt` and `updatedAt` are set aside, and its id differs from the original's. |

Throughout: no uncaught error and nothing on the console at error level. The test prints how long the journey took (`v1 gate journey: 3.2 s` locally).

### Run it

Against the local build, with the rest of the suite or by itself:

```sh
pnpm e2e
pnpm --filter @salon/web exec playwright test gate.v1
```

Against the deployed site, after a deploy:

```sh
pnpm --filter @salon/web e2e:deployed
# another URL:
SALON_URL=https://example.org/salon/ pnpm --filter @salon/web e2e:deployed
```

`e2e:deployed` uses `apps/web/playwright.deployed.config.ts`: no build and no local server, the gate and the smoke test only, one worker, against `SALON_URL` (default `https://nikwilliamson.github.io/gallery-wall/`). It is not in CI, because the deploy runs after CI: CI would be testing the previous build. It deletes the saved walls **of the browser profile Playwright starts**, never yours.

### Results

| Date | Build (commit) | Where | Result | Journey time |
| --- | --- | --- | --- | --- |
| 2026-12-02 | working tree on top of `eec529e`, not committed | local build (`pnpm e2e`) | pass | 3.2 s |
| 2026-12-02 | deployed site as of `eec529e` (before M1.15) | `e2e:deployed` | **fail, as expected**: steps 1 to 5 pass; step 6 stops at "the File menu (A-28) is in the top bar", because that build has no File menu. The smoke test passes. | — |
| 2026-12-02 | `6c20080` | deployed site (`e2e:deployed`) | pass: the gate journey and the smoke test | 3.7 s |
| 2026-12-02 | working tree on top of `d60c2c1` (Edit wall, onboarding and the example room; step 1 of the journey changed with them), not committed | local build (`pnpm e2e`, three runs) | pass | 2.7–3.4 s |

The deployed row is the one that counts. The journey's first step changed on 2026-12-02 (it now sets up the room in onboarding), and so did the smoke test's first check, so run `e2e:deployed` again after the next deploy and add its row: against a build from before that change, both stop at their first step.

## 2. The manual pass

**Plan one real wall end to end: 10 pieces in under 10 minutes.** This is the PRD's success criterion, and no test can stand in for it. Use the deployed site, a real wall, a tape measure and a timer.

Start the timer when the page opens on a new wall (File → New wall). Stop it when you would be willing to start hanging from what is on screen.

1. Measure the wall and enter its size and trim in "Set up your room" (start from a blank wall, or change the example room into yours).
2. Add every door, window, switch, outlet and vent on it, each where it really is.
3. Add your ten pieces at their real sizes: in "Choose your frames", or from the library afterwards.
4. Arrange them: by hand, with Arrange automatically, or both.
5. Check there is no red or amber mark left, or that each one left is a choice.
6. Export the JSON (and the PNG if you want the picture).

| Date | Wall | Pieces | Minutes | Problems hit |
| --- | --- | --- | --- | --- |
| 2026-12-02 | Owner's manual pass (wall not recorded) | not recorded | not recorded | None reported. Owner's words: "done, works well". |
|  |  |  |  |  |
|  |  |  |  |  |

### Things to watch for

- **Where the time goes.** Note the minute mark at the end of "Set up your room", after the last piece is added, and at the end. If setting up the room takes more than three or four minutes, that is the finding.
- **Entering real measurements.** Do feet-and-inches, fractions (`45 3/4`) and millimetres all go in the first time? Is it clear which edge a position is measured from?
- **Sizes that are not standard.** How long does a piece that is not in the library take: add the nearest size, then type its width and height?
- **Does the first Salon result look hangable?** If not, how many Shuffles until one does, and what was wrong with the others (see `docs/spikes/M1.10-salon.md`: by a strict count, fewer than 3 of the top 5 layouts were hangable on five of eight test walls).
- **Scale.** Turn on the person or the sofa. Does the arrangement look the right size for the wall, or too small?
- **Anything you reached for and did not find**, and anything that surprised you (a piece that jumped, a warning you did not understand, a control you could not find again).
- **Trust.** After a reload, is everything where you left it? Would you hang from this?

The hang guide (measurements for each nail, hang order, PDF) is v1.1 and is not part of this pass.
