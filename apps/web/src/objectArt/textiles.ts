import type { ArtPart, ObjectArtSet } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** A wooden hanging dowel across the full width at the top. */
function dowel(w: number, h = 1.2, fill: `#${string}` = '#a0703f'): ArtPart[] {
  return [
    { type: 'rect', x: 0, y: 0, w, h, rx: h / 2, fill },
    { type: 'line', x1: h / 2, y1: h * 0.32, x2: w - h / 2, y2: h * 0.32, stroke: '#ffffff', strokeWidth: h * 0.12, opacity: 0.25 },
  ];
}

/** Evenly spaced vertical fringe strands from `y0` down to `yEnd(x)`. */
function fringe(x0: number, x1: number, step: number, y0: number, yEnd: (x: number) => number, stroke: `#${string}`, strokeWidth = 0.25): ArtPart[] {
  const n = Math.round((x1 - x0) / step);
  return Array.from({ length: n + 1 }, (_, k) => {
    const x = r2(x0 + k * step);
    return { type: 'line', x1: x, y1: y0, x2: x, y2: r2(yEnd(x)), stroke, strokeWidth } as const;
  });
}

/** A zigzag polyline across [x0, x1] between y and y + amp. */
function zigzag(x0: number, x1: number, y: number, amp: number, teeth: number): string {
  const step = (x1 - x0) / teeth;
  let d = `M${x0},${y + amp}`;
  for (let k = 0; k < teeth; k++) d += ` L${r2(x0 + (k + 0.5) * step)},${y} L${r2(x0 + (k + 1) * step)},${y + amp}`;
  return d;
}

/** A tufted wool shag edge from (xFrom, yTop) to (xTo, yTop), tufts hanging down to yBottom. */
function shag(xFrom: number, xTo: number, yTop: number, yBottom: number, tufts: number): string {
  const step = (xTo - xFrom) / tufts;
  return Array.from({ length: tufts }, (_, k) => {
    const x = xFrom + k * step;
    const low = k % 2 ? yBottom : yBottom - 0.5;
    return `Q${r2(x + step * 0.15)},${r2(low)} ${r2(x + step * 0.5)},${r2(low)} Q${r2(x + step * 0.85)},${r2(low)} ${r2(x + step)},${yTop}`;
  }).join(' ');
}

/** Single-stroke capitals in a unit box, for felt lettering. */
const LETTERS: Readonly<Record<string, readonly (readonly (readonly [number, number])[])[]>> = {
  C: [[[1, 0.15], [0.75, 0], [0.25, 0], [0, 0.25], [0, 0.75], [0.25, 1], [0.75, 1], [1, 0.85]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.22, 0.62], [0.78, 0.62]]],
  M: [[[0, 1], [0, 0], [0.5, 0.6], [1, 0], [1, 1]]],
  P: [[[0, 1], [0, 0], [0.75, 0], [1, 0.25], [0.75, 0.5], [0, 0.5]]],
  S: [[[1, 0.1], [0.7, 0], [0.25, 0], [0, 0.25], [0.25, 0.5], [0.75, 0.5], [1, 0.75], [0.75, 1], [0.25, 1], [0, 0.9]]],
};

/** White felt capitals along a right-pointing 24 x 9 pennant, shrinking toward the tip. */
function pennantLetters(word: string): ArtPart[] {
  let x = 3.6;
  return [...word].map((ch) => {
    const h = (0.48 * 9 * (24 - x - 0.6)) / 24;
    const w = h * 0.62;
    const d = (LETTERS[ch] ?? []).map((line) => line.map(([u, v], i) => `${i ? 'L' : 'M'}${r2(x + u * w)},${r2(4.5 - h / 2 + v * h)}`).join(' ')).join(' ');
    x += w + h * 0.38;
    return { type: 'path', d, fill: 'none', stroke: '#f6f5f1', strokeWidth: r2(Math.max(0.22, h * 0.14)) } as const;
  });
}

