/**
 * Fill the wall on the example room: the wizard, walked with the keyboard, the fill landing as
 * one undo step, and Shuffle replacing the fill on show.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCatalog } from '../src/doc/catalog';
import { inventoryRows } from '../src/doc/inventory';
import { clearSavedWalls, fileDownload, lookLayout, lookSection, openPlanner, pieceRects, type PieceRect } from './helpers';
import type { FrameInventory } from '../../../items/types';

test.beforeEach(async ({ page }) => {
  await clearSavedWalls(page);
});

const inspector = (page: Page): Locator => page.getByRole('complementary', { name: 'Inspector' });
const setup = (page: Page): Locator => page.getByTestId('fill-setup');
const summary = (page: Page): Locator => inspector(page).getByTestId('fill-summary');
const undo = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: 'Undo' });

/** The example room is 280" × 99"; by default the fill runs down to the floor, with no frame limit. */
const WALL = { w: 280, h: 99 };
const EPS = 0.01;

const overlap = (a: PieceRect, b: PieceRect): boolean => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

/** The pieces a fill added: those not on the wall before it. */
async function added(page: Page, before: readonly PieceRect[]): Promise<PieceRect[]> {
  const ids = new Set(before.map((p) => p.id));
  return (await pieceRects(page)).filter((p) => !ids.has(p.id));
}

const STEPS = ['What you have', 'What goes on the wall', 'Frames', 'Arrangement'];
const checked = (page: Page, name: string | RegExp): Locator => setup(page).getByRole('radio', { name, exact: true });

