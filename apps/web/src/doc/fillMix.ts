/**
 * What a fill is a mix of, besides frames. The engine places sizes; here a share of the places
 * it found is given to generic canvases, mirrors and objects (the wizard's "Canvases",
 * "Mirrors", "Objects": none, a few, some, many), each in the place of the frame the engine
 * put there. Canvases are generic. Mirrors and objects are real pieces from the wall-objects
 * catalogue when it is to hand (`FillObjectSource`: the one that suits the look and the fill's
 * colours best, fitting its place), and generic where none fits or there is no catalogue; no
 * piece has a price or a link. Also the shares the wizard's words stand for, and the order that
 * spreads a share over the wall (`spreadOrder`). Pure; the same additions, answers, seed and
 * catalogue give the same pieces. Lengths are sixteenths of an inch.
 */
import { createRng, type FillAddition } from '@salon/layout';
import type { LookId } from '../onboarding/looks';
import { sizeBand } from './catalog';
import type { ColorFamily } from './colorFamilies';
import type { FillAmount, FillContents } from './toFillRequest';
import type { MirrorItem, ObjectItem, Rect, Sx } from './types';
import { wallObjectLookTier, type WallObjectEntry } from './wallObjects';

/** The share of the added frames that are for photographs, by the wizard's answer. */
export const PHOTO_SHARE: Readonly<Record<FillContents, number>> = { photos: 1, 'mostly-photos': 0.75, even: 0.5, 'mostly-art': 0.25, art: 0 };
/** The share of a fill's places a kind of piece takes, by the wizard's answer. Anything but "none" is at least one piece. */
export const OTHER_SHARE: Readonly<Record<FillAmount, number>> = { none: 0, few: 0.05, some: 0.12, many: 0.25 };
/** Most of a fill's places canvases, mirrors and objects take between them: it stays a wall of frames. */
export const OTHER_SHARE_MOST = 0.5;
/** The share of the frames in the main colour when accents are picked; the accents share the rest. */
export const MAIN_COLOUR_SHARE = 2 / 3;

export type OtherKind = 'canvas' | 'mirror' | 'object';

/**
 * One place given to a piece other than a frame: what it is and where exactly it hangs within
 * the place. A mirror or object with an `entry` is that catalogue piece, its own size, centred in
 * the place (`shape` is then the generic piece it stands in for, and goes unused).
 */
export type OtherPiece =
  | { readonly additionId: string; readonly kind: 'canvas'; readonly rect: Rect }
  | { readonly additionId: string; readonly kind: 'mirror'; readonly rect: Rect; readonly shape: MirrorItem['shape']; readonly entry?: WallObjectEntry }
  | { readonly additionId: string; readonly kind: 'object'; readonly rect: Rect; readonly shape: ObjectItem['shape']; readonly entry?: WallObjectEntry };

/** Real pieces for a fill's mirrors and objects: the catalogue's entries, the look (null: none chosen) and the fill's colour families, the main one first. */
export interface FillObjectSource {
  readonly entries: readonly WallObjectEntry[];
  readonly look: LookId | null;
  readonly families: readonly ColorFamily[];
}

/** The least of a place's area a catalogue piece's box must cover. */
export const CATALOGUE_MIN_SHARE = 0.45;

/**
 * The catalogue pieces a fill may hang: on the wall or a rod, not lighting, not a shelf object,
 * not one that attaches to a frame. Mirrors, and the rest as objects.
 */
export function fillCandidates(entries: readonly WallObjectEntry[]): { mirrors: WallObjectEntry[]; objects: WallObjectEntry[] } {
  const hung = entries.filter(
    (e) => (e.placement === 'wall' || e.placement === 'rod') && e.category !== 'lighting' && e.category !== 'surface-object' && e.row.attachesTo === undefined,
  );
  return { mirrors: hung.filter((e) => e.category === 'mirror'), objects: hung.filter((e) => e.category !== 'mirror') };
}

export interface OtherAmounts {
  readonly canvases: FillAmount;
  readonly mirrors: FillAmount;
  readonly objects: FillAmount;
}

/** The golden ratio's fractional part: stepping by it visits a line evenly, never bunching. */
const GOLDEN = 0.6180339887498949;

