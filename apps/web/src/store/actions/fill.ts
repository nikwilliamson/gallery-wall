/**
 * Putting a fill on the wall. The engine's result (sizes and positions) and the products
 * matched to its additions (`doc/fillMatch.ts`) become one `FillApplication`: the frames to
 * take off, the owned frames to move, and the new product frames. `applyFill` lands it as
 * ONE commit, so one Undo takes the whole fill back (removed frames return with their ids,
 * z-order and references) and one Redo puts it on again.
 *
 * All or nothing. What a fill may do to the wall is decided in `doc/toFillRequest.ts`;
 * `applyFill` checks it again against the wall as it is when the fill lands, and commits
 * nothing when the wall has changed since the fill was worked out (another wall, or any
 * edit since: `revision`), or when any part of it no longer holds (a removal now locked,
 * owned, marked "already on the wall", grouped or on a shelf; a move whose frame is no
 * longer one a fill must use; an addition whose id is in use; an id that no longer exists).
 */
import { sx } from '@salon/geometry';
import type { FillSuccess } from '@salon/layout';
import { castDraft } from 'immer';
import type { ProductMatch } from '../../doc/fillMatch';
import { growthProblem } from '../../doc/limits';
import { productFrameItem } from '../../doc/product';
import { fillMustUse, fillRemoves, type BuiltFillRequest } from '../../doc/toFillRequest';
import type { FrameItem, ItemId, Sx, WallDoc } from '../../doc/types';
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
  /** The new frames, in the engine's order (reading order within each space). */
  readonly additions: readonly FrameItem[];
}

/**
 * The fill as edits to `doc` (the wall the request was built from, at the doc store's
 * `revision`). Each addition becomes the product frame matched to it, at the engine's corner,
 * landscape when it hangs wider than tall (the mat turned with it), labelled with the next
 * free numbers in the additions' order. Numbers are counted against the wall before anything
 * is removed, so a new frame never takes the label of one the fill took off. Throws when an
 * addition has no match: the caller matches every addition first (`matchProducts`) and shows
 * its failure instead.
 *
 * The brief's signature had no `revision`: the doc does not carry one (the store does), so the
 * caller passes it.
 */
export function fillApplication(doc: WallDoc, built: BuiltFillRequest, result: FillSuccess, matches: readonly ProductMatch[], revision: number): FillApplication {
  const mustUse = new Set<string>(built.request.mustUse.map((f) => f.id));
  const moves = result.placements.flatMap((p) => {
    const item = doc.items[p.id as ItemId];
    if (item === undefined || !mustUse.has(p.id) || (item.rect.x === p.x && item.rect.y === p.y)) return [];
    return [{ id: item.id, x: sx(p.x), y: sx(p.y) }];
  });
  const matchOf = new Map(matches.map((m) => [m.additionId, m.entry]));
  // The wall with each new frame in it as it is made, so the next one takes the next free label.
  const labelled: WallDoc = { ...doc, items: { ...doc.items } };
  const additions = result.additions.map((a) => {
    const entry = matchOf.get(a.id);
    if (entry === undefined) throw new Error(`fill addition ${a.id} has no product`);
    const frame = productFrameItem(labelled, entry, a.w > a.h ? 'landscape' : 'portrait', { x: sx(a.x), y: sx(a.y) });
    labelled.items[frame.id] = frame;
    return frame;
  });
  return { wallId: doc.id, revision, removals: [...built.removals], moves, additions };
}

/** Whether every part of the fill still holds on `doc`: see the module comment. */
function stillHolds(doc: WallDoc, application: FillApplication): boolean {
  const { removals, moves, additions } = application;
  const removed = new Set<string>(removals);
  const moved = new Set<string>(moves.map((m) => m.id));
  const added = new Set<string>(additions.map((a) => a.id));
  return (
    removed.size === removals.length &&
    moved.size === moves.length &&
    added.size === additions.length &&
    removals.every((id) => fillRemoves(doc, id)) &&
    moves.every(({ id }) => !removed.has(id) && fillMustUse(doc, id)) &&
    additions.every((item) => doc.items[item.id] === undefined)
  );
}

/**
 * What to tell the person when the fill would take the wall past its piece limit (counting the
 * frames it removes), or null when it fits. `applyFill` refuses with `'limit'` exactly when this is a sentence.
 */
export function fillGrowthProblem(doc: WallDoc, application: FillApplication): string | null {
  const items: Record<string, unknown> = { ...doc.items };
  for (const id of application.removals) delete items[id];
  for (const item of application.additions) items[item.id] = item;
  return growthProblem(doc, { ...doc, items });
}

/**
 * The outcome of `applyFill`: the ids added, in order; or nothing committed because the wall
 * changed since the fill was worked out (`'changed'`: run it again) or the result would hold
 * more pieces than a wall may (`'limit'`: `fillGrowthProblem` says why).
 */
export type FillApplied = { readonly ok: true; readonly added: ItemId[] } | { readonly ok: false; readonly reason: 'limit' | 'changed' };

/**
 * Puts the fill on the wall as one undo step under `label`: removals (with everything that
 * refers to them), moves, then the additions at the front of the z-order, and the shelf rule
 * applied. All or nothing. (The brief had `ItemId[] | null`; a refusal now says which kind.)
 */
export function applyFill(store: DocStore, application: FillApplication, label: string): FillApplied {
  const { doc, revision } = store.getState();
  if (doc.id !== application.wallId || revision !== application.revision || !stillHolds(doc, application)) return { ok: false, reason: 'changed' };
  if (fillGrowthProblem(doc, application) !== null) return { ok: false, reason: 'limit' };
  const { removals, moves, additions } = application;
  store.getState().commit(label, (draft) => {
    for (const id of removals) removeItemFromDraft(draft, id);
    for (const { id, x, y } of moves) {
      const item = draft.items[id];
      if (item === undefined) continue;
      item.rect.x = x;
      item.rect.y = y;
    }
    for (const item of additions) {
      draft.items[item.id] = castDraft(item);
      draft.itemOrder.push(item.id);
    }
    settleDraft(draft);
  });
  return { ok: true, added: additions.map((item) => item.id) };
}

/** The undo step's name: `Fill the wall with 14 frames`, `Fill Above the sofa with 1 frame`. */
export function fillCommitLabel(added: number, areaName?: string): string {
  return `Fill ${areaName ?? 'the wall'} with ${added} ${added === 1 ? 'frame' : 'frames'}`;
}