/** Tabs to the wizard's button of this name and presses it with Enter. */
async function pressWithKeyboard(page: Page, name: 'Next' | 'Fill'): Promise<void> {
  const button = setup(page).getByRole('button', { name, exact: true });
  for (let i = 0; i < 60 && !(await button.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
}

/** Opens the wizard from the inspector and walks it to "Fill" with the keyboard, on the answers it starts with. */
async function fillAtDefaults(page: Page): Promise<void> {
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  for (const [i, title] of STEPS.entries()) {
    const heading = setup(page).getByRole('heading', { name: title });
    await expect(heading).toBeVisible();
    // Each step after the first is announced: its heading takes focus.
    if (i > 0) await expect(heading).toBeFocused();
    await pressWithKeyboard(page, i < STEPS.length - 1 ? 'Next' : 'Fill');
  }
  await expect(setup(page)).toHaveCount(0);
  await expect(summary(page)).toBeVisible({ timeout: 20_000 });
}

test('Fill the wall on the example room: the wizard, frames that hang on the wall, a summary with the cost, and one undo restores the wall', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  const before = await pieceRects(page);

  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  await expect(setup(page).getByRole('heading', { name: 'Fill the wall' })).toBeVisible();
  // The answers it starts with, step by step. Nothing asks for a number of frames.
  const next = setup(page).getByRole('button', { name: 'Next', exact: true });
  await expect(setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button')).toHaveText(['1What you have', '2On the wall', '3Frames', '4Arrangement']);
  await expect(checked(page, 'Yes')).toHaveAttribute('aria-checked', 'true');
  // "No" says what it would take off: only the TV is on the wall, and it is not a frame.
  await checked(page, 'No').click();
  await expect(setup(page).getByTestId('fill-removals')).toHaveText('Nothing will be removed: every frame is locked or yours.');
  await checked(page, 'Yes').click();
  await next.click();
  await expect(checked(page, 'Even mix')).toHaveAttribute('aria-checked', 'true');
  for (const kind of ['Canvases', 'Mirrors', 'Objects']) await expect(setup(page).getByRole('radiogroup', { name: kind }).getByRole('radio', { name: 'None' })).toHaveAttribute('aria-checked', 'true');
  await next.click();
  // One colour, Salon's own choice for the wall, said in a sentence; the colour chips stay closed until asked for.
  await expect(setup(page).getByTestId('fill-colours-summary')).toHaveText(/^[A-Z][\w ]+ frames, Salon's choice for this wall\.$/);
  await expect(setup(page).getByRole('checkbox')).toHaveCount(0);
  await next.click();
  for (const name of ['Mostly larger', 'Mixed', 'Balanced', 'Floor to ceiling']) await expect(checked(page, name)).toHaveAttribute('aria-checked', 'true');
  await expect(setup(page).getByRole('radio', { name: 'Mostly smaller' })).toHaveAttribute('aria-checked', 'false');
  await expect(setup(page).getByText(/how many frames|No limit/i)).toHaveCount(0);
  await expect(setup(page).getByTestId('fill-review')).toContainText(/^Fills the whole wall with mostly larger .+ frames, half for photographs and half for artwork\./);
  // Cancel keeps nothing and returns focus to the button.
  await setup(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(inspector(page).getByTestId('fill-wall')).toBeFocused();

  await fillAtDefaults(page);
  const frames = await added(page, before);
  expect(frames.length).toBeGreaterThan(5);
  await expect(summary(page)).toContainText(new RegExp(`^Added ${frames.length} frames, (about )?\\$[\\d,]+(\\.\\d\\d)?\\.`));
  for (const f of frames) {
    expect(f.x, f.id).toBeGreaterThanOrEqual(-EPS);
    expect(f.x + f.w, f.id).toBeLessThanOrEqual(WALL.w + EPS);
    expect(f.y, f.id).toBeGreaterThanOrEqual(-EPS);
    expect(f.y + f.h, f.id).toBeLessThanOrEqual(WALL.h + EPS);
    for (const other of [...before, ...frames]) if (other.id !== f.id) expect(overlap(f, other), `${f.id} over ${other.id}`).toBe(false);
  }

  await undo(page).click();
  expect(await pieceRects(page)).toEqual(before);
  await expect(summary(page)).toHaveCount(0);

  // The answers are kept: Fill again fills without asking.
  await inspector(page).getByTestId('fill-wall').click();
  await expect(summary(page)).toBeVisible({ timeout: 20_000 });
  await expect(setup(page)).toHaveCount(0);
  expect((await added(page, before)).length).toBe(frames.length);

  // "Change answers" opens the wizard on its first step with the answers kept. Mirrors and objects are asked for
  // as an amount, and a remembered "Keep layout: No" asks again before taking frames off, with the live count.
  await inspector(page).getByRole('button', { name: 'Change answers' }).click();
  await expect(setup(page).getByRole('heading', { name: 'What you have' })).toBeVisible();
  await checked(page, 'No').click();
  await setup(page).getByRole('button', { name: 'Next', exact: true }).click();
  await setup(page).getByRole('radiogroup', { name: 'Mirrors' }).getByRole('radio', { name: 'A few' }).click();
  await setup(page).getByRole('radiogroup', { name: 'Objects' }).getByRole('radio', { name: 'Some' }).click();
  // Any step can be gone to from the step indicator.
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'Arrangement' }).click();
  await expect(setup(page).getByTestId('fill-review')).toContainText('plus a few mirrors and some objects.');
  await setup(page).getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(summary(page)).toContainText('Removed', { timeout: 20_000 });
  await expect(summary(page)).toContainText(/^Added \d+ frames, \d+ mirrors? and \d+ objects, (about )?\$[\d,]+(\.\d\d)? for the frames\./);
  // Objects (and catalogue mirrors) hang as object pieces.
  await expect(page.locator('svg [data-type="object"]').first()).toBeAttached();
  // The frames say what they are for, and the shopping list says which prints to have made.
  await inspector(page).getByRole('button', { name: 'Shopping list' }).click();
  const list = page.getByRole('dialog', { name: 'Shopping list' });
  await expect(list.getByTestId('shopping-print').first()).toContainText(/Photo print, /);
  await expect(list.getByTestId('shopping-print').last()).toContainText(/Art print, /);
  // A mirror: a generic one, or a catalogue mirror (an object line named after it, every one a "… mirror").
  await expect(list.getByTestId('shopping-line').filter({ hasText: /mirror/i }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page).getByTestId('fill-removals')).toHaveText(/^\d+ frames that are neither locked nor yours will be removed and replaced\.$/);
});

test('Shuffle shows another fill in place of the one on show, and one undo still returns to the wall before the fill', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  const before = await pieceRects(page);
  await fillAtDefaults(page);
  const first = await added(page, before);
  await expect(summary(page)).toContainText(/Fill 1 of \d+\./);

  await inspector(page).getByTestId('fill-controls').getByRole('button', { name: 'Shuffle' }).click();
  await expect(summary(page)).toContainText(/Fill 2 of \d+\./, { timeout: 20_000 });
  const second = await added(page, before);
  // Another fill, in place of the first: not added on top of it.
  expect(second.length).toBeGreaterThan(5);
  for (const f of second) for (const other of second) if (other.id !== f.id) expect(overlap(f, other), `${f.id} over ${other.id}`).toBe(false);
  expect(second.map(({ x, y, w, h }) => [x, y, w, h])).not.toEqual(first.map(({ x, y, w, h }) => [x, y, w, h]));

  await undo(page).click();
  expect(await pieceRects(page)).toEqual(before);
});

/** Where the fill added pieces, to tell one fill from another. */
const placed = async (page: Page, before: readonly PieceRect[]): Promise<string> => JSON.stringify((await added(page, before)).map(({ x, y, w, h }) => [x, y, w, h]));

test('changing the Look\'s layout refills the fill on show, and one undo still returns to the wall before the fill', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  const before = await pieceRects(page);
  // Filled in Japandi's Light Wood, so Minimal's colours can be told apart below.
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  await checked(page, 'Japandi').click();
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'Arrangement' }).click();
  await setup(page).getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(summary(page)).toBeVisible({ timeout: 20_000 });
  const first = await placed(page, before);
  await expect(lookLayout(page, 'Mixed')).toHaveAttribute('aria-checked', 'true');

  // A new layout fills again, in place of the fill on show: not on top of it.
  await lookLayout(page, 'Organic').click();
  await expect(lookLayout(page, 'Organic')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => placed(page, before), { timeout: 20_000 }).not.toBe(first);
  await expect(summary(page)).toContainText(/Fill 1 of \d+\./, { timeout: 20_000 });
  const organic = await added(page, before);
  expect(organic.length).toBeGreaterThan(5);
  for (const f of organic) for (const other of organic) if (other.id !== f.id) expect(overlap(f, other), `${f.id} over ${other.id}`).toBe(false);

  // A style sets the look, and fills again: Minimal is a grid of medium frames.
  const organicAt = await placed(page, before);
  await lookSection(page).getByRole('combobox', { name: 'Style' }).selectOption({ label: 'Minimal' });
  await expect(lookLayout(page, 'Grid')).toHaveAttribute('aria-checked', 'true');
  await expect(lookSection(page).getByRole('radiogroup', { name: 'Size' }).getByRole('radio', { name: 'Medium', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => placed(page, before), { timeout: 20_000 }).not.toBe(organicAt);
  await expect(summary(page)).toContainText(/Fill 1 of \d+\./, { timeout: 20_000 });
  // The style sets Fill's colours too: every frame bought is Black or White, Minimal's.
  const exported = await fileDownload(page, 'Export JSON');
  const json = JSON.parse(exported.bytes.toString('utf8')) as { itemOrder: string[]; items: Record<string, { productRef?: { id: string } }> };
  const bought = json.itemOrder.map((id) => json.items[id]?.productRef?.id).filter((id): id is string => id !== undefined);
  expect(bought.length).toBeGreaterThan(0);
  const catalog = catalogue();
  for (const id of bought) expect(catalog.byId.get(id)?.families.some((f) => f === 'Black' || f === 'White'), id).toBe(true);

  // One undo: the wall, and its look, as they were before the fill.
  await undo(page).click();
  expect(await pieceRects(page)).toEqual(before);
  await expect(lookLayout(page, 'Mixed')).toHaveAttribute('aria-checked', 'true');
});

