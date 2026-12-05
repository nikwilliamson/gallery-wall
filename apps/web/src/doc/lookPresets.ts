/**
 * The nine onboarding looks: picking one sets the wall's look (layout, size, density:
 * `chooseLookStyle`, which remembers the style as `doc.look.styleId`) and Fill's answers
 * (colours, contents, mirrors, objects: `presetAnswers`) from this table (the spec's "Looks in
 * Fill setup"). Also the engine extras a look sends
 * (a row cap, a focal frame) and the neighbour colour a thin preset colour is topped up with.
 * Pure. The tag values come from `items/types.ts`, never redeclared here.
 */
import type { FillLook, SizePreference } from '@salon/layout';
import type { Look } from '../../../../items/types';
import type { LookId } from '../onboarding/looks';
import type { CatalogEntry } from './catalog';
import type { ColorFamily } from './colorFamilies';
import { buildFillMenu, FILL_FAMILY_MIN_SIZES } from './fillMenu';
import type { FillAmount, FillAnswers, FillContents, FillDensity } from './toFillRequest';
import type { WallLook } from './types';

export interface LookPreset {
  readonly id: LookId;
  /** The catalogue's name for the look (`signature` and `worksWith` on frames). */
  readonly tag: Look;
  /** The Layout answer the look sets: the nearest fill look to the look's own layout. */
  readonly layout: FillLook;
  readonly density: FillDensity;
  /** The main colour first. */
  readonly families: readonly ColorFamily[];
  readonly contents: FillContents;
  readonly sizePreference: SizePreference;
  /** How many mirrors and objects the look adds (read from its signature line). */
  readonly mirrors: FillAmount;
  readonly objects: FillAmount;
  /** Engine options the look sends, only while the Layout answer is still `layout`. Absent: none. */
  readonly extras: { readonly maxRows?: number; readonly rowSpan?: number; readonly focal?: boolean };
}

/** The nine looks, in `onboarding/looks.json` order. */
export const LOOK_PRESETS: readonly LookPreset[] = [
  { id: 'mid-century-modern', tag: 'Mid-Century Modern', layout: 'organic', density: 'balanced', families: ['Dark Wood', 'Medium Wood'], contents: 'mostly-art', sizePreference: 'larger', mirrors: 'none', objects: 'few', extras: { focal: true } },
  { id: 'minimal', tag: 'Minimal', layout: 'grid', density: 'balanced', families: ['Black', 'White'], contents: 'photos', sizePreference: 'medium', mirrors: 'none', objects: 'none', extras: {} },
  { id: 'japandi', tag: 'Japandi', layout: 'mixed', density: 'airy', families: ['Light Wood'], contents: 'mostly-photos', sizePreference: 'medium', mirrors: 'none', objects: 'none', extras: { maxRows: 1, rowSpan: 0.5 } },
  { id: 'organic-modern', tag: 'Organic Modern', layout: 'organic', density: 'balanced', families: ['Light Wood', 'Cream'], contents: 'even', sizePreference: 'larger', mirrors: 'few', objects: 'none', extras: { focal: true } },
  { id: 'eclectic-salon', tag: 'Eclectic Salon', layout: 'organic', density: 'packed', families: ['Gold', 'Black', 'Dark Wood'], contents: 'even', sizePreference: 'larger', mirrors: 'none', objects: 'some', extras: {} },
  { id: 'industrial', tag: 'Industrial', layout: 'grid', density: 'packed', families: ['Black', 'Medium Wood'], contents: 'art', sizePreference: 'larger', mirrors: 'none', objects: 'few', extras: {} },
  { id: 'boho', tag: 'Boho', layout: 'organic', density: 'balanced', families: ['Natural Fiber', 'Light Wood'], contents: 'art', sizePreference: 'medium', mirrors: 'none', objects: 'some', extras: {} },
  { id: 'traditional-grandmillennial', tag: 'Traditional', layout: 'grid', density: 'balanced', families: ['Gold'], contents: 'mostly-photos', sizePreference: 'larger', mirrors: 'few', objects: 'few', extras: {} },
  { id: 'modern-farmhouse', tag: 'Modern Farmhouse', layout: 'grid', density: 'balanced', families: ['White', 'Black'], contents: 'mostly-photos', sizePreference: 'larger', mirrors: 'few', objects: 'few', extras: {} },
];

