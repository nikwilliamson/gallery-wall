# Look-led Fill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fill the wall reads the owner's inventory tags from the generated JSON, uses the owner's 18 colour families, and opens with nine looks that preselect its answers, rank frames by signature, and drive two new engine shapes (a capped single row, a focal frame).

**Architecture:** `items/frameInventory.json` is turned back into the existing `CatalogFrame` rows by one adapter, so `buildCatalog` and everything downstream keep their shape. `FinishFamily` becomes the owner's `ColorFamily` (from `items/types.ts`), with an entry holding a list of families. A pure preset table (`doc/lookPresets.ts`) maps a look to Fill answers and engine extras; `matchFill` ranks product lines by look tier; the engine gains three optional `FillOptions`.

**Tech Stack:** TypeScript, React, Vite, Vitest (+ fast-check), Playwright. pnpm workspace: `packages/layout`, `apps/web`; inventory tooling in `items/` (run with `node`, type stripping).

**Spec:** `docs/superpowers/specs/2026-12-03-look-led-fill-design.md`

**Where it runs (owner's call):** in the current checkout, no worktree or branch. The tree holds other uncommitted work: the stair-walls plan (`packages/geometry/*`, `packages/layout/src/index.ts`, `packages/layout/src/types.ts`, `packages/layout/src/tilt.ts`), `apps/web/src/doc/catalog.test.ts`, and the iOS app's CSV. **Skip every commit**; never revert, stash or reformat others' edits. If a task must touch one of those files, make the smallest additive edit and say so in the report.

**Execution:** one subagent per task:

| Task | Model | Effort |
| --- | --- | --- |
| 1 JSON as the catalogue source | sonnet | high |
| 2 Owner colour families | opus | medium |
| 3 Look presets and answers | sonnet | high |
| 4 Engine options | opus | high |
| 5 Look-aware matching | opus | high |
| 6 Fill setup Style section | sonnet | medium |
| 7 Full run and review | sonnet | medium |

Keep tests few and high-value: the cases named in each task, not one per detail.

## Global Constraints

- Tag values come only from `items/types.ts` (`COLOR_FAMILIES`, `LOOKS`, `ColorFamily`, `Look`). The app imports them; it never redeclares them.
- The JSON is generated: `node items/convert.ts items/frameInventory.csv > items/frameInventory.json`. Never hand-edit it. The CSV stays the owner's source.
- Catalogue entry ids (`catalogId`: retailer name, product, finish, size label, lower-cased) must not change for any row, so saved walls' `productRef`s still resolve.
- The catalogue stays lazy-loaded (`loadCatalog`), out of the main bundle.
- No wall document schema change.
- With no look picked, a fill's request and product matching are as today, apart from the colour-family change.
- Engine lengths are sixteenths (`Sx`); money whole cents.
- Fill prefs move to key `salon:fill:v3:<wallId>`; v2 and v1 are read across, then forgotten with the wall.
- Per the owner's standing preference: run only the test files a step names; run the full suites once, in Task 7.

## Review Focus

1. **A saved wall whose frame's product has left the inventory** (its `productRef.id` isn't in the catalogue): the wall loads, the frame keeps its finish, and Fill still knows its colour family from the finish words. Pinned in Task 2.
2. **Saved v2 Fill answers with colours that map to nothing** (`other`) or to two families (`natural-wood`): they read across without asking again, `other` dropped, nothing duplicated. Pinned in Task 2.
3. **A look whose colours offer nothing under a tight budget** (Boho at $50 total): Fill setup says so and offers the top-up; the fill fails with the existing over-budget message, never a crash or a black wall. Pinned in Tasks 3 and 5.
4. **Japandi on a narrow alcove** (space narrower than two frames): the capped row still places at least one frame or fails with the existing "nothing fits" message. Pinned in Task 4.
5. **Changing Layout away from the look's own and back** (Mid-Century → grid → organic): the focal extra turns off and back on; "edited" shows while any answer differs from the preset. Pinned in Task 3.

---

### Task 1: The JSON as the catalogue source