test('the wizard\'s Layout question changes the wall\'s Look', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'Arrangement' }).click();
  // The Look's five layouts.
  await expect(setup(page).getByRole('radiogroup', { name: 'Layout' }).getByRole('radio')).toHaveCount(5);
  await expect(checked(page, 'Mixed')).toHaveAttribute('aria-checked', 'true');
  await checked(page, 'Row').click();
  await expect(checked(page, 'Row')).toHaveAttribute('aria-checked', 'true');
  // It is the wall's look, saved at once: cancelling keeps it.
  await setup(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(lookLayout(page, 'Row')).toHaveAttribute('aria-checked', 'true');

  // And the Look section's answers are the wizard's.
  await lookSection(page).getByRole('radiogroup', { name: 'Density' }).getByRole('radio', { name: 'Packed', exact: true }).click();
  await inspector(page).getByTestId('fill-wall').click();
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'Arrangement' }).click();
  await expect(checked(page, 'Row')).toHaveAttribute('aria-checked', 'true');
  await expect(checked(page, 'Packed')).toHaveAttribute('aria-checked', 'true');
});

/** The catalogue as the app builds it, from the generated inventory (read here: a test cannot import the JSON). */
const catalogue = (): ReturnType<typeof buildCatalog> =>
  buildCatalog(inventoryRows(JSON.parse(readFileSync(fileURLToPath(new URL('../../../items/frameInventory.json', import.meta.url)), 'utf8')) as FrameInventory));

