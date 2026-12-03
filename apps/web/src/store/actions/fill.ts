/**
 * Putting a fill on the wall. The engine's result (sizes and positions) and the products
 * matched to its additions (`doc/fillMatch.ts`) become one `FillApplication`: the frames to
 * take off, the owned frames to move, and the new product frames. `applyFill` lands it as
 * ONE commit, so one Undo takes the whole fill back (removed frames return with their ids,
 * z-order and references) and one Redo puts it on again.
 *
 * What a fill may do to the wall is decided in `doc/toFillRequest.ts`; `applyFill` holds to
 * it again against the wall as it is when the fill lands: it never removes a piece that is
 * locked, owned, grouped, on a shelf or not a frame, and never moves one that is locked,
 * grouped, on a shelf or not a frame, whatever it is handed.
 */
import { sx } from '@salon/geometry';
import type { FillSuccess } from '@salon/layout';
import { castDraft } from 'immer';
import type { ProductMatch } from '../../doc/fillMatch';
import { isEffectivelyLocked } from '../../doc/groups';
import { growthProblem } from '../../doc/limits';
import { productFrameItem } from '../../doc/product';
import { fillMayTouch, type BuiltFillRequest } from '../../doc/toFillRequest';
import type { FrameItem, ItemId, Sx, WallDoc } from '../../doc/types';
import type { DocStore } from '../docStore';
import { settleDraft } from './commitDoc';
import { removeItemFromDraft } from './items';

export interface FillApplication {
  /** Frames to take off the wall, back to front. */
  readonly removals: readonly ItemId[];
  /** Owned frames the fill moved: each one's new left/bottom corner. Frames it left where they were are not listed. */
  readonly moves: readonly { readonly id: ItemId; readonly x: Sx; readonly y: Sx }[];
  /** The new frames, in the engine's order (reading order within each space). */
  readonly additions: readonly FrameItem[];
}

/**
 * The fill as edits to `doc` (the wall the request was built from). Each addition becomes the
 * product frame matched to it, at the engine's corner, landscape when it hangs wider than
 * tall (the mat turned with it), labelled with the next free numbers in the additions' order.
 * Numbers are counted against the wall before anything is removed, so a new frame never takes
 * the label of one the fill took off. Throws when an addition has no match: the caller matches
 * every addition first (`matchProducts`) and shows its failure instead.
 */
export function fillApplication(doc: WallDoc, built: BuiltFillRequest, result: FillSuccess, matches: readonly ProductMatch[]): FillApplication {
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
  return { removals: [...built.removals], moves, additions };
}

/** The removals `applyFill` will make on `doc`: frames a fill may touch that are neither locked nor owned. */
function allowedRemovals(doc: WallDoc, ids: readonly ItemId[]): ItemId[] {
  return [...new Set(ids)].filter((id) => fillMayTouch(doc, id) && !isEffectivelyLocked(doc, id) && doc.items[id]?.owned !== true);
}

/** The additions `applyFill` will make on `doc`: those whose id is not in use, once each. */
function freshAdditions(doc: WallDoc, additions: readonly FrameItem[]): FrameItem[] {
  const seen = new Set<string>();
  return additions.filter((item) => {
    if (doc.items[item.id] !== undefined || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/**
 * What to tell the person when the fill would take the wall past its piece limit (counting the
 * frames it removes), or null when it fits. `applyFill` refuses exactly when this is a sentence.
 */
export function fillGrowthProblem(doc: WallDoc, application: FillApplication): string | null {
  const items: Record<string, unknown> = { ...doc.items };
  for (const id of allowedRemovals(doc, application.removals)) delete items[id];
  for (const item of freshAdditions(doc, application.additions)) items[item.id] = item;
  return growthProblem(doc, { ...doc, items });
}

/**
 * Puts the fill on the wall as one undo step under `label`: removals (with everything that
 * refers to them), moves, then the additions at the front of the z-order, and the shelf rule
 * applied. Returns the ids added, in order. Null, and nothing committed, when the result would
 * hold more pieces than a wall may (`fillGrowthProblem` says why).
 */
export function applyFill(store: DocStore, application: FillApplication, label: string): ItemId[] | null {
  const { doc } = store.getState();
  if (fillGrowthProblem(doc, application) !== null) return null;
  const removals = allowedRemovals(doc, application.removals);
  const gone = new Set<string>(removals);
  const moves = application.moves.filter(({ id }) => !gone.has(id) && fillMayTouch(doc, id) && !isEffectivelyLocked(doc, id));
  const additions = freshAdditions(doc, application.additions);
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
  return additions.map((item) => item.id);
}

/** The undo step's name: `Fill the wall with 14 frames`, `Fill Above the sofa with 1 frame`. */
export function fillCommitLabel(added: number, areaName?: string): string {
  return `Fill ${areaName ?? 'the wall'} with ${added} ${added === 1 ? 'frame' : 'frames'}`;
}