/**
 * The numbers 0 to `n - 1` in an order that spreads: any first few of them are scattered evenly
 * over the range (so over the wall, when the range is the additions in reading order), and the
 * seed says where it starts.
 */
export function spreadOrder(n: number, seed: number): number[] {
  const offset = createRng(seed).next();
  const at = (i: number): number => (offset + i * GOLDEN) % 1;
  return Array.from({ length: n }, (_, i) => i).sort((a, b) => at(a) - at(b) || a - b);
}

/** A mirror is a larger presence than a frame, and a wall wants few: mirrors take this much of the share the other kinds take. */
export const MIRROR_SHARE = 0.4;

/** How many of `n` places each kind takes: its share (mirrors `MIRROR_SHARE` of it), at least one unless "none", all three within `OTHER_SHARE_MOST`. */
export function otherCounts(n: number, amounts: OtherAmounts): Record<OtherKind, number> {
  const want = (amount: FillAmount, scale = 1): number => (amount === 'none' ? 0 : Math.max(1, Math.round(n * OTHER_SHARE[amount] * scale)));
  const counts: Record<OtherKind, number> = { canvas: want(amounts.canvases), mirror: want(amounts.mirrors, MIRROR_SHARE), object: want(amounts.objects) };
  const most = Math.floor(n * OTHER_SHARE_MOST);
  const kinds: readonly OtherKind[] = ['canvas', 'object', 'mirror'];
  while (counts.canvas + counts.mirror + counts.object > most) {
    const largest = kinds.reduce((top, k) => (counts[k] > counts[top] ? k : top));
    counts[largest]--;
  }
  return counts;
}

/** A mirror is not hung on the largest places of a wall: its long side is at most this (36"). */
const MIRROR_LONGEST = 576;
/** A mirror hangs where it is looked into: its centre within this of the centerline (20"), while such places last. */
const MIRROR_REACH = 320;
/** How far a next piece's place may be from the farthest open one, as a share of its distance, and still be picked: lower varies a Shuffle's pieces more, spread less evenly. */
const SPREAD_NEAR = 0.75;
/** Of the places nearest the middle of a fill, how many the first mirror is picked from. */
const MIDDLE_CHOICES = 3;
/** Short side over long side from which a place takes a round mirror or a circle; under it, an oval or an ellipse. */
const ROUND_FROM = 0.85;

/**
 * Whether a place `w` x `h` can take a piece of `kind` (setting aside how near the centerline it
 * is): a canvas a medium or large place, a mirror one no longer than `MIRROR_LONGEST`. An object
 * may take any place, as with no small one it takes the smallest.
 */
export function holdsPiece(kind: OtherKind, w: Sx, h: Sx): boolean {
  if (kind === 'object') return true;
  if (sizeBand(w, h) === 'small') return false;
  return kind === 'canvas' || Math.max(w, h) <= MIRROR_LONGEST;
}

const centre = (a: FillAddition): { x: number; y: number } => ({ x: a.x + a.w / 2, y: a.y + a.h / 2 });

/** The largest square in a place, centred, on the grid. */
function squareIn(a: FillAddition, quantum: number): Rect {
  const side = Math.min(a.w, a.h);
  const inset = (long: number): number => Math.floor((long - side) / 2 / quantum) * quantum;
  return { x: (a.x + inset(a.w)) as Sx, y: (a.y + inset(a.h)) as Sx, w: side as Sx, h: side as Sx };
}

const whole = (a: FillAddition): Rect => ({ x: a.x, y: a.y, w: a.w, h: a.h });

/** The seeded order of a set of ids: sorted, so the input order does not matter, then shuffled (Fisher–Yates). As in `fillMatch.ts`. */
function seededRanks(ids: readonly string[], seed: number): Map<string, number> {
  const order = [...new Set(ids)].sort();
  const rng = createRng(seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [order[i], order[j]] = [order[j] as string, order[i] as string];
  }
  return new Map(order.map((id, i) => [id, i]));
}

interface RealPiece {
  readonly entry: WallObjectEntry;
  readonly rect: Rect;
}