test('Japandi in Fill setup preselects the other answers, says when it has been edited, and fills with Light Wood frames or the neighbour it names', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  const before = await pieceRects(page);
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  const nextButton = setup(page).getByRole('button', { name: 'Next', exact: true });
  const title = setup(page).getByTestId('fill-style-title');

  // Style is first in the dialog, with no style picked; the nine looks are a grid, and the old Look choice is now Layout.
  await expect(title).toHaveText('Style');
  await expect(setup(page).getByRole('radiogroup', { name: 'Style' }).getByRole('radio')).toHaveCount(10);
  await expect(checked(page, 'No style')).toHaveAttribute('aria-checked', 'true');
  await checked(page, 'Japandi').click();
  await expect(checked(page, 'Japandi')).toHaveAttribute('aria-checked', 'true');
  await expect(title).toHaveText('Style');

  // Its answers: Light Wood is the main colour, Layout is Mixed, Density is Airy.
  await nextButton.click();
  await nextButton.click();
  await expect(setup(page).getByTestId('fill-colours-summary')).toHaveText(/^Light Wood frames(, with medium wood accents)?, from Japandi\.$/);
  const topUp = setup(page).getByTestId('fill-colours-topup');
  const toppedUp = (await topUp.count()) > 0;
  await nextButton.click();
  await expect(setup(page).getByRole('radiogroup', { name: 'Layout' })).toBeVisible();
  await expect(setup(page).getByRole('radiogroup', { name: 'Look' })).toHaveCount(0);
  await expect(checked(page, 'Mixed')).toHaveAttribute('aria-checked', 'true');
  await expect(checked(page, 'Airy')).toHaveAttribute('aria-checked', 'true');

  // Changing an answer keeps the look and marks it edited.
  await checked(page, 'Balanced').click();
  const steps = setup(page).getByRole('navigation', { name: 'Steps' });
  await steps.getByRole('button', { name: 'What you have' }).click();
  await expect(title).toHaveText('Japandi, edited');
  await expect(checked(page, 'Japandi')).toHaveAttribute('aria-checked', 'true');

  // Picking it again restores its answers.
  await checked(page, 'Japandi').click();
  await expect(title).toHaveText('Style');
  await steps.getByRole('button', { name: 'Arrangement' }).click();
  await expect(checked(page, 'Airy')).toHaveAttribute('aria-checked', 'true');

  await setup(page).getByRole('button', { name: 'Fill', exact: true }).click();
  await expect(setup(page)).toHaveCount(0);
  await expect(summary(page)).toBeVisible({ timeout: 20_000 });
  expect((await added(page, before)).length).toBeGreaterThan(0);

  // Every frame bought is Light Wood, or the colour the dialog said it would top up with.
  const exported = await fileDownload(page, 'Export JSON');
  const json = JSON.parse(exported.bytes.toString('utf8')) as { itemOrder: string[]; items: Record<string, { productRef?: { id: string } }> };
  const ids = json.itemOrder.map((id) => json.items[id]?.productRef?.id).filter((id): id is string => id !== undefined);
  expect(ids.length).toBeGreaterThan(0);
  const catalog = catalogue();
  const allowed = toppedUp ? ['Light Wood', 'Medium Wood'] : ['Light Wood'];
  for (const id of ids) expect(catalog.byId.get(id)?.families.some((f) => allowed.includes(f)), id).toBe(true);
});

