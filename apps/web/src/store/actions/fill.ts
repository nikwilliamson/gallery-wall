/**
 * Putting a fill on the wall. The engine's result (sizes and positions) and the products
 * matched to its additions (`doc/fillMatch.ts`) become one `FillApplication`: the frames to
 * take off, the owned frames to move, and the new pieces (product frames, and the canvases,
 * mirrors and objects the person asked for, generic or from the catalogue, `doc/fillMix.ts`), and
 * the frames from My frames the fill hung (`doc.unplaced`). `applyFill` lands it as
 * ONE commit, so one Undo takes the whole fill back (removed frames return with their ids,
 * z-order and references) and one Redo puts it on again.
 *
 * All or nothing. What a fill may do to the wall is decided in `doc/toFillRequest.ts`;
 * `applyFill` checks it again against the wall as it is when the fill lands, and commits
 * nothing when the wall has changed since the fill was worked out (another wall, or any
 * edit since: `revision`), or when any part of it no longer holds (a removal now locked,
 * owned, marked "already hung", grouped or on a shelf; a move whose frame is no
 * longer one a fill must use; a frame from My frames that is no longer there; an addition
 * whose id is in use; an id that no longer exists).
 */
import { sx } from '@salon/geometry';
import type { FillSuccess } from '@salon/layout';
import { castDraft } from 'immer';
import { createCanvas, createMirror, createObject } from '../../doc/defaults';
import type { FrameMatch } from '../../doc/fillMatch';
import type { OtherPiece } from '../../doc/fillMix';
import { nextItemLabel } from '../../doc/items';
import { growthProblem } from '../../doc/limits';
import { asUnplaced } from '../../doc/myFrames';
import { colourOfFamily, productFrameItem } from '../../doc/product';
import { printSizeOf } from '../../doc/productEdit';
import { fillMustUse, fillRemoves, type BuiltFillRequest } from '../../doc/toFillRequest';
import type { FrameItem, GalleryItem, ItemId, LayoutMode, Sx, WallDoc } from '../../doc/types';
import { wallObjectItem } from '../../doc/wallObjects';
import type { DocStore } from '../docStore';
import { settleDraft } from './commitDoc';
import { removeItemFromDraft } from './items';

export interface FillApplication {
  /** The wall the fill was worked out for, and the doc store's `revision` then. */
  readonly wallId: string;
  readonly revision: number;
  /** Frames to take off the wall, back to front. */
  readonly removals: readonly ItemId[];
  /** Owned frames the fill moved: each one's new left/bottom corner. Frames it left where they were are not listed. */
  readonly moves: readonly { readonly id: ItemId; readonly x: Sx; readonly y: Sx }[];
  /** Frames from My frames the fill hung: each one's left/bottom corner on the wall. Those it left out stay in My frames and are not listed. */
  readonly fromMyFrames: readonly { readonly id: ItemId; readonly x: Sx; readonly y: Sx }[];
  /** The new pieces, in the engine's order (reading order within each space). */
  readonly additions: readonly GalleryItem[];
}

/**
 * The fill as edits to `doc` (the wall the request was built from, at the doc store's
 * `revision`). Each addition becomes the product frame matched to it, at the engine's corner,
 * landscape when it hangs wider than tall (the mat turned with it), saying what it is for
 * (`holds`, and the print its product takes), or the piece `others` gives its place to: a
 * catalogue piece as an object named after it (`wallObjectItem`), else a generic piece (a mirror
 * framed in the fill's main colour). Generic pieces are labelled with the next free number of
 * their kind, in the additions' order. Numbers are counted against the wall before anything is
 * removed, so a new piece never takes the label of one the fill took off. Throws when an
 * addition has neither: the caller matches every frame first (`matchFill`) and shows its
 * failure instead.
 *
 * The brief's signature had no `revision`: the doc does not carry one (the store does), so the
 * caller passes it.
 */