/**
 * Gives places catalogue pieces from `source`, each piece at most once: of the pieces of the kind
 * that fit a place un-turned and cover at least CATALOGUE_MIN_SHARE of it, the one that best
 * suits the look (`wallObjectLookTier`), then shares a colour family with the fill, then comes
 * first in an order the seed sets; centred in the place on the grid. None fits: undefined.
 */
function catalogueGiver(source: FillObjectSource, seed: number, quantum: number) {
  const pools = fillCandidates(source.entries);
  const rank = seededRanks([...pools.mirrors, ...pools.objects].map((e) => e.id), seed);
  const used = new Set<string>();
  const colour = (e: WallObjectEntry): number => (e.families.some((f) => source.families.includes(f)) ? 0 : 1);
  const before = (x: WallObjectEntry, y: WallObjectEntry): number =>
    wallObjectLookTier(x, source.look) - wallObjectLookTier(y, source.look) || colour(x) - colour(y) || (rank.get(x.id) ?? 0) - (rank.get(y.id) ?? 0);
  const inset = (room: number, side: number): number => Math.floor((room - side) / 2 / quantum) * quantum;
  const give = (pool: readonly WallObjectEntry[], a: FillAddition): RealPiece | undefined => {
    const fits = pool.filter((e) => !used.has(e.id) && e.w <= a.w && e.h <= a.h && (e.w * e.h) / (a.w * a.h) >= CATALOGUE_MIN_SHARE);
    if (fits.length === 0) return undefined;
    const entry = fits.reduce((top, e) => (before(e, top) < 0 ? e : top));
    used.add(entry.id);
    return { entry, rect: { x: (a.x + inset(a.w, entry.w)) as Sx, y: (a.y + inset(a.h, entry.h)) as Sx, w: entry.w, h: entry.h } };
  };
  return { hasObjects: pools.objects.length > 0, mirror: (a: FillAddition) => give(pools.mirrors, a), object: (a: FillAddition) => give(pools.objects, a) };
}

/**
 * The places of a fill given to canvases, mirrors and objects, in the additions' order.
 *  - Mirrors first, as they are choosiest: a medium or large place no longer than 36", near the
 *    centerline (`anchorY`) while there are such places; the first one of the MIDDLE_CHOICES
 *    nearest the middle of the fill. Rectangular and round by turns (an oval where the place is not square enough).
 *  - Canvases: any medium or large place, the same size.
 *  - Objects: a small place (with none, the smallest places), a circle, a rounded rectangle
 *    and an ellipse by turns, a circle centred in its place.
 * Each next piece of any kind takes an open place about as far from those already given as any
 * (within SPREAD_NEAR of the farthest, by the seed), so they spread over the wall and do not
 * cluster, and a Shuffle (another seed) moves them. Fewer than asked when the places run out.
 *
 * With a `source` (a catalogue with entries), each mirror's and object's place takes the best
 * catalogue piece that fits it (`catalogueGiver`), and the generic piece above only when none
 * does. Mirrors' places are chosen as without one. Objects may also take medium places, as most
 * catalogue pieces are larger than a small place; such a place takes only a catalogue piece, so
 * one that none fits is passed over for another (never tried again in this fill). With no
 * source, or none with entries, the pieces are exactly those without a catalogue.
 */
