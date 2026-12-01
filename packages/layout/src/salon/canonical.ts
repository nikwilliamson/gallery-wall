/**
 * When are two layouts "the same"? Shuffle must show a different picture each
 * time, so the pool needs an answer, in two strengths.
 *
 * `canonicalKey` is the exact one: two layouts get the same key when one can
 * be turned into the other by sliding the whole cluster, mirroring it left to
 * right or top to bottom (or both), or swapping frames of the same size.
 * Positions are taken relative to the cluster's bounding box, each frame is
 * written as "x,y,w,h" with no id, the frames are sorted, and the smallest of
 * the four mirrored spellings is the key.
 *
 * `similarity` is the loose one, for near twins that differ by one nudged
 * frame: line the two bounding boxes up center on center, try the four
 * mirrorings, and take the largest share of frame area whose frame has a
 * same-size frame within a tolerance of the same spot in the other layout.
 * Swapping two frames of different sizes moves both, so a layout that differs
 * only in where its big frames are scores low, as it should.
 */
import { boundsOf, right, top, type Box } from './box';

const FLIPS: ReadonlyArray<readonly [boolean, boolean]> = [
  [false, false],
  [false, true],
  [true, false],
  [true, true],
];

export function canonicalKey(frames: readonly Box[]): string {
  const bb = boundsOf(frames);
  if (bb === null) return '';
  const keys = FLIPS.map(([flipX, flipY]) =>
    frames
      .map((b) => {
        const x = flipX ? right(bb) - right(b) : b.x - bb.x;
        const y = flipY ? top(bb) - top(b) : b.y - bb.y;
        return `${x},${y},${b.w},${b.h}`;
      })
      .sort()
      .join(';'),
  );
  return keys.sort()[0]!;
}

/** How alike two layouts look, 0..1. `tolerance` is how far a frame's center may be from its twin's. */
export function similarity(a: readonly Box[], b: readonly Box[], tolerance: number): number {
  const ba = boundsOf(a);
  const bb = boundsOf(b);
  if (ba === null || bb === null) return 0;
  let total = 0;
  for (const r of a) total += r.w * r.h;
  if (total === 0) return 1;
  let best = 0;
  for (const [flipX, flipY] of FLIPS) {
    let stay = 0;
    for (const r of a) {
      // r's center relative to a's bounding-box center, mirrored, then moved onto b's.
      const cx = (flipX ? -1 : 1) * (r.x + r.w / 2 - (ba.x + ba.w / 2)) + bb.x + bb.w / 2;
      const cy = (flipY ? -1 : 1) * (r.y + r.h / 2 - (ba.y + ba.h / 2)) + bb.y + bb.h / 2;
      const twin = b.some(
        (s) =>
          s.w === r.w &&
          s.h === r.h &&
          Math.abs(s.x + s.w / 2 - cx) <= tolerance &&
          Math.abs(s.y + s.h / 2 - cy) <= tolerance,
      );
      if (twin) stay += r.w * r.h;
    }
    best = Math.max(best, stay / total);
  }
  return best;
}