**Files:**
- Modify: `items/convert.ts`, `items/types.ts`, then regenerate `items/frameInventory.json`
- Create: `apps/web/src/doc/inventory.ts`, `apps/web/src/doc/inventory.test.ts`
- Modify: `apps/web/src/doc/catalogData.ts`, `apps/web/src/doc/frameCatalog.ts` (add fields, remove CSV parsing), `apps/web/src/frames/FramesPage.tsx`
- Modify (re-pin): `apps/web/src/doc/catalog.test.ts`, `apps/web/src/doc/frameCatalog.test.ts`, and any test that imports the CSV (`grep -rln "frameInventory.csv" apps packages`)
- Modify if needed: `apps/web/tsconfig.json` (so `apps/web/src` can import `items/types.ts` and the JSON)

**Interfaces:**
- Produces: `Variant.line: number` (the CSV line, header = 1) and `Variant.matText?: string` (the CSV's "Art size with included mat(s)" as written) in `items/types.ts`.
- Produces: `CatalogFrame` gains `readonly colorFamilies: readonly ColorFamily[]; readonly signature: readonly Look[]; readonly worksWith: readonly Look[];` (variant value, else product value, else `[]`).
- Produces: `inventoryRows(inventory: FrameInventory): CatalogFrame[]` in `doc/inventory.ts`, in CSV line order.

- [ ] **Step 1: Carry the line and mat text in the JSON.** In `convert.ts`'s `toVariant`, add `line` (row index + 2) and `matText` (omit when blank). Neither is hoisted. Regenerate the JSON and check `counts.variants` is 684.

- [ ] **Step 2: Write the failing equivalence test** in `doc/inventory.test.ts`. It is the safety net for the switch; it reads the CSV with the existing `parseFrameCatalog` while that still exists:

```ts
test('the JSON gives the same catalogue as the CSV', () => {
  const fromCsv = buildCatalog(parseFrameCatalog(csv));
  const fromJson = buildCatalog(inventoryRows(inventory));
  expect(fromJson.entries.map((e) => e.id)).toEqual(fromCsv.entries.map((e) => e.id));
  for (const e of fromCsv.entries) {
    const j = fromJson.byId.get(e.id)!;
    expect(j.item).toEqual(e.item);
    expect([j.priceCents, j.regPriceCents, j.sizeClass, j.artSizes]).toEqual([e.priceCents, e.regPriceCents, e.sizeClass, e.artSizes]);
  }
  expect(fromJson.undrawn.length).toBe(fromCsv.undrawn.length);
  expect(fromJson.products.map((p) => p.key)).toEqual(fromCsv.products.map((p) => p.key));
});
test('tags come through', () => {
  const rows = inventoryRows(inventory);
  expect(rows).toHaveLength(684);
  expect(rows.every((r) => r.colorFamilies.length > 0 && r.worksWith.length > 0)).toBe(true);
  expect(rows.filter((r) => r.signature.length > 0)).toHaveLength(216);
});
```

- [ ] **Step 3: Run it to see it fail:** `pnpm vitest run apps/web/src/doc/inventory.test.ts`. Expected: FAIL, `inventoryRows` not defined.

- [ ] **Step 4: Implement `inventoryRows`.** One `CatalogFrame` per variant, field by field from the JSON: `retailer` is `inventory.retailers[product.retailer].name`; `finish` is the variant's (else product's) `finish`, or `finishOptions.join(', ')`, or `''`; `sizeLabel` from `size.label ?? ''`; `art` from `art` (a `diameter` art reads as `{ w: d, h: d }`, as the CSV parser treated `3 round`; check against the test); `frame` from `frame.width/height`, `depth`; `price` from `price.current`, `regPrice` from `price.regular ?? null`; `notes` from the issue notes joined with `'; '`; `matText` and `line` from step 1. If the test shows a field the JSON can't reproduce, carry the CSV text for it in `convert.ts` as step 1 did. Don't approximate.

- [ ] **Step 5: Run the test to see it pass.** Same command. Expected: PASS. Display finishes may now be title-cased (`natural` → `Natural`; `convert.ts` does this). Ids are unaffected because `catalogId` lower-cases.

- [ ] **Step 6: Switch the sources.** `catalogData.ts` builds `CATALOG` from `inventoryRows(inventory)` (JSON import). `FramesPage.tsx` uses the same rows. Remove `parseCsv`, `parseFrameCatalog` and the column tables from `frameCatalog.ts` (keep `parseInches`, `parseSizePair`, `parsePrice` if anything else uses them). Turn the equivalence test into a plain check against the JSON: delete the CSV half.