/** The look's preset, or undefined for no style or an id that names none. */
export const presetOf = (id: string | null): LookPreset | undefined => (id === null ? undefined : LOOK_PRESETS.find((p) => p.id === id));

/**
 * The answers with Fill's share of the look set (colours, contents, mirrors, objects); every other answer kept. The
 * layout, size and density are the wall's look (`chooseLookStyle`). An id that names no look changes nothing.
 */
export function presetAnswers(answers: FillAnswers, id: string): FillAnswers {
  const preset = presetOf(id);
  if (preset === undefined) return answers;
  return { ...answers, families: [...preset.families], contents: preset.contents, mirrors: preset.mirrors, objects: preset.objects };
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** A style is set on the wall's look and its layout, size or density now differs from the preset's. */
export function lookEdited(look: WallLook): boolean {
  const preset = presetOf(look.styleId);
  return preset !== undefined && (look.layout !== preset.layout || look.size !== preset.sizePreference || look.density !== preset.density);
}

/** Whether the wall's look has a style and an answer it set, Fill's or the look's own (`lookEdited`), now differs ("<Look>, edited"). */
export function isEdited(answers: FillAnswers, look: WallLook): boolean {
  const preset = presetOf(look.styleId);
  if (preset === undefined) return false;
  return lookEdited(look) || answers.contents !== preset.contents || answers.mirrors !== preset.mirrors || answers.objects !== preset.objects || !sameList(answers.families, preset.families);
}

/** The engine options the style sends: its extras while the layout is still the preset's, else none; none with no style. */
export function engineExtras(look: Pick<WallLook, 'styleId' | 'layout'>): LookPreset['extras'] {
  const preset = presetOf(look.styleId);
  return preset !== undefined && look.layout === preset.layout ? preset.extras : {};
}

/** The close colour added when a preset colour is thin. Any colour not listed: Black. */
const NEIGHBOUR: Readonly<Partial<Record<ColorFamily, ColorFamily>>> = {
  'Natural Fiber': 'Light Wood',
  'Light Wood': 'Medium Wood',
  Cream: 'White',
  'Dark Wood': 'Medium Wood',
  Bronze: 'Gold',
  Gold: 'Bronze',
  Silver: 'Gray',
};
const neighbourOf = (family: ColorFamily): ColorFamily => NEIGHBOUR[family] ?? 'Black';

/** `families`: the preset's colours and the neighbours appended; `added`: those appended; `thin`: every preset colour that is thin with its neighbour, appended or already there. */
export interface TopUp {
  readonly families: readonly ColorFamily[];
  readonly added: readonly ColorFamily[];
  readonly thin: readonly { readonly family: ColorFamily; readonly neighbour: ColorFamily }[];
}

/**
 * The preset's colours with a neighbour appended for each that offers fewer than
 * `FILL_FAMILY_MIN_SIZES` menu sizes among `entries` (`buildFillMenu`; with `budgetSet`, priced
 * sizes only), the colours added, and every thin colour with its neighbour (`thin`). One already in the list is not added again. Only the
 * preset's own colours are topped up, never ones the person picked.
 */
export function topUpFamilies(preset: LookPreset, entries: readonly CatalogEntry[], budgetSet: boolean): TopUp {
  const families: ColorFamily[] = [...preset.families];
  const added: ColorFamily[] = [];
  const thin: { family: ColorFamily; neighbour: ColorFamily }[] = [];
  for (const family of preset.families) {
    if (buildFillMenu(entries, family, budgetSet).length >= FILL_FAMILY_MIN_SIZES) continue;
    const next = neighbourOf(family);
    thin.push({ family, neighbour: next });
    if (families.includes(next)) continue;
    families.push(next);
    added.push(next);
  }
  return { families, added, thin };
}