const CREAM = '#efe5cf';

export const ART: ObjectArtSet = {
  // Boho macramé: cotton cords looped over a wooden dowel, rows of square knots in a big diamond, a long V-cut fringe.
  'textile-macrame-24x36': {
    w: 24,
    h: 36,
    parts: [
      { type: 'path', d: 'M2.4,0.9 L21.6,0.9 L21.6,20.5 L12,36 L2.4,20.5 Z', fill: 'body' },
      ...Array.from({ length: 13 }, (_, k) => {
        const x = r2(3 + k * 1.5);
        return { type: 'line', x1: x, y1: 1.2, x2: x, y2: 20.5, stroke: '#c9b27a', strokeWidth: 0.55 } as const;
      }),
      ...Array.from({ length: 13 }, (_, k) => ({ type: 'ellipse', cx: r2(3 + k * 1.5), cy: 1.7, rx: 0.62, ry: 0.55, fill: 'body' }) as const),
      ...Array.from({ length: 6 }, (_, k) => ({ type: 'ellipse', cx: r2(3.75 + k * 3), cy: 4.6, rx: 1.05, ry: 0.7, fill: 'body' }) as const),
      ...Array.from({ length: 5 }, (_, k) => ({ type: 'ellipse', cx: r2(5.25 + k * 3), cy: 6.4, rx: 1.05, ry: 0.7, fill: 'body' }) as const),
      { type: 'path', d: 'M12,7.6 L19.2,13.8 L12,20 L4.8,13.8 Z', fill: 'none', stroke: CREAM, strokeWidth: 1.2 },
      { type: 'path', d: 'M12,10.4 L15.9,13.8 L12,17.2 L8.1,13.8 Z', fill: 'none', stroke: 'body', strokeWidth: 0.9 },
      { type: 'ellipse', cx: 12, cy: 13.8, rx: 1.1, ry: 1.1, fill: CREAM },
      ...[
        [8.4, 10.7],
        [15.6, 10.7],
        [8.4, 16.9],
        [15.6, 16.9],
      ].map(([cx, cy]) => ({ type: 'ellipse', cx: cx!, cy: cy!, rx: 0.8, ry: 0.65, fill: '#e2d2a6' }) as const),
      { type: 'rect', x: 2.4, y: 20.2, w: 19.2, h: 1.3, rx: 0.6, fill: '#c9b27a' },
      ...fringe(3, 21, 0.75, 21.5, (x) => 36 - Math.abs(x - 12) * (15.4 / 9.6) - 0.15, '#d8c38a', 0.42),
      ...fringe(3.375, 20.625, 0.75, 21.5, (x) => 36 - Math.abs(x - 12) * (15.4 / 9.6) - 0.4, '#c4ad72', 0.3),
      ...dowel(24, 1.0),
    ],
  },

  // Flat-woven boho tapestry on a dowel: cream ground, rust and teal bands, a mustard arch, a sawtooth row, long fringe.
  'textile-woven-tapestry-36x48': {
    w: 36,
    h: 48,
    parts: [
      { type: 'rect', x: 1.2, y: 1, w: 33.6, h: 40.6, fill: 'body' },
      { type: 'path', d: 'M1.2,4 Q5.4,2.6 9.6,4 T18,4 T26.4,4 T34.8,4 L34.8,8.2 Q30.6,9.6 26.4,8.2 T18,8.2 T9.6,8.2 T1.2,8.2 Z', fill: '#b8613a' },
      ...Array.from({ length: 4 }, (_, k) => ({ type: 'line', x1: 1.6, y1: 10 + k * 0.9, x2: 34.4, y2: 10 + k * 0.9, stroke: '#d9cdb0', strokeWidth: 0.3 }) as const),
      { type: 'path', d: 'M8,25 A10,10 0 0 1 28,25 Z', fill: '#d9a441' },
      { type: 'path', d: 'M12.5,25 A5.5,5.5 0 0 1 23.5,25 Z', fill: '#b8613a' },
      { type: 'rect', x: 1.2, y: 25, w: 33.6, h: 3.6, fill: '#3f7f7a' },
      ...Array.from({ length: 16 }, (_, k) => ({ type: 'circle', cx: r2(2.25 + k * 2.1), cy: 30, r: 0.55, fill: '#d8c38a' }) as const),
      { type: 'path', d: `${zigzag(1.2, 34.8, 31.4, 3.2, 8)} L34.8,34.6 L1.2,34.6 Z`, fill: '#3a3a3a' },
      { type: 'rect', x: 1.2, y: 35.8, w: 33.6, h: 3.4, fill: '#d99a8a' },
      ...Array.from({ length: 3 }, (_, k) => ({ type: 'line', x1: 1.6, y1: 40 + k * 0.6, x2: 34.4, y2: 40 + k * 0.6, stroke: '#d9cdb0', strokeWidth: 0.25 }) as const),
      ...fringe(1.8, 34.2, 0.9, 41.6, (x) => (Math.round(x / 0.9) % 2 ? 48 : 47.2), '#e3d6b6', 0.4),
      ...Array.from({ length: 12 }, (_, k) => ({ type: 'line', x1: r2(3 + k * 2.73), y1: 1.2, x2: r2(3 + k * 2.73), y2: 0.6, stroke: '#d9cdb0', strokeWidth: 0.6 }) as const),
      ...dowel(36, 1.3),
    ],
  },

  // West African bògòlanfini mudcloth: black ground, hand-painted cream rows of dashes, zigzags, dots and crosses in a grid.
  'textile-mudcloth-36x60': {
    w: 36,
    h: 60,
    parts: [
      { type: 'rect', x: 0.6, y: 1, w: 34.8, h: 59, fill: 'body' },
      { type: 'rect', x: 1.6, y: 2.6, w: 32.8, h: 56.2, fill: 'none', stroke: CREAM, strokeWidth: 0.45 },
      ...Array.from({ length: 8 }, (_, row) => {
        const y = 3.6 + row * 6.9;
        const parts: ArtPart[] = [{ type: 'line', x1: 1.6, y1: r2(y + 6.4), x2: 34.4, y2: r2(y + 6.4), stroke: CREAM, strokeWidth: 0.35 }];
        switch (row % 4) {
          case 0:
            for (let k = 0; k < 15; k++) parts.push({ type: 'line', x1: r2(3 + k * 2.15), y1: r2(y + 1.4), x2: r2(3 + k * 2.15), y2: r2(y + 4.6), stroke: CREAM, strokeWidth: 0.5 });
            break;
          case 1:
            parts.push({ type: 'path', d: zigzag(2.4, 33.6, y + 1.4, 3.4, 9), fill: 'none', stroke: CREAM, strokeWidth: 0.5 });
            for (let k = 0; k < 9; k++) parts.push({ type: 'circle', cx: r2(2.4 + (k + 0.5) * (31.2 / 9)), cy: r2(y + 4.1), r: 0.38, fill: CREAM });
            break;
          case 2:
            for (let k = 0; k < 8; k++) {
              const cx = 3.7 + k * 4.08;
              parts.push(
                { type: 'line', x1: r2(cx - 1.4), y1: r2(y + 1.6), x2: r2(cx + 1.4), y2: r2(y + 4.4), stroke: CREAM, strokeWidth: 0.45 },
                { type: 'line', x1: r2(cx + 1.4), y1: r2(y + 1.6), x2: r2(cx - 1.4), y2: r2(y + 4.4), stroke: CREAM, strokeWidth: 0.45 },
              );
            }
            break;
          default:
            for (let k = 0; k < 7; k++) {
              const cx = 4.5 + k * 4.5;
              parts.push({ type: 'path', d: `M${r2(cx)},${r2(y + 1)} L${r2(cx + 1.9)},${r2(y + 3)} L${r2(cx)},${r2(y + 5)} L${r2(cx - 1.9)},${r2(y + 3)} Z`, fill: 'none', stroke: CREAM, strokeWidth: 0.4 });
              parts.push({ type: 'circle', cx: r2(cx), cy: r2(y + 3), r: 0.45, fill: CREAM });
            }
        }
        return parts;
      }).flat(),
      ...dowel(36, 1.4, '#7a5232'),
    ],
  },

  // Uzbek suzani: cream cotton embroidered with big red sun medallions ringed in petals, green vines, a red floral border.
  'textile-suzani-48x60': {
    w: 48,
    h: 60,
    parts: [
      { type: 'rect', x: 0.6, y: 1.2, w: 46.8, h: 58.8, fill: '#efe5cf' },
      { type: 'rect', x: 2.2, y: 2.8, w: 43.6, h: 55.6, fill: 'none', stroke: '#b8423a', strokeWidth: 2.4 },
      ...Array.from({ length: 22 }, (_, k) => ({ type: 'circle', cx: r2(3.4 + k * 1.97), cy: 2.8, r: 0.5, fill: '#d9a441' }) as const),
      ...Array.from({ length: 22 }, (_, k) => ({ type: 'circle', cx: r2(3.4 + k * 1.97), cy: 58.4, r: 0.5, fill: '#d9a441' }) as const),
      ...Array.from({ length: 27 }, (_, k) => ({ type: 'circle', cx: 2.2, cy: r2(4.6 + k * 2.0), r: 0.5, fill: '#d9a441' }) as const),
      ...Array.from({ length: 27 }, (_, k) => ({ type: 'circle', cx: 45.8, cy: r2(4.6 + k * 2.0), r: 0.5, fill: '#d9a441' }) as const),
      { type: 'path', d: 'M24,6 C18,12 30,18 24,24 C18,30 30,36 24,42 C18,48 30,52 24,56', fill: 'none', stroke: '#5a8f5a', strokeWidth: 0.6 },
      { type: 'path', d: 'M8,23 C12,21 12,25 16,23 M32,23 C36,21 36,25 40,23 M8,39 C12,37 12,41 16,39 M32,39 C36,37 36,41 40,39', fill: 'none', stroke: '#5a8f5a', strokeWidth: 0.6 },
      ...[15, 31, 47]
        .flatMap((cy) => [14, 34].map((cx) => [cx, cy] as const))
        .flatMap(([cx, cy]): ArtPart[] => [
          ...Array.from({ length: 10 }, (_, k) => {
            const a = (k * Math.PI) / 5;
            return { type: 'circle', cx: r2(cx + 7 * Math.cos(a)), cy: r2(cy + 7 * Math.sin(a)), r: 1.25, fill: k % 2 ? '#3f6ea8' : '#5a8f5a' } as const;
          }),
          { type: 'circle', cx, cy, r: 5.6, fill: '#b8423a' },
          { type: 'circle', cx, cy, r: 4.1, fill: '#e07a4f' },
          { type: 'circle', cx, cy, r: 3.0, fill: '#8e2d2a' },
          { type: 'circle', cx, cy, r: 1.3, fill: '#d9a441' },
        ]),
      ...[23, 39].map((cy) => ({ type: 'circle', cx: 24, cy, r: 2.2, fill: '#d98a9a' }) as const),
      ...[23, 39].map((cy) => ({ type: 'circle', cx: 24, cy, r: 0.9, fill: '#8e2d2a' }) as const),
      ...dowel(48, 1.6),
    ],
  },

  // 1960s Scandinavian rya rug-hanging: deep shaggy wool pile in warm orange, a mustard sun over red and brown hills.
  'textile-rya-30x40': {
    w: 30,
    h: 40,
    parts: [
      { type: 'path', d: `M1,1 L29,1 L29,37.6 ${shag(29, 1, 37.6, 40, 15)} Z`, fill: '#c4632f' },
      { type: 'circle', cx: 19, cy: 13, r: 6.5, fill: '#d9a441' },
      { type: 'circle', cx: 19, cy: 13, r: 3.6, fill: '#e8c46a' },
      { type: 'path', d: 'M1,24 C7,17 13,18 17,23 C21,19 26,18 29,21 L29,29 L1,29 Z', fill: '#b8423a' },
      { type: 'path', d: 'M1,30 C6,25 11,25 15,29 C19,26 25,25 29,28 L29,37.6 L1,37.6 Z', fill: '#6b3e26' },
      { type: 'path', d: `M1,35 C8,32 18,32 29,35 L29,37.6 ${shag(29, 1, 37.6, 40, 15)} Z`, fill: '#7d8a3a' },
      ...Array.from({ length: 70 }, (_, k) => {
        const x = 2 + ((k * 7.3) % 26);
        const y = 2.4 + ((k * 4.7) % 34);
        const dx = ((k * 13) % 5) / 10 - 0.2;
        return { type: 'line', x1: r2(x), y1: r2(y), x2: r2(x + dx), y2: r2(y + 1.3), stroke: k % 3 ? '#3a2416' : '#ffffff', strokeWidth: 0.22, opacity: 0.22 } as const;
      }),
      ...dowel(30, 1.2, '#5c3d2a'),
    ],
  },

  // Japanese noren: an unbleached linen panel split up from the hem into two curtains, a rod through the top sleeve, a grey ensō.
  'textile-linen-noren-34x60': {
    w: 34,
    h: 60,
    parts: [
      { type: 'path', d: 'M0.6,0.4 L33.4,0.4 L33.4,60 L17.25,60 L17.25,20 L16.75,20 L16.75,60 L0.6,60 Z', fill: 'body' },
      { type: 'rect', x: 0.6, y: 0.4, w: 32.8, h: 4, fill: '#e3d7bc' },
      { type: 'line', x1: 0.9, y1: 4.4, x2: 33.1, y2: 4.4, stroke: '#cbbd9d', strokeWidth: 0.2 },
      { type: 'line', x1: 17, y1: 4.6, x2: 17, y2: 20, stroke: '#cbbd9d', strokeWidth: 0.2 },
      { type: 'line', x1: 0.9, y1: 58.4, x2: 16.5, y2: 58.4, stroke: '#cbbd9d', strokeWidth: 0.2 },
      { type: 'line', x1: 17.5, y1: 58.4, x2: 33.1, y2: 58.4, stroke: '#cbbd9d', strokeWidth: 0.2 },
      { type: 'path', d: 'M20.5,26.2 A7,7 0 1 0 23.6,30.5', fill: 'none', stroke: '#5f5d58', strokeWidth: 1.3 },
      { type: 'path', d: 'M22.4,27.3 A7,7 0 0 1 23.9,29.6', fill: 'none', stroke: '#5f5d58', strokeWidth: 0.6, opacity: 0.7 },
      { type: 'rect', x: 0, y: 0, w: 34, h: 1.3, rx: 0.65, fill: '#5c3d2a' },
      { type: 'line', x1: 0.7, y1: 0.4, x2: 33.3, y2: 0.4, stroke: '#ffffff', strokeWidth: 0.15, opacity: 0.25 },
    ],
  },

  // Vintage felt pennant: a long red felt triangle pointing right, a white felt strip at the hoist, white block lettering.
  'textile-felt-pennant-9x24': {
    w: 24,
    h: 9,
    parts: [
      { type: 'path', d: 'M0,0 L24,4.5 L0,9 Z', fill: 'body' },
      { type: 'rect', x: 0, y: 0, w: 2.4, h: 9, fill: '#f6f5f1' },
      ...pennantLetters('CHAMPS'),
      ...[1.4, 4.5, 7.6].map((cy) => ({ type: 'circle', cx: 1.2, cy, r: 0.32, fill: '#b9b4a6' }) as const),
    ],
  },
};