- [ ] **Step 7: Re-pin the catalogue tests** that counted CSV rows or named CSV lines. Use the same rows by product and size, not by line number, so the next inventory update moves fewer tests. Run: `pnpm vitest run apps/web/src/doc/catalog.test.ts apps/web/src/doc/frameCatalog.test.ts apps/web/src/doc/inventory.test.ts` plus each file the grep found. Expected: PASS. `catalog.test.ts` has the owner's uncommitted edits: keep them, only re-pin.

- [ ] **Step 8: Typecheck:** `pnpm --filter @salon/web typecheck`. Expected: no errors.

---

### Task 2: The owner's colour families

**Files:**
- Modify: `apps/web/src/doc/catalog.ts` (families), `fillMenu.ts`, `fillMatch.ts`, `toFillRequest.ts`, `fillMessages.ts`, `product.ts`, `productPicker.ts`, `store/fillPrefs.ts`, `app/FillSetupDialog.tsx` (colour picker only), `panels/library/CatalogFilters.tsx`, `ProductBrowser.tsx`, `ProductList.tsx`
- Create: `apps/web/src/doc/colorFamilies.ts`, `apps/web/src/doc/colorFamilies.test.ts`
- Test: `apps/web/src/store/fillPrefs.test.ts` (existing or new), plus the existing tests of the files above

**Interfaces:**
- Consumes: `CatalogFrame.colorFamilies` (Task 1).
- Produces, in `doc/colorFamilies.ts`:
  - `COLOR_FAMILY_SWATCH: Readonly<Record<ColorFamily, string>>`, a hex per family.
  - `guessFamily(text: string): ColorFamily | null`, from finish or product words. It replaces the keyword table, used only when no tag exists: a `productRef` no longer in the catalogue, or a generic frame's colour.
  - `LEGACY_FAMILIES: Readonly<Record<string, readonly ColorFamily[]>>`, the spec's map for old saved answers: `black` → `Black`; `white` → `White`; `natural-wood` → `Light Wood`, `Medium Wood`; `dark-wood` → `Dark Wood`; `brass-gold` → `Gold`, `Bronze`; `silver-chrome` → `Silver`; `colour` → `Red`, `Green`, `Blue`; `other` → nothing.