export function chooseOtherPieces(
  additions: readonly FillAddition[],
  amounts: OtherAmounts,
  seed: number,
  anchorY: number,
  quantum: number,
  source?: FillObjectSource,
): OtherPiece[] {
  const counts = otherCounts(additions.length, amounts);
  if (counts.canvas + counts.mirror + counts.object === 0) return [];
  const rng = createRng(seed);
  const band = (a: FillAddition) => sizeBand(a.w, a.h);
  const taken = new Map<string, OtherPiece>();
  const given: { x: number; y: number }[] = [];
  const open = (list: readonly FillAddition[]): FillAddition[] => list.filter((a) => !taken.has(a.id));
  /** An open place far from every piece given so far (by the seed, one within SPREAD_NEAR of the farthest); with none given, `first`'s choice. */
  const next = (list: readonly FillAddition[], first: (list: readonly FillAddition[]) => FillAddition): FillAddition | undefined => {
    const free = open(list);
    if (free.length === 0) return undefined;
    if (given.length === 0) return first(free);
    const reach = (a: FillAddition): number => Math.min(...given.map((g) => Math.hypot(g.x - centre(a).x, g.y - centre(a).y)));
    const farthest = Math.max(...free.map(reach));
    return seeded(free.filter((a) => reach(a) >= SPREAD_NEAR * farthest));
  };
  const give = (a: FillAddition, piece: OtherPiece): void => {
    taken.set(a.id, piece);
    given.push(centre(a));
  };
  const seeded = (list: readonly FillAddition[]): FillAddition => list[rng.int(list.length)] as FillAddition;

  const roomy = additions.filter((a) => holdsPiece('canvas', a.w, a.h));
  const fitsMirror = additions.filter((a) => holdsPiece('mirror', a.w, a.h));
  const atEyeLevel = fitsMirror.filter((a) => Math.abs(centre(a).y - anchorY) <= MIRROR_REACH);
  const mirrorPlaces = atEyeLevel.length >= counts.mirror ? atEyeLevel : fitsMirror;
  const middle = additions.length === 0 ? 0 : (Math.min(...additions.map((a) => a.x)) + Math.max(...additions.map((a) => a.x + a.w))) / 2;
  const fromMiddle = (a: FillAddition): number => Math.abs(centre(a).x - middle);
  const nearestMiddle = (list: readonly FillAddition[]): FillAddition => seeded([...list].sort((a, b) => fromMiddle(a) - fromMiddle(b)).slice(0, MIDDLE_CHOICES));
  const catalogue = source === undefined || source.entries.length === 0 ? null : catalogueGiver(source, seed, quantum);
  const roundFirst = rng.int(2);
  for (let i = 0; i < counts.mirror; i++) {
    const a = next(mirrorPlaces, nearestMiddle);
    if (a === undefined) break;
    const round = (i + roundFirst) % 2 === 0;
    const squarish = Math.min(a.w, a.h) / Math.max(a.w, a.h) >= ROUND_FROM;
    const shape: MirrorItem['shape'] = !round ? 'rect' : squarish ? 'round' : 'oval';
    const real = catalogue?.mirror(a);
    if (real !== undefined) give(a, { additionId: a.id, kind: 'mirror', shape, rect: real.rect, entry: real.entry });
    else give(a, { additionId: a.id, kind: 'mirror', shape, rect: shape === 'round' ? squareIn(a, quantum) : whole(a) });
  }

  for (let i = 0; i < counts.canvas; i++) {
    const a = next(roomy, seeded);
    if (a === undefined) break;
    give(a, { additionId: a.id, kind: 'canvas', rect: whole(a) });
  }

  const small = additions.filter((a) => band(a) === 'small');
  const smallest = [...additions].sort((a, b) => a.w * a.h - b.w * b.h).slice(0, Math.max(counts.object, Math.ceil(additions.length / 4)));
  const objectPlaces = small.length > 0 ? small : smallest;
  // The places a generic object may take; with catalogue objects, medium places too, for those alone.
  const generic = new Set(objectPlaces.map((a) => a.id));
  const objectChoices = catalogue?.hasObjects === true ? additions.filter((a) => band(a) !== 'large' || generic.has(a.id)) : objectPlaces;
  const tried = new Set<string>();
  for (let i = 0; i < counts.object; i++) {
    let placed = false;
    while (!placed) {
      const a = next(objectChoices.filter((c) => !tried.has(c.id)), seeded);
      if (a === undefined) break;
      tried.add(a.id);
      const real = catalogue?.object(a);
      if (real === undefined && !generic.has(a.id)) continue;
      const squarish = Math.min(a.w, a.h) / Math.max(a.w, a.h) >= ROUND_FROM;
      const turn = i % 3;
      const shape: ObjectItem['shape'] = turn === 1 ? 'roundedRect' : turn === 0 && squarish ? 'circle' : 'ellipse';
      if (real !== undefined) give(a, { additionId: a.id, kind: 'object', shape, rect: real.rect, entry: real.entry });
      else give(a, { additionId: a.id, kind: 'object', shape, rect: shape === 'circle' ? squareIn(a, quantum) : whole(a) });
      placed = true;
    }
    if (!placed) break;
  }

  return additions.flatMap((a) => {
    const piece = taken.get(a.id);
    return piece === undefined ? [] : [piece];
  });
}
