/**
 * What a fill is a mix of, besides frames. The engine places sizes; here a share of the places
 * it found is given to generic canvases, mirrors and objects (the wizard's "Canvases",
 * "Mirrors", "Objects": none, a few, some, many), each in the place of the frame the engine
 * put there. The pieces are generic: no product, no price, no link. Also the shares the wizard's
 * words stand for, and the order that spreads a share over the wall (`spreadOrder`). Pure;
 * the same additions, answers and seed give the same pieces. Lengths are sixteenths of an inch.
 */
import { createRng, type FillAddition } from '@salon/layout';
import { sizeBand } from './catalog';
import type { FillAmount, FillContents } from './toFillRequest';
import type { MirrorItem, ObjectItem, Rect, Sx } from './types';

/** The share of the added frames that are for photographs, by the wizard's answer. */
export const PHOTO_SHARE: Readonly<Record<FillContents, number>> = { photos: 1, 'mostly-photos': 0.75, even: 0.5, 'mostly-art': 0.25, art: 0 };
/** The share of a fill's places a kind of piece takes, by the wizard's answer. Anything but "none" is at least one piece. */
export const OTHER_SHARE: Readonly<Record<FillAmount, number>> = { none: 0, few: 0.05, some: 0.12, many: 0.25 };
/** Most of a fill's places canvases, mirrors and objects take between them: it stays a wall of frames. */
export const OTHER_SHARE_MOST = 0.5;
/** The share of the frames in the main colour when accents are picked; the accents share the rest. */
export const MAIN_COLOUR_SHARE = 2 / 3;

export type OtherKind = 'canvas' | 'mirror' | 'object';

/** One place given to a generic piece: what it is and where exactly it hangs within the place. */
export type OtherPiece =
  | { readonly additionId: string; readonly kind: 'canvas'; readonly rect: Rect }
  | { readonly additionId: string; readonly kind: 'mirror'; readonly rect: Rect; readonly shape: MirrorItem['shape'] }
  | { readonly additionId: string; readonly kind: 'object'; readonly rect: Rect; readonly shape: ObjectItem['shape'] };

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
/** Short side over long side from which a place takes a round mirror or a circle; under it, an oval or an ellipse. */
const ROUND_FROM = 0.85;

const centre = (a: FillAddition): { x: number; y: number } => ({ x: a.x + a.w / 2, y: a.y + a.h / 2 });

/** The largest square in a place, centred, on the grid. */
function squareIn(a: FillAddition, quantum: number): Rect {
  const side = Math.min(a.w, a.h);
  const inset = (long: number): number => Math.floor((long - side) / 2 / quantum) * quantum;
  return { x: (a.x + inset(a.w)) as Sx, y: (a.y + inset(a.h)) as Sx, w: side as Sx, h: side as Sx };
}

const whole = (a: FillAddition): Rect => ({ x: a.x, y: a.y, w: a.w, h: a.h });

/**
 * The places of a fill given to canvases, mirrors and objects, in the additions' order.
 *  - Mirrors first, as they are choosiest: a medium or large place no longer than 36", near the
 *    centerline (`anchorY`) while there are such places; the first the one nearest the middle
 *    of the fill. Rectangular and round by turns (an oval where the place is not square enough).
 *  - Canvases: any medium or large place, the same size.
 *  - Objects: a small place (with none, the smallest places), a circle, a rounded rectangle
 *    and an ellipse by turns, a circle centred in its place.
 * Each next piece of any kind takes the open place farthest from those already given, so they
 * spread over the wall and do not cluster. Fewer than asked when the places run out.
 */
