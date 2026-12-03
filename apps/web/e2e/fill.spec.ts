/**
 * Fill the wall on the example room: the wizard, walked with the keyboard, the fill landing as
 * one undo step, and Shuffle replacing the fill on show.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clearSavedWalls, openPlanner, pieceRects, type PieceRect } from './helpers';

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
  // One colour, Salon's own choice for the wall, marked as the main one.
  await expect(setup(page).getByRole('checkbox', { checked: true })).toHaveText(/Main$/);
  await next.click();
  for (const name of ['Mostly larger', 'Mixed', 'Balanced', 'Floor to ceiling']) await expect(checked(page, name)).toHaveAttribute('aria-checked', 'true');
  await expect(setup(page).getByRole('radio', { name: 'Mostly smaller' })).toHaveCount(0);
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
  // The frames say what they are for, and the shopping list says which prints to have made.
  await inspector(page).getByRole('button', { name: 'Shopping list' }).click();
  const list = page.getByRole('dialog', { name: 'Shopping list' });
  await expect(list.getByTestId('shopping-print').first()).toContainText(/Photo print, /);
  await expect(list.getByTestId('shopping-print').last()).toContainText(/Art print, /);
  await expect(list.locator('[data-testid="shopping-line"][data-type="mirror"]').first()).toBeVisible();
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
