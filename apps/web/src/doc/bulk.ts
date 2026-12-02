/**
 * Editing several pieces at once (SEL-4, FRAME-3): what a selection has in common, and
 * the change to each piece when one shared field is set. Pure TS: the inspector shows
 * `sharedValue`s, and the store applies a `bulkUpdate` as one commit.
 */
import { contentSize, DEFAULT_FLOATER, defaultMat, floaterFits, frameOpening } from './framing';
import { tvWithBezel } from './tv';
import type { CanvasItem, FrameItem, GalleryItem, ItemId, MatSpec, MirrorItem, Sx, TvItem } from './types';

/** What a field shows for a selection: the one value every piece has, or "Mixed". */
export type SharedValue<T> = { readonly kind: 'same'; readonly value: T } | { readonly kind: 'mixed' };

export const MIXED: SharedValue<never> = { kind: 'mixed' };

/**
 * The value every entry of `values` has, or mixed when they differ. `equal` defaults to
 * `Object.is`. No values at all is mixed: there is nothing to show.
 */
export function sharedValue<T>(values: readonly T[], equal: (a: T, b: T) => boolean = Object.is): SharedValue<T> {
  const first = values[0];
  if (first === undefined && values.length === 0) return MIXED;
  return values.every((v) => equal(v, first as T)) ? { kind: 'same', value: first as T } : MIXED;
}

/** The shared value, or `fallback` where the pieces differ. */
export function sharedOr<T, F>(shared: SharedValue<T>, fallback: F): T | F {
  return shared.kind === 'same' ? shared.value : fallback;
}

/** Which bulk fields a selection of gallery items offers. */
export type BulkKind =
  /** Every piece is a frame: moulding, frame colour and the mat. */
  | 'frames'
  /** Every piece is a mirror: frame width and frame colour. */
  | 'mirrors'
  /** Every piece is a canvas: depth and the floater frame. */
  | 'canvases'
  /** Every piece is a TV: bezel and mount. */
  | 'tvs'
  /** Every piece is an object: its depth, the projection from the wall. */
  | 'objects'
  /** Frames and mirrors together: the one field they share, frame colour. */
  | 'framed'
  /** Anything else: no fields in common beyond lock and position. */
  | 'none';

export function bulkKind(items: readonly Pick<GalleryItem, 'type'>[]): BulkKind {
  if (items.length < 2) return 'none';
  const types = new Set(items.map((item) => item.type));
  if (types.size === 1) {
    const only = items[0]?.type;
    return only === 'frame' ? 'frames' : only === 'mirror' ? 'mirrors' : only === 'canvas' ? 'canvases' : only === 'tv' ? 'tvs' : only === 'object' ? 'objects' : 'none';
  }
  return [...types].every((t) => t === 'frame' || t === 'mirror') ? 'framed' : 'none';
}

/** One field set across a selection. */
export type BulkChange =
  /** A frame's moulding, a mirror's frame. */
  | { readonly field: 'frameWidth'; readonly value: Sx }
  | { readonly field: 'frameColor'; readonly value: string }
  /** Mat on: every frame without one gets its default mat. Off: every mat goes. */
  | { readonly field: 'mat'; readonly on: boolean }
  | { readonly field: 'matColor'; readonly value: string }
  /** All three widths of every mat. */
  | { readonly field: 'matWidth'; readonly value: Sx }
  | { readonly field: 'matTop' | 'matSide' | 'matBottom'; readonly value: Sx }
  | { readonly field: 'depth'; readonly value: Sx }
  /** Floater on: every canvas without one gets the default. Off: every floater goes. */
  | { readonly field: 'floater'; readonly on: boolean }
  | { readonly field: 'floaterWidth'; readonly value: Sx }
  | { readonly field: 'floaterColor'; readonly value: string }
  /** A TV's bezel: the screen stays and the outline changes, except on a locked TV, where it is the other way round. */
  | { readonly field: 'bezel'; readonly value: Sx }
  | { readonly field: 'mount'; readonly value: TvItem['mount'] };

export type BulkField = BulkChange['field'];

/** What each field is called in an undo label: "Set frame colour on 5 pieces". */
export const BULK_FIELD_NAMES: Record<BulkField, string> = {
  frameWidth: 'frame width',
  frameColor: 'frame colour',
  mat: 'mat',
  matColor: 'mat colour',
  matWidth: 'mat width',
  matTop: 'mat top',
  matSide: 'mat sides',
  matBottom: 'mat bottom',
  depth: 'depth',
  floater: 'floater frame',
  floaterWidth: 'floater width',
  floaterColor: 'floater colour',
  bezel: 'bezel',
  mount: 'mount',
};