export function fillApplication(
  doc: WallDoc,
  built: BuiltFillRequest,
  result: FillSuccess,
  matches: readonly FrameMatch[],
  others: readonly OtherPiece[],
  revision: number,
): FillApplication {
  const mustUse = new Set<string>(built.request.mustUse.map((f) => f.id));
  const kept = new Set<string>(built.fromMyFrames);
  // Every placed must-use frame is listed, even one no longer where the request found it, so `stillHolds` refuses the fill rather than leave a gap.
  const moves = result.placements.flatMap((p) => {
    const item = doc.items[p.id as ItemId];
    if (!mustUse.has(p.id) || kept.has(p.id) || (item !== undefined && item.rect.x === p.x && item.rect.y === p.y)) return [];
    return [{ id: p.id as ItemId, x: sx(p.x), y: sx(p.y) }];
  });
  const fromMyFrames = result.placements.flatMap((p) => (kept.has(p.id) ? [{ id: p.id as ItemId, x: sx(p.x), y: sx(p.y) }] : []));
  const matchOf = new Map(matches.map((m) => [m.additionId, m]));
  const otherOf = new Map(others.map((o) => [o.additionId, o]));
  const mirrorColour = colourOfFamily(built.families[0]);
  // The wall with each new piece in it as it is made, so the next one takes the next free label.
  const labelled: WallDoc = { ...doc, items: { ...doc.items } };
  const made = (a: FillSuccess['additions'][number]): GalleryItem => {
    const other = otherOf.get(a.id);
    if (other !== undefined) {
      // A catalogue piece (a mirror one too) is an object, labelled by its name.
      if (other.kind !== 'canvas' && other.entry !== undefined) return wallObjectItem(labelled, other.entry, { x: other.rect.x, y: other.rect.y });
      const label = nextItemLabel(labelled, other.kind);
      if (other.kind === 'canvas') return createCanvas(other.rect, { label });
      if (other.kind === 'mirror') return createMirror(other.rect, { label, shape: other.shape, ...(mirrorColour === null ? {} : { frameColor: mirrorColour }) });
      return createObject(other.rect, { label, shape: other.shape });
    }
    const match = matchOf.get(a.id);
    if (match === undefined) throw new Error(`fill addition ${a.id} has no product`);
    const frame: FrameItem = { ...productFrameItem(labelled, match.entry, a.w > a.h ? 'landscape' : 'portrait', { x: sx(a.x), y: sx(a.y) }), holds: match.holds };
    const print = printSizeOf(match.entry);
    return print === undefined ? frame : { ...frame, printSize: print };
  };
  const additions = result.additions.map((a) => {
    const item = made(a);
    labelled.items[item.id] = item;
    return item;
  });
  return { wallId: doc.id, revision, removals: [...built.removals], moves, fromMyFrames, additions };
}

/** Whether every part of the fill still holds on `doc`: see the module comment. */
function stillHolds(doc: WallDoc, application: FillApplication): boolean {
  const { removals, moves, fromMyFrames, additions } = application;
  const removed = new Set<string>(removals);
  const moved = new Set<string>(moves.map((m) => m.id));
  const hung = new Set<string>(fromMyFrames.map((m) => m.id));
  const added = new Set<string>(additions.map((a) => a.id));
  const inMyFrames = (id: ItemId): boolean => Object.hasOwn(doc.unplaced, id) && doc.unplaced[id]?.type === 'frame' && doc.items[id] === undefined;
  return (
    removed.size === removals.length &&
    moved.size === moves.length &&
    hung.size === fromMyFrames.length &&
    added.size === additions.length &&
    removals.every((id) => fillRemoves(doc, id)) &&
    moves.every(({ id }) => !removed.has(id) && fillMustUse(doc, id)) &&
    fromMyFrames.every(({ id }) => inMyFrames(id)) &&
    additions.every((item) => doc.items[item.id] === undefined && !Object.hasOwn(doc.unplaced, item.id) && !hung.has(item.id))
  );
}

/**
 * What to tell the person when the fill would take the wall past its piece limit (counting the
 * frames it removes; frames it hangs from My frames counted already and still do), or null when it fits. `applyFill` refuses with `'limit'` exactly when this is a sentence.
 */