- Produces: `CatalogEntry.families: readonly ColorFamily[]` replaces `family`. Same for `CatalogFinish.families` and `CatalogProduct.families` (first finish's). `CatalogFilter.families: readonly ColorFamily[]` matches an entry when the two lists overlap. `FillAnswers.families: readonly ColorFamily[]`.
- Produces: `frameFamily(item: FrameItem, catalog: Catalog | null): ColorFamily | null` in `product.ts`. With a `productRef`, it uses the catalogue entry's first family, else `guessFamily` of the snapshot finish and product. Without one, it guesses from the frame colour.
- Produces: `chooseFillFamily(...)` and `fillFamilies(...)` keep their signatures, with `ColorFamily` in place of `FinishFamily`.

- [ ] **Step 1: Write the failing tests.**
  - In `colorFamilies.test.ts`: `guessFamily('Antique Brass')` → `'Gold'`, `guessFamily('walnut')` → `'Dark Wood'`, `guessFamily('rattan')` → `'Natural Fiber'`, `guessFamily('')` → `null`.
  - A catalogue check: the entry split from a three-finish row takes the family at its position. Pick a real `finishOptions` variant from the JSON with three families. The Target floral row (3 finishes, 2 families) takes both on each entry.
  - In the fill prefs test: stored v2 answers `{ families: ['natural-wood', 'other', 'black'] }` read as `['Light Wood', 'Medium Wood', 'Black']`. A wall with only a v2 key reads it, and `forgetFillPrefs` removes v1, v2 and v3.
  - In the `product.ts` test: a frame whose `productRef.id` isn't in the catalogue, with finish `Matte Black`, gives `frameFamily` → `'Black'`.

- [ ] **Step 2: Run them to see them fail:** `pnpm vitest run apps/web/src/doc/colorFamilies.test.ts apps/web/src/doc/catalog.test.ts apps/web/src/store/fillPrefs.test.ts apps/web/src/doc/product.test.ts`.

- [ ] **Step 3: Replace `FinishFamily` with `ColorFamily` across the files listed.** In `buildCatalog`'s `make`, an entry split from a several-finish row takes `row.colorFamilies[f]` when the row's finish count equals its family count; otherwise it takes all of them. The colour picker and the Library filter list families in descending order of entry count in the current filter, hide any with none, and use `COLOR_FAMILY_SWATCH`. `MAIN_COLOUR_SHARE` and the matching rules are unchanged, apart from matching on overlap. `chooseFillFamily`'s `LAST_RESORT` becomes `Clear`, `Multicolor`, `Stone`.

- [ ] **Step 4: Run the step 2 tests plus the existing tests of every file touched** (`fillMenu`, `fillMatch`, `toFillRequest`, `fillMessages`, `productPicker`, `product`, `catalog`, the Library panels). Expected: PASS once they are re-pinned to the new family names.

- [ ] **Step 5: Typecheck:** `pnpm --filter @salon/web typecheck`.

---

### Task 3: Look presets and the answers

**Files:**
- Create: `apps/web/src/doc/lookPresets.ts`, `apps/web/src/doc/lookPresets.test.ts`
- Modify: `apps/web/src/doc/toFillRequest.ts` (`FillAnswers.styleId`, extras into `options`), `apps/web/src/store/fillPrefs.ts` (store `styleId`), `apps/web/src/onboarding/looks.ts` (export `LookId` type)

**Interfaces:**
- Consumes: `LOOKS` / `Look` (`items/types.ts`), `LOOKS as ONBOARDING_LOOKS` from `onboarding/looks.ts` (ids, names, signature line), and `buildFillMenu` and `FILL_FAMILY_MIN_SIZES` (`fillMenu.ts`).
- Produces, in `doc/lookPresets.ts`:
  - `interface LookPreset { id: string; tag: Look; layout: FillLook; density: FillDensity; families: readonly ColorFamily[]; contents: FillContents; sizePreference: SizePreference; extras: { maxRows?: number; rowSpan?: number; focal?: boolean } }`
  - `LOOK_PRESETS: readonly LookPreset[]`: the nine looks, in `looks.json` order, with the values from the spec's table. Japandi is `extras: { maxRows: 1, rowSpan: 0.5 }`; Mid-Century Modern and Organic Modern are `extras: { focal: true }`. `traditional-grandmillennial` has `tag: 'Traditional'`.
  - `presetAnswers(answers: FillAnswers, id: string): FillAnswers`: the answers with the preset's fields set, plus `styleId: id`. Every other field is kept.
  - `isEdited(answers: FillAnswers): boolean`: true when `styleId` is set and any preset field differs.
  - `engineExtras(answers: FillAnswers): LookPreset['extras']`: the preset's extras only while `answers.look === preset.layout`; otherwise `{}`. With no `styleId` it is `{}`.
  - `topUpFamilies(preset: LookPreset, entries: readonly CatalogEntry[], budgetSet: boolean): { families: readonly ColorFamily[]; added: readonly ColorFamily[] }`. Any preset colour with fewer than `FILL_FAMILY_MIN_SIZES` menu sizes gets its neighbour appended, from `NEIGHBOUR: Natural Fiber → Light Wood; Light Wood → Medium Wood; Cream → White; Dark Wood → Medium Wood; Bronze → Gold; Gold → Bronze; Silver → Gray; else → Black`. A neighbour already in the list isn't added again.
- Produces: `FillAnswers.styleId: string | null` (default `null`). `toFillRequest` spreads `engineExtras(answers)` into `options`.

- [ ] **Step 1: Write the failing tests** (`lookPresets.test.ts`, one `describe`):
  - Every `LOOK_PRESETS` id is in `onboarding/looks.json`, and every `tag` is in `LOOKS`.
  - `presetAnswers(DEFAULT_FILL_ANSWERS, 'japandi')` has `look: 'mixed'`, `density: 'airy'`, `families: ['Light Wood']`, `styleId: 'japandi'`, and `budgetCents` unchanged.
  - Review Focus 5: from `presetAnswers(d, 'mid-century-modern')`:
    - `engineExtras` is `{ focal: true }`;
    - with `look: 'grid'` it is `{}` and `isEdited` is true;
    - back to `look: 'organic'` it is `{ focal: true }` again and `isEdited` is false.
  - `topUpFamilies` for Boho on a catalogue cut down to one Natural Fiber size gives `added: ['Light Wood']`. For Minimal on the full catalogue it gives `added: []`.
  - Review Focus 3: Boho with a $50 budget gives a well-formed request (`checkFillRequest` passes) whose menu holds only priced sizes.
  - `toFillRequest` with no style gives the same `options` as before: compare to an existing request snapshot or fixture.

- [ ] **Step 2: Run them to see them fail:** `pnpm vitest run apps/web/src/doc/lookPresets.test.ts apps/web/src/doc/toFillRequest.test.ts`.

- [ ] **Step 3: Implement** `lookPresets.ts`, then add `styleId` to `FillAnswers`, `DEFAULT_FILL_ANSWERS`, `toFillRequest` and `fillPrefs`. In the prefs, a stored `styleId` that isn't a preset id reads as `null`.

- [ ] **Step 4: Run the step 2 tests plus `apps/web/src/store/fillPrefs.test.ts`.** Expected: PASS.

---

### Task 4: Engine options: capped row and focal frame

**Files:**
- Modify: `packages/layout/src/fill/types.ts` (`FillOptions`), `fill/validate.ts`, `fill/loose.ts`, `fill/tuning.ts`
- Test: `packages/layout/test/fill.look.test.ts` (new)

**Interfaces:**
- Produces: `FillOptions.maxRows?: number` (whole, ≥ 1), `FillOptions.rowSpan?: number` (0 < x ≤ 1, used only with `maxRows: 1`), `FillOptions.focal?: boolean`. `checkFillRequest` rejects out-of-range values with its existing error style.
- Produces: `FOCAL_REACH: Sx` in `tuning.ts`, how far a focal frame's centre may sit from the space's centre (horizontal) and `anchorY` (vertical). Start at 64 (4").
- With all three absent, `fill` returns byte-identical results: the existing fill tests and harness snapshots pin this.

- [ ] **Step 1: Write the failing tests** in `fill.look.test.ts`. Use the existing helpers in `test/fill.helpers.ts` and `test/fillMenu.ts` for a realistic menu. Use a 144" × 96" space with the centerline at 57".
  - `maxRows: 1, look: 'mixed'`: every addition's vertical extent contains `anchorY`, and no two additions overlap horizontally.
  - Adding `rowSpan: 0.5`: the additions' combined width is at most 72", and their centre is within 1" of the space's centre.
  - Review Focus 4: `maxRows: 1, rowSpan: 0.5` in a 20"-wide space either places at least one addition or returns the existing "nothing fits" failure. It doesn't throw.
  - `focal: true, look: 'organic'`, across 20 seeds:
    - the largest addition's centre is within `FOCAL_REACH` of the space's centre and of `anchorY`;
    - when the menu holds a large-band size, that addition is large-band.
  - Must-use frames still all get placements when any of the options is set. Reuse one existing owned-frames fixture.
  - `checkFillRequest` rejects `maxRows: 0` and `rowSpan: 1.5`.

- [ ] **Step 2: Run them to see them fail:** `pnpm vitest run packages/layout/test/fill.look.test.ts`.

- [ ] **Step 3: Implement in `loose.ts`.**
  - `maxRows: 1` with `mixed`: tile each panel as one row band of height chosen as today. With `rowSpan`, clip the space to a centred band `rowSpan × width` wide before setup. This keeps the closing logic untouched.
  - `focal` with `organic`: hang a single largest-fitting menu size as the first piece on the centerline at the space's centre, then cut the panels around it. Use the same path `hangOwned` uses for owned frames: treat the focal piece as one more fixed cell. If no large size fits, the largest that does.
  - `mosaicLayouts` ignores all three. The app never sends them with `grid`.

- [ ] **Step 4: Run the new tests plus `packages/layout/test/fill.validate.test.ts`, `fill.property.test.ts` and `fill.harness.test.ts`.** Expected: PASS, harness unchanged.

---

### Task 5: Look-aware product matching

**Files:**
- Modify: `apps/web/src/doc/fillMatch.ts` (`matchFill`, `matchProducts`), `apps/web/src/store/fillSession.ts` (pass the look)
- Test: `apps/web/src/doc/fillMatch.test.ts`

**Interfaces:**
- Consumes: `CatalogFrame.signature` and `worksWith` (Task 1), `LookPreset.tag` (Task 3).
- Produces: `matchFill(additions, entries, families, photoShare, seed, budgetCents, look: Look | null = null)`. `matchProducts` gains the same trailing `look` parameter.
- `tier(entry, look)`: 0 when `row.signature` includes the look, 1 when `row.worksWith` does, 2 otherwise. With `look: null` every entry is tier 0, which gives today's behaviour.

- [ ] **Step 1: Write the failing tests** in `fillMatch.test.ts`, on small inline catalogues:
  - Three lines in one colour offering the same two sizes, one per tier. With `look: 'Boho'`, every addition comes from the signature line.
  - The signature line offers 8x10 only, and a works-with line offers 8x10 and 11x14. The set is matched to the works-with line for both sizes. This is the spec's "one line per set beats scattered signature frames": the line covering the whole set wins over a line from a better tier covering part of it.
  - A tier-2 line covers 8x10 and 11x14. Two works-with lines cover one size each. Both additions come from the works-with lines.
  - A size only a tier-2 line offers is matched from it. The matcher doesn't fail with `missing`.
  - `look: null` gives the same result as calling without the argument. Use an existing fixture.
  - Review Focus 3: Boho, budget $50, additions totalling more: `{ overBudget }`, as today.

- [ ] **Step 2: Run them to see them fail:** `pnpm vitest run apps/web/src/doc/fillMatch.test.ts`.

- [ ] **Step 3: Implement.**
  - First, for each size, drop tier-2 entries whenever a tier-0 or tier-1 entry offers that size and colour. This is the spec's "frames that do not work with the look are used only when no frame that does fits".
  - Then, where `matchProducts` weighs candidate lines for a set, order them by:
  1. sizes of the set the line covers (descending);
  2. then the line's best tier (ascending);
  3. then the existing price and seed rules.

  A size the chosen line lacks is matched among the remaining entries by tier, then the existing rules. `fillSession.ts` passes the tag of `LOOK_PRESETS` for `answers.styleId`, or `null`.

- [ ] **Step 4: Run `fillMatch.test.ts`, `fillMix.test.ts` and `apps/web/src/store/fillSession.test.ts` (if present).** Expected: PASS.

---

### Task 6: Fill setup's Style section

**Files:**
- Modify: `apps/web/src/app/FillSetupDialog.tsx`, `apps/web/src/app/fillIllustrations.tsx` (if the cards need art)
- Test: `apps/web/e2e/fill.spec.ts` (one new test)

**Interfaces:**
- Consumes: `LOOK_PRESETS`, `presetAnswers`, `isEdited`, `topUpFamilies` (Task 3); `ONBOARDING_LOOKS` for names and signature lines.

- [ ] **Step 1: Write the failing e2e test** in `fill.spec.ts`:
  1. Open Fill setup and pick **Japandi**.
  2. Layout shows Mixed, Density shows Airy, and the colour picker has Light Wood first.
  3. Change Density to Balanced. The Style heading reads "Japandi, edited".
  4. Pick Japandi again. Density is back to Airy, and "edited" is gone.
  5. Fill. The wall gains frames, and the shopping list's items are all Light Wood or a topped-up neighbour.

- [ ] **Step 2: Run it to see it fail:** `pnpm --filter @salon/web e2e fill.spec.ts -g "Japandi"`.

- [ ] **Step 3: Build the Style section.**
  - It goes first in the dialog. A 3×3 `ChoiceCards` grid shows the name, plus the `signature` line as `about`. A "No style" choice is selected when `styleId` is null; its form is the builder's call.
  - Picking a card calls `presetAnswers`, then applies `topUpFamilies`.
  - When `added` isn't empty, show one line under the colour picker in the dialog's voice: "Not many <family> frames, so some will be <neighbour>."
  - The existing Look choice is renamed **Layout**. Every other control is unchanged and stays editable.

- [ ] **Step 4: Run the e2e test, plus `pnpm vitest run apps/web/src/app` for any dialog unit tests.** Expected: PASS.

---

### Task 7: Full run and review

- [ ] **Step 1:** `pnpm typecheck && pnpm lint`. Expected: clean.
- [ ] **Step 2:** `pnpm test`. Expected: all pass. A failure in stair-walls files is the other plan's: report it, don't fix it.
- [ ] **Step 3:** `pnpm e2e`. Expected: all pass.
- [ ] **Step 4:** Open the app (`pnpm dev`). Fill one 12' × 8' wall with each of the nine looks. Screenshot each. Check that Japandi, Minimal and Mid-Century visibly differ in more than colour (the spec's first anti-goal). Send the owner the nine screenshots with a one-line note per look on anything to tune in `lookPresets.ts` or `tuning.ts`.
