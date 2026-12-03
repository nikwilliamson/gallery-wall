import { describe, expect, it } from 'vitest';
import type { MenuSize } from '@salon/layout';
import { FILL_MENU_ALL, FILL_MENU_BLACK } from '../../../../packages/layout/test/fillMenu';
import { CATALOG } from './catalogData';
import { buildFillMenu } from './fillMenu';

/** The TypeScript for one menu, to paste into packages/layout/test/fillMenu.ts. */
function asSource(name: string, menu: readonly MenuSize[]): string {
  const rows = menu.map(
    (m) => `  { id: '${m.id}', w: sx(${m.w}), h: sx(${m.h}), offers: ${m.offers}, priceCents: ${m.priceCents}, turnable: ${m.turnable}${m.band === undefined ? '' : `, band: '${m.band}'`} },`,
  );
  return `export const ${name}: readonly MenuSize[] = [\n${rows.join('\n')}\n];`;
}

describe('the fill harness menus', () => {
  it("are today's inventory", () => {
    const black = buildFillMenu(CATALOG.entries, 'black', true);
    const all = buildFillMenu(CATALOG.entries, 'mixed', true);
    const paste = `${asSource('FILL_MENU_BLACK', black)}\n\n${asSource('FILL_MENU_ALL', all)}\n`;
    expect({ black: FILL_MENU_BLACK, all: FILL_MENU_ALL }, `the inventory moved: paste this into packages/layout/test/fillMenu.ts\n${paste}`).toEqual({ black, all });
  });
});