export function fillGrowthProblem(doc: WallDoc, application: FillApplication): string | null {
  const items: Record<string, unknown> = { ...doc.items };
  for (const id of application.removals) delete items[id];
  for (const item of application.additions) items[item.id] = item;
  const unplaced: Record<string, unknown> = { ...doc.unplaced };
  for (const { id } of application.fromMyFrames) {
    items[id] = unplaced[id];
    delete unplaced[id];
  }
  return growthProblem(doc, { ...doc, items, unplaced });
}

/**
 * The outcome of `applyFill`: the ids added, in order; or nothing committed because the wall
 * changed since the fill was worked out (`'changed'`: run it again) or the result would hold
 * more pieces than a wall may (`'limit'`: `fillGrowthProblem` says why).
 */
export type FillApplied = { readonly ok: true; readonly added: ItemId[] } | { readonly ok: false; readonly reason: 'limit' | 'changed' };

/**
 * Puts the fill on the wall as one undo step under `label`: removals (with everything that
 * refers to them), moves, the frames from My frames (out of `unplaced` and `unplacedOrder`, onto
 * the wall with their ids and everything else they had but a group, a shelf or a lock, at the front of the z-order as an added
 * piece goes), then the additions in front of them, and the shelf rule applied. All or nothing. (The brief had `ItemId[] | null`; a refusal now says which kind.)
 *
 * `arrangedIn`: for a whole-wall fill, the wall's layout the fill was made in. It is kept as the wall's `zone.lastMode`, so
 * Arrange's Shuffle follows on from the fill (rearranging its pieces) rather than asking for an Arrange first.
 */
export function applyFill(store: DocStore, application: FillApplication, label: string, arrangedIn?: LayoutMode): FillApplied {
  const { doc, revision } = store.getState();
  if (doc.id !== application.wallId || revision !== application.revision || !stillHolds(doc, application)) return { ok: false, reason: 'changed' };
  if (fillGrowthProblem(doc, application) !== null) return { ok: false, reason: 'limit' };
  const { removals, moves, fromMyFrames, additions } = application;
  store.getState().commit(label, (draft) => {
    for (const id of removals) removeItemFromDraft(draft, id);
    for (const { id, x, y } of moves) {
      const item = draft.items[id];
      if (item === undefined) continue;
      item.rect.x = x;
      item.rect.y = y;
    }
    for (const { id, x, y } of fromMyFrames) {
      const kept = Object.hasOwn(doc.unplaced, id) ? doc.unplaced[id] : undefined;
      if (kept === undefined || draft.unplaced[id] === undefined) continue;
      delete draft.unplaced[id];
      draft.unplacedOrder = draft.unplacedOrder.filter((other) => other !== id);
      // It arrives on its own (`asUnplaced`: in no group, on no shelf, not locked), whatever a saved file left on it.
      const loose = asUnplaced(kept);
      draft.items[id] = castDraft({ ...loose, rect: { ...loose.rect, x, y } });
      draft.itemOrder.push(id);
    }
    for (const item of additions) {
      draft.items[item.id] = castDraft(item);
      draft.itemOrder.push(item.id);
    }
    // The fill is the wall's layout now: the next plain Arrange is its pool's first, not a seed left from before.
    if (arrangedIn !== undefined) {
      draft.zone.lastMode = arrangedIn;
      draft.zone.seed = 0;
    }
    settleDraft(draft);
  });
  return { ok: true, added: additions.map((item) => item.id) };
}

/** The undo step's name: `Fill the wall with 14 frames`, `Fill Above the sofa with 1 frame`; `with 14 pieces` when not all of them are frames. */
export function fillCommitLabel(added: number, areaName?: string, frames = true): string {
  return `Fill ${areaName ?? 'the wall'} with ${added} ${frames ? (added === 1 ? 'frame' : 'frames') : added === 1 ? 'piece' : 'pieces'}`;
}