/** The fields of a piece a bulk edit may write. */
export type BulkPatch = Partial<Pick<FrameItem, 'frameWidth' | 'frameColor' | 'mat'>> &
  Partial<Pick<MirrorItem, 'frameWidth' | 'frameColor'>> &
  Partial<Pick<CanvasItem, 'floater' | 'depth'>> &
  Partial<Pick<TvItem, 'bezel' | 'mount' | 'rect' | 'diagonalInches' | 'utility'>>;

export type BulkResult =
  | {
      readonly ok: true;
      /** "Set frame colour on 5 pieces": the pieces the field applies to, changed or not. */
      readonly label: string;
      /** One entry per piece that actually changes. */
      readonly updates: ReadonlyArray<{ readonly id: ItemId; readonly patch: BulkPatch }>;
    }
  | {
      readonly ok: false;
      /** How many pieces the change would leave invalid. */
      readonly broken: number;
      /** A sentence for the user. */
      readonly message: string;
    };

type Outcome = { readonly patch: BulkPatch } | { readonly broken: (one: boolean) => string } | null;

/** Why a piece cannot take a change, as the end of "2 of the 5 frames …". */
const BROKEN = {
  opening: () => 'would be left with no opening',
  glass: () => 'would be left with no glass',
  canvas: () => 'would have no room left inside the floater frame',
  noMat: (one: boolean) => `${one ? 'is' : 'are'} too small to take a mat`,
  noFloater: (one: boolean) => `${one ? 'is' : 'are'} too small to take a floater frame`,
  screen: () => 'would be left with no screen',
} as const;

const sameMat = (a: MatSpec | null, b: MatSpec | null): boolean =>
  a === b || (a !== null && b !== null && a.color === b.color && a.top === b.top && a.side === b.side && a.bottom === b.bottom);

/** What `change` does to one frame: a patch, a reason it cannot be applied, or null when it does not apply or changes nothing. */
function frameOutcome(item: FrameItem, change: BulkChange): Outcome {
  const checked = (patch: BulkPatch): Outcome => (frameOpening({ ...item, ...patch }) === null ? { broken: BROKEN.opening } : { patch });
  const withMat = (next: Partial<MatSpec>): Outcome => {
    if (item.mat === null) return null;
    const mat = { ...item.mat, ...next };
    if (sameMat(mat, item.mat)) return null;
    // A colour never changes whether there is an opening.
    return 'color' in next ? { patch: { mat } } : checked({ mat });
  };
  switch (change.field) {
    case 'frameWidth':
      return change.value === item.frameWidth ? null : checked({ frameWidth: change.value });
    case 'frameColor':
      return change.value === item.frameColor ? null : { patch: { frameColor: change.value } };
    case 'mat': {
      if (!change.on) return item.mat === null ? null : { patch: { mat: null } };
      if (item.mat !== null) return null;
      const mat = defaultMat(contentSize(item.rect, item.rotation), item.frameWidth, item.sizePreset);
      return mat === null ? { broken: BROKEN.noMat } : { patch: { mat } };
    }
    case 'matColor':
      return withMat({ color: change.value });
    case 'matWidth':
      return withMat({ top: change.value, side: change.value, bottom: change.value });
    case 'matTop':
      return withMat({ top: change.value });
    case 'matSide':
      return withMat({ side: change.value });
    case 'matBottom':
      return withMat({ bottom: change.value });
    default:
      return null;
  }
}

function mirrorOutcome(item: MirrorItem, change: BulkChange): Outcome {
  switch (change.field) {
    case 'frameWidth':
      if (change.value === item.frameWidth) return null;
      return 2 * change.value >= Math.min(item.rect.w, item.rect.h) ? { broken: BROKEN.glass } : { patch: { frameWidth: change.value } };
    case 'frameColor':
      return change.value === item.frameColor ? null : { patch: { frameColor: change.value } };
    default:
      return null;
  }
}

