/**
 * The scale cue (WALL-6): a 6' person or a sofa standing on the floor in front of the wall,
 * so it is plain at a glance how big the art is. Pure geometry, no DOM. A cue is only a
 * picture: it is not in the document, is never selected and nothing collides with it.
 *
 * Everything here is in wall units (sixteenths of an inch). A cue's shapes are given in its
 * own box: x from the box's left edge, y up from the floor.
 */

export type ScaleCueKind = 'person' | 'sofa';

export const SCALE_CUE_KINDS: readonly ScaleCueKind[] = ['person', 'sofa'];

const IN = 16;

/** The box each cue fills: a person 6' (72") tall, a sofa 84" wide and 34" high. */
export const SCALE_CUE_SIZE: Record<ScaleCueKind, { readonly w: number; readonly h: number }> = {
  person: { w: 22 * IN, h: 72 * IN },
  sofa: { w: 84 * IN, h: 34 * IN },
};

export const SCALE_CUE_NAMES: Record<ScaleCueKind, string> = {
  person: "Person, 6' tall",
  sofa: 'Sofa, 84" wide',
};

export type CueShape =
  | { readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly r: number }
  | { readonly kind: 'ellipse'; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number };

/** A rectangle given in inches: left, bottom, width, height and corner radius. */
const box = (x: number, y: number, w: number, h: number, r = 0): CueShape => ({ kind: 'rect', x: x * IN, y: y * IN, w: w * IN, h: h * IN, r: r * IN });

/** A standing figure as a pictogram: head, torso, two arms, two legs. Drawn in one flat colour, the parts read as one silhouette. */
const PERSON: readonly CueShape[] = [
  { kind: 'ellipse', cx: 11 * IN, cy: 67.25 * IN, rx: 3.75 * IN, ry: 4.75 * IN },
  // Neck, then shoulders to hips.
  box(9.5, 59.5, 3, 4),
  box(4.5, 33, 13, 28, 3),
  // Arms, hanging a little clear of the torso.
  box(0, 30, 3.25, 30.5, 1.6),
  box(18.75, 30, 3.25, 30.5, 1.6),
  // Legs, down to the floor.
  box(5, 0, 5.5, 35, 2),
  box(11.5, 0, 5.5, 35, 2),
];

/** A three-seat sofa seen from the front, back to front: the back, the base, the seat cushions, the arms, the feet. */
const SOFA: readonly CueShape[] = [
  box(5, 13, 74, 21, 3),
  box(6, 3, 72, 7, 1),
  box(8, 9, 34, 8, 2),
  box(42, 9, 34, 8, 2),
  box(0, 3, 9, 22, 3),
  box(75, 3, 9, 22, 3),
  box(7, 0, 2.5, 3),
  box(74.5, 0, 2.5, 3),
];

const SHAPES: Record<ScaleCueKind, readonly CueShape[]> = { person: PERSON, sofa: SOFA };

/** The cue's shapes, back to front, in its own box. */
export function cueShapes(kind: ScaleCueKind): readonly CueShape[] {
  return SHAPES[kind];
}

/**
 * Where a cue's left edge may be: anywhere that keeps the whole cue on the wall. On a wall
 * narrower than the cue there is one place for it, centred.
 */
export function clampCueX(kind: ScaleCueKind, x: number, wallWidth: number): number {
  const room = wallWidth - SCALE_CUE_SIZE[kind].w;
  if (room <= 0) return Math.round(room / 2);
  if (!Number.isFinite(x)) return 0;
  return Math.round(Math.min(room, Math.max(0, x)));
}

/** Where a cue stands until it is dragged: the person centred a third of the way along the wall, the sofa in the middle. */
export function defaultCueX(kind: ScaleCueKind, wallWidth: number): number {
  const centre = kind === 'person' ? wallWidth / 3 : wallWidth / 2;
  return clampCueX(kind, centre - SCALE_CUE_SIZE[kind].w / 2, wallWidth);
}

/** The cue's left edge on this wall: where it was dragged to, held on the wall, or its default place. */
export function cueX(kind: ScaleCueKind, stored: number | null, wallWidth: number): number {
  return stored === null ? defaultCueX(kind, wallWidth) : clampCueX(kind, stored, wallWidth);
}
