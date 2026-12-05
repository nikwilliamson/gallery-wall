/**
 * The owner's colour families (`COLOR_FAMILIES`, `items/types.ts`) as the app shows and reads
 * them: a swatch for each, the list a picker offers, a guess from words for a frame with no
 * tag (a product that has left the catalogue, a generic frame's colour), and what the app's
 * old finish families stand for, so answers saved with them still read. Pure TS.
 */
import { COLOR_FAMILIES, type ColorFamily } from '../../../../items/types';

export type { ColorFamily } from '../../../../items/types';
export { COLOR_FAMILIES } from '../../../../items/types';

/**
 * What a family's swatch is drawn in: a CSS colour, the frame palette's where it has one
 * (`FRAME_COLORS`). Multicolor is a wheel of colours, since no one colour stands for it.
 */
export const COLOR_FAMILY_SWATCH: Readonly<Record<ColorFamily, string>> = {
  Black: '#1f1f1f',
  Blue: '#3f6ea8',
  Bronze: '#8c5a2e',
  Brown: '#7a5232',
  Clear: '#e4edf1',
  Cream: '#efe5cf',
  'Dark Wood': '#5c3d2a',
  Gold: '#c9a03a',
  Gray: '#8a8d91',
  Green: '#5a8f5a',
  'Light Wood': '#d4b383',
  'Medium Wood': '#a0703f',
  Multicolor: 'conic-gradient(#c8553d, #e0a83a, #5a8f5a, #3f6ea8, #8a5aa0, #c8553d)',
  'Natural Fiber': '#d8c38a',
  Red: '#b8423a',
  Silver: '#b7babf',
  Stone: '#c9c3b8',
  White: '#f6f5f1',
};

/** The first keyword the words contain, as whole words, decides the family, so the more specific come first. */
const KEYWORDS: readonly (readonly [family: ColorFamily, pattern: RegExp])[] = (
  [
    ['Stone', ['marble', 'travertine', 'stone', 'concrete', 'terrazzo']],
    ['Clear', ['acrylic', 'clear', 'lucite']],
    ['Multicolor', ['multicolored', 'multicolor', 'multicolour', 'floral']],
    ['Natural Fiber', ['rattan', 'seagrass', 'jute', 'bamboo', 'wicker', 'cane', 'raffia']],
    ['Black', ['graphite', 'black', 'ebony']],
    ['Cream', ['off white', 'ivory', 'cream', 'bone']],
    ['White', ['whitewash', 'whitewashed', 'white']],
    ['Medium Wood', ['light walnut']],
    ['Dark Wood', ['walnut', 'dark ash', 'dark oak', 'dark brown', 'dark wood', 'espresso', 'mahogany', 'burlwood']],
    ['Gold', ['brass', 'gold', 'golden', 'gilt']],
    ['Bronze', ['bronze', 'copper']],
    ['Silver', ['silver', 'chrome', 'nickel', 'pewter', 'steel', 'aluminum']],
    ['Light Wood', ['natural', 'oak', 'ash', 'birch', 'pine', 'maple', 'wheat', 'light wood', 'lightwood', 'tan']],
    ['Medium Wood', ['acacia', 'teak', 'mango', 'cherry', 'honey', 'medium wood']],
    ['Brown', ['brown']],
    ['Gray', ['gray', 'grey', 'charcoal', 'slate']],
    ['Green', ['green', 'olive', 'sage', 'emerald']],
    ['Blue', ['blue', 'navy', 'teal']],
    ['Red', ['red', 'pink', 'burgundy', 'rust']],
  ] as const satisfies readonly (readonly [ColorFamily, readonly string[]])[]
).flatMap(([family, words]) => words.map((word) => [family, new RegExp(`\\b${word}\\b`)] as const));

/**
 * A family guessed from finish or product words (`Antique Brass` is Gold, `walnut` Dark Wood,
 * `natural-oak` Light Wood); null for blank or unknown words. A list of finishes (`brass,
 * black`, `Ivory/Antique Brass`) reads as its first. Only for a frame with no tag.
 */
export function guessFamily(text: string): ColorFamily | null {
  const first = (text.split(/[,/&]/)[0] ?? '').toLowerCase().replace(/-/g, ' ').trim();
  if (first === '') return null;
  return KEYWORDS.find(([, pattern]) => pattern.test(first))?.[0] ?? null;
}

/**
 * What each of the app's old finish families (kept in fill answers saved before the owner's
 * families) stands for. `other` stands for none.
 */
export const LEGACY_FAMILIES: Readonly<Record<string, readonly ColorFamily[]>> = {
  black: ['Black'],
  white: ['White'],
  'natural-wood': ['Light Wood', 'Medium Wood'],
  'dark-wood': ['Dark Wood'],
  'brass-gold': ['Gold', 'Bronze'],
  'silver-chrome': ['Silver'],
  colour: ['Red', 'Green', 'Blue'],
  other: [],
};

/**
 * The families the entries are in, the one with most entries first (ties in
 * `COLOR_FAMILIES` order), none that no entry is in: what a colour picker offers.
 */
export function familiesByCount(entries: readonly { readonly families: readonly ColorFamily[] }[]): ColorFamily[] {
  const count = new Map<ColorFamily, number>();
  for (const e of entries) for (const f of e.families) count.set(f, (count.get(f) ?? 0) + 1);
  return COLOR_FAMILIES.filter((f) => count.has(f)).sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
}

/** A flat fill for SVG: the family's swatch, except Multicolor (a CSS gradient, invalid as an SVG fill), which is a warm mid-tone. */
export function familyFill(family: ColorFamily): string {
  return family === 'Multicolor' ? '#b9856a' : COLOR_FAMILY_SWATCH[family];
}