test('A look whose colour has few frames says so under the colours, and a close colour stands in for it as an accent that can be removed', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  // IKEA alone has two Natural Fiber sizes and no Cream: both are thin there.
  const library = page.getByRole('region', { name: 'Library' });
  await library.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('dialog', { name: 'Filters' }).getByRole('group', { name: 'Retailer' }).getByRole('checkbox', { name: 'IKEA' }).check();
  await page.keyboard.press('Escape');
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  const next = setup(page).getByRole('button', { name: 'Next', exact: true });
  const topUp = setup(page).getByTestId('fill-colours-topup');
  const colour = (family: string): Locator => setup(page).locator(`[data-family="${family}"]`);

  // Boho's Natural Fiber is thin, and its neighbour, Light Wood, is already one of its colours: the line shows all the same.
  await checked(page, 'Boho').click();
  await next.click();
  await next.click();
  await expect(setup(page).getByTestId('fill-colours-summary')).toHaveText('Natural Fiber frames, with light wood accents, from Boho.');
  await setup(page).getByRole('button', { name: 'Change colours' }).click();
  await expect(colour('Natural Fiber')).toHaveAttribute('data-rank', 'main');
  await expect(colour('Light Wood')).toHaveAttribute('data-rank', 'accent');
  await expect(topUp).toHaveText('Not many natural fiber frames, so some will be light wood.');

  // Taking the neighbour away takes the line away: it would no longer be true.
  await colour('Light Wood').click();
  await expect(colour('Light Wood')).toHaveAttribute('aria-checked', 'false');
  await expect(topUp).toHaveCount(0);

  // Organic Modern's Cream has no frames here, so White is added as an accent.
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'What you have' }).click();
  await checked(page, 'Organic Modern').click();
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'Frames' }).click();
  // Picking the look hands the colours back to it: the chips are closed, and the sentence says what it comes to.
  await expect(setup(page).getByRole('checkbox')).toHaveCount(0);
  await expect(setup(page).getByTestId('fill-colours-summary')).toHaveText('Light Wood frames, with cream and white accents, from Organic Modern.');
  await expect(topUp).toHaveText('Not many cream frames, so some will be white.');

  // The added colour was topped up, not edited: the look is not marked edited.
  await setup(page).getByRole('navigation', { name: 'Steps' }).getByRole('button', { name: 'What you have' }).click();
  await expect(setup(page).getByTestId('fill-style-title')).toHaveText('Style');
});

test('A budget typed after picking a look tops up its thin colours, and clearing it takes the top-up away, while the colours are still the look\'s own', async ({ page }) => {
  await openPlanner(page, { wall: 'example' });
  // Target alone has Light Wood sizes, but too few of them priced for the budget to keep Light Wood from being thin.
  const library = page.getByRole('region', { name: 'Library' });
  await library.getByRole('button', { name: /^Filters/ }).click();
  await page.getByRole('dialog', { name: 'Filters' }).getByRole('group', { name: 'Retailer' }).getByRole('checkbox', { name: 'Target' }).check();
  await page.keyboard.press('Escape');
  await inspector(page).getByTestId('fill-wall').click();
  await expect(setup(page)).toBeVisible();
  const next = setup(page).getByRole('button', { name: 'Next', exact: true });
  const topUp = setup(page).getByTestId('fill-colours-topup');
  const colour = (family: string): Locator => setup(page).locator(`[data-family="${family}"]`);
  const budget = setup(page).getByRole('textbox', { name: 'Budget (optional)' });

  await checked(page, 'Japandi').click();
  await next.click();
  await next.click();
  await setup(page).getByRole('button', { name: 'Change colours' }).click();
  await expect(colour('Light Wood')).toHaveAttribute('data-rank', 'main');
  await expect(colour('Medium Wood')).toHaveAttribute('aria-checked', 'false');
  await expect(topUp).toHaveCount(0);

  // Priced sizes only: Light Wood is thin now, so Medium Wood stands in for it.
  await budget.fill('100');
  await expect(colour('Medium Wood')).toHaveAttribute('data-rank', 'accent');
  await expect(topUp).toHaveText('Not many light wood frames, so some will be medium wood.');

  // Clearing the budget takes the stand-in away again.
  await budget.fill('');
  await expect(colour('Medium Wood')).toHaveAttribute('aria-checked', 'false');
  await expect(topUp).toHaveCount(0);

  // Once the person has changed the colours they are left as they are.
  await budget.fill('100');
  await expect(colour('Medium Wood')).toHaveAttribute('data-rank', 'accent');
  await colour('Black').click();
  await budget.fill('');
  await expect(colour('Medium Wood')).toHaveAttribute('data-rank', 'accent');
  await expect(colour('Black')).toHaveAttribute('data-rank', 'accent');
});