function canvasOutcome(item: CanvasItem, change: BulkChange): Outcome {
  const { floater } = item;
  switch (change.field) {
    case 'depth':
      return change.value === item.depth ? null : { patch: { depth: change.value } };
    case 'floater':
      if (!change.on) return floater === null ? null : { patch: { floater: null } };
      if (floater !== null) return null;
      return floaterFits(item.rect, DEFAULT_FLOATER.width) ? { patch: { floater: { ...DEFAULT_FLOATER } } } : { broken: BROKEN.noFloater };
    case 'floaterWidth':
      if (floater === null || floater.width === change.value) return null;
      return floaterFits(item.rect, change.value) ? { patch: { floater: { ...floater, width: change.value } } } : { broken: BROKEN.canvas };
    case 'floaterColor':
      return floater === null || floater.color === change.value ? null : { patch: { floater: { ...floater, color: change.value } } };
    default:
      return null;
  }
}

function tvOutcome(item: TvItem, change: BulkChange): Outcome {
  switch (change.field) {
    case 'bezel': {
      if (change.value === item.bezel) return null;
      const patch = tvWithBezel(item, change.value);
      return patch === null ? { broken: BROKEN.screen } : { patch };
    }
    case 'mount':
      return change.value === item.mount ? null : { patch: { mount: change.value } };
    default:
      return null;
  }
}

function outcome(item: GalleryItem, change: BulkChange): Outcome {
  if (item.type === 'tv') return tvOutcome(item, change);
  if (item.type === 'frame') return frameOutcome(item, change);
  if (item.type === 'mirror') return mirrorOutcome(item, change);
  if (item.type === 'canvas') return canvasOutcome(item, change);
  // An object's one shared field is its depth; nothing can make that invalid (A-24).
  if (item.type === 'object' && change.field === 'depth') return change.value === item.depth ? null : { patch: { depth: change.value } };
  return null;
}

/** True when the field is one this piece has at all (whether or not this edit changes it). */
function applies(item: GalleryItem, field: BulkField): boolean {
  switch (field) {
    case 'frameWidth':
    case 'frameColor':
      return item.type === 'frame' || item.type === 'mirror';
    case 'mat':
      return item.type === 'frame';
    case 'matColor':
    case 'matWidth':
    case 'matTop':
    case 'matSide':
    case 'matBottom':
      return item.type === 'frame' && item.mat !== null;
    case 'depth':
      return item.type === 'canvas' || item.type === 'object';
    case 'floater':
      return item.type === 'canvas';
    case 'floaterWidth':
    case 'floaterColor':
      return item.type === 'canvas' && item.floater !== null;
    case 'bezel':
    case 'mount':
      return item.type === 'tv';
  }
}

const TYPE_PLURALS = { frame: 'frames', mirror: 'mirrors', canvas: 'canvases', tv: 'TVs', object: 'objects' } as const;

/**
 * The change to each of `items` when `change` is applied to the whole selection.
 *
 * The value goes to every piece that has the field: a mat colour to every frame with a
 * mat, a frame colour to every frame and mirror. Fields the edit does not name are left
 * exactly as they are, mixed or not. Locked pieces are edited like any other: a lock pins
 * position and size, not style (LOCK-1).
 *
 * All or nothing: if the value would leave even one piece invalid (a mat too wide for the
 * smallest frame, a frame with no glass left), nothing is changed and the result says how
 * many pieces it would break.
 */
export function bulkUpdate(items: readonly GalleryItem[], change: BulkChange): BulkResult {
  const targets = items.filter((item) => applies(item, change.field));
  const updates: Array<{ id: ItemId; patch: BulkPatch }> = [];
  const broken: Array<{ item: GalleryItem; why: (one: boolean) => string }> = [];
  for (const item of targets) {
    const result = outcome(item, change);
    if (result === null) continue;
    if ('broken' in result) broken.push({ item, why: result.broken });
    else updates.push({ id: item.id, patch: result.patch });
  }
  const first = broken[0];
  if (first !== undefined) {
    const type = first.item.type;
    const plural = type === 'shelf' ? 'pieces' : TYPE_PLURALS[type];
    const kinds = new Set(targets.map((item) => item.type)).size === 1 ? plural : 'pieces';
    // Pieces of different kinds can fail for different reasons: then no one reason is given.
    const why = broken.every((b) => b.why === first.why) ? first.why(broken.length === 1) : 'cannot take that value';
    return {
      ok: false,
      broken: broken.length,
      message: `Not applied: ${broken.length} of the ${targets.length} ${kinds} ${why}`,
    };
  }
  // On frames alone the frame's width is the moulding, as the inspector calls it.
  const name = change.field === 'frameWidth' && targets.every((item) => item.type === 'frame') ? 'moulding' : BULK_FIELD_NAMES[change.field];
  return { ok: true, label: `Set ${name} on ${targets.length} pieces`, updates };
}