export function chooseOtherPieces(additions: readonly FillAddition[], amounts: OtherAmounts, seed: number, anchorY: number, quantum: number): OtherPiece[] {
  const counts = otherCounts(additions.length, amounts);
  if (counts.canvas + counts.mirror + counts.object === 0) return [];
  const rng = createRng(seed);
  const band = (a: FillAddition) => sizeBand(a.w, a.h);
  const taken = new Map<string, OtherPiece>();
  const given: { x: number; y: number }[] = [];
  const open = (list: readonly FillAddition[]): FillAddition[] => list.filter((a) => !taken.has(a.id));
  /** The open place farthest from every piece given so far; with none given, `first`'s choice. */
  const next = (list: readonly FillAddition[], first: (list: readonly FillAddition[]) => FillAddition): FillAddition | undefined => {
    const free = open(list);
    if (free.length === 0) return undefined;
    if (given.length === 0) return first(free);
    const reach = (a: FillAddition): number => Math.min(...given.map((g) => Math.hypot(g.x - centre(a).x, g.y - centre(a).y)));
    return free.reduce((top, a) => (reach(a) > reach(top) ? a : top));
  };
  const give = (a: FillAddition, piece: OtherPiece): void => {
    taken.set(a.id, piece);
    given.push(centre(a));
  };
  const seeded = (list: readonly FillAddition[]): FillAddition => list[rng.int(list.length)] as FillAddition;

  const roomy = additions.filter((a) => band(a) !== 'small');
  const fitsMirror = roomy.filter((a) => Math.max(a.w, a.h) <= MIRROR_LONGEST);
  const atEyeLevel = fitsMirror.filter((a) => Math.abs(centre(a).y - anchorY) <= MIRROR_REACH);
  const mirrorPlaces = atEyeLevel.length >= counts.mirror ? atEyeLevel : fitsMirror;
  const middle = additions.length === 0 ? 0 : (Math.min(...additions.map((a) => a.x)) + Math.max(...additions.map((a) => a.x + a.w))) / 2;
  const nearestMiddle = (list: readonly FillAddition[]): FillAddition => list.reduce((top, a) => (Math.abs(centre(a).x - middle) < Math.abs(centre(top).x - middle) ? a : top));
  const roundFirst = rng.int(2);
  for (let i = 0; i < counts.mirror; i++) {
    const a = next(mirrorPlaces, nearestMiddle);
    if (a === undefined) break;
    const round = (i + roundFirst) % 2 === 0;
    const squarish = Math.min(a.w, a.h) / Math.max(a.w, a.h) >= ROUND_FROM;
    if (!round) give(a, { additionId: a.id, kind: 'mirror', shape: 'rect', rect: whole(a) });
    else if (squarish) give(a, { additionId: a.id, kind: 'mirror', shape: 'round', rect: squareIn(a, quantum) });
    else give(a, { additionId: a.id, kind: 'mirror', shape: 'oval', rect: whole(a) });
  }

  for (let i = 0; i < counts.canvas; i++) {
    const a = next(roomy, seeded);
    if (a === undefined) break;
    give(a, { additionId: a.id, kind: 'canvas', rect: whole(a) });
  }

  const small = additions.filter((a) => band(a) === 'small');
  const smallest = [...additions].sort((a, b) => a.w * a.h - b.w * b.h).slice(0, Math.max(counts.object, Math.ceil(additions.length / 4)));
  const objectPlaces = small.length > 0 ? small : smallest;
  for (let i = 0; i < counts.object; i++) {
    const a = next(objectPlaces, seeded);
    if (a === undefined) break;
    const squarish = Math.min(a.w, a.h) / Math.max(a.w, a.h) >= ROUND_FROM;
    const turn = i % 3;
    if (turn === 1) give(a, { additionId: a.id, kind: 'object', shape: 'roundedRect', rect: whole(a) });
    else if (turn === 0 && squarish) give(a, { additionId: a.id, kind: 'object', shape: 'circle', rect: squareIn(a, quantum) });
    else give(a, { additionId: a.id, kind: 'object', shape: 'ellipse', rect: whole(a) });
  }

  return additions.flatMap((a) => {
    const piece = taken.get(a.id);
    return piece === undefined ? [] : [piece];
  });
}
