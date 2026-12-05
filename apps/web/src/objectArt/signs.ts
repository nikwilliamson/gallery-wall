import type { ArtPart, ObjectArtSet } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Map every x,y pair of an absolute M/L/C/Q path through scale-then-offset. */
function fit(d: string, s: number, tx: number, ty: number): string {
  return d.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) => `${r2(Number(x) * s + tx)},${r2(Number(y) * s + ty)}`);
}

/** Single-stroke capitals in a unit box. */
const LETTERS: Readonly<Record<string, readonly (readonly (readonly [number, number])[])[]>> = {
  S: [[[1, 0.1], [0.7, 0], [0.25, 0], [0, 0.25], [0.25, 0.5], [0.75, 0.5], [1, 0.75], [0.75, 1], [0.25, 1], [0, 0.9]]],
  E: [[[1, 0], [0, 0], [0, 1], [1, 1]], [[0, 0.5], [0.75, 0.5]]],
  R: [[[0, 1], [0, 0], [0.75, 0], [1, 0.25], [0.75, 0.5], [0, 0.5]], [[0.5, 0.5], [1, 1]]],
  V: [[[0, 0], [0.5, 1], [1, 0]]],
  I: [[[0.5, 0], [0.5, 1]]],
  C: [[[1, 0.15], [0.75, 0], [0.25, 0], [0, 0.25], [0, 0.75], [0.25, 1], [0.75, 1], [1, 0.85]]],
};

/** A word of white block capitals starting at (x, y), each `w` by `h`, `gap` apart. */
function capitals(word: string, x: number, y: number, h: number, w: number, gap: number, strokeWidth: number): ArtPart[] {
  return [...word].map((ch, k) => {
    const x0 = x + k * (w + gap);
    const d = (LETTERS[ch] ?? []).map((line) => line.map(([u, v], i) => `${i ? 'L' : 'M'}${r2(x0 + u * w)},${r2(y + v * h)}`).join(' ')).join(' ');
    return { type: 'path', d, fill: 'none', stroke: '#f6f5f1', strokeWidth } as const;
  });
}

/** Marquee "A" outline, in an 18 x 24 box inset by `i` on every side. */
function letterA(i: number): { d: string; map: (x: number, y: number) => [number, number] } {
  const sx = (18 - 2 * i) / 18;
  const sy = (24 - 2 * i) / 24;
  const map = (x: number, y: number): [number, number] => [r2(i + x * sx), r2(i + y * sy)];
  const poly = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y], k) => `${k ? 'L' : 'M'}${map(x, y).join(',')}`).join(' ') + ' Z';
  const outer = poly([
    [0, 24],
    [6.3, 0],
    [11.7, 0],
    [18, 24],
    [13.2, 24],
    [12, 18.6],
    [6, 18.6],
    [4.8, 24],
  ]);
  const counter = poly([
    [9, 5.6],
    [10.95, 14],
    [7.05, 14],
  ]);
  return { d: `${outer} ${counter}`, map };
}

const MARQUEE = letterA(0.34);
const BULBS: readonly (readonly [number, number])[] = [
  [2.55, 22.3],
  [4.05, 16.3],
  [5.6, 10.2],
  [7.1, 4.1],
  [9, 2.5],
  [15.45, 22.3],
  [13.95, 16.3],
  [12.4, 10.2],
  [10.9, 4.1],
  [9, 16.3],
];

/** "love" in one continuous cursive neon tube, drawn in a 20 x 10 design box. */
const NEON_WORD =
  'M0.6,8.2 C2.2,6.6 3.8,3 3,1.4 C2.4,0.4 1.4,1.6 1.5,4.4 C1.6,7 2,8.6 3,8.4 C3.8,8.2 4.2,6.6 5.2,6 C6.4,5.4 7.2,6.6 6.9,7.6 C6.6,8.6 5.2,8.9 4.9,7.9 C4.6,6.9 5.6,5.8 6.6,6.1 C7.3,6.3 7.8,6.4 8.4,6 C8.6,7 8.9,8.4 9.7,8.5 C10.5,8.5 11.1,6.8 11.5,5.8 C11.7,6.9 12.6,7.3 13.6,6.9 C14.6,6.5 14.6,5.4 13.8,5.3 C12.8,5.2 12.2,6.6 12.4,7.6 C12.6,8.6 13.8,8.8 15,8.3 C16.4,7.7 17.4,6.6 19.4,6.4';

export const ART: ObjectArtSet = {
  // Vintage porcelain enamel sign: a red steel plate with rounded corners, a white keyline, bold white lettering, chipped corners and grommet holes.
  'sign-enamel-24x12': {
    w: 24,
    h: 12,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 24, h: 12, rx: 0.6, fill: 'body' },
      { type: 'rect', x: 0.9, y: 0.9, w: 22.2, h: 10.2, rx: 0.35, fill: 'none', stroke: '#f6f5f1', strokeWidth: 0.3 },
      { type: 'circle', cx: 4.4, cy: 6, r: 2.6, fill: '#f6f5f1' },
      { type: 'circle', cx: 4.4, cy: 6, r: 1.9, fill: 'body' },
      { type: 'path', d: 'M3.3,7.2 L4.4,4.5 L5.5,7.2 M3.75,6.3 L5.05,6.3', fill: 'none', stroke: '#f6f5f1', strokeWidth: 0.35 },
      ...capitals('SERVICE', 8.4, 2.4, 3.7, 1.45, 0.5, 0.55),
      ...[8.3, 13.1, 17.9].map((x, k) => ({ type: 'rect', x, y: 7.1, w: k === 2 ? 3.5 : 4.2, h: 0.9, rx: 0.1, fill: '#f6f5f1' }) as const),
      { type: 'rect', x: 8.3, y: 8.7, w: 13.1, h: 0.45, rx: 0.1, fill: '#f6f5f1', opacity: 0.85 },
      ...[
        [0.55, 0.55],
        [23.45, 0.55],
        [0.55, 11.45],
        [23.45, 11.45],
      ].map(([cx, cy]) => ({ type: 'circle', cx: cx!, cy: cy!, r: 0.28, fill: '#3a3a3a' }) as const),
      { type: 'path', d: 'M23.95,8.2 C23.4,8.4 23.3,9.2 23.95,9.6 Z', fill: '#2a3140' },
      { type: 'path', d: 'M11.6,11.95 C11.8,11.45 12.5,11.45 12.8,11.95 Z', fill: '#2a3140' },
      { type: 'path', d: 'M0.05,4.6 C0.5,4.8 0.5,5.6 0.05,5.8 Z', fill: '#2a3140' },
    ],
  },

  // Farmhouse painted wood sign: whitewashed plank boards in a dark stained frame, a big black script word and a small line of caps below.
  'sign-wood-farmhouse-36x12': {
    w: 36,
    h: 12,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 36, h: 12, fill: '#3a2a20' },
      { type: 'rect', x: 1, y: 1, w: 34, h: 10, fill: 'body' },
      { type: 'line', x1: 1, y1: 4.33, x2: 35, y2: 4.33, stroke: '#d9d5cb', strokeWidth: 0.12 },
      { type: 'line', x1: 1, y1: 7.67, x2: 35, y2: 7.67, stroke: '#d9d5cb', strokeWidth: 0.12 },
      ...[
        [0.5, 0.5],
        [35.5, 0.5],
        [0.5, 11.5],
        [35.5, 11.5],
      ].map(([cx, cy]) => ({ type: 'circle', cx: cx!, cy: cy!, r: 0.15, fill: '#8a8d91' }) as const),
      { type: 'path', d: fit(NEON_WORD, 1.0, 8, -0.2), fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.42 },
      ...Array.from({ length: 9 }, (_, k) => ({ type: 'rect', x: r2(12.1 + k * 1.35), y: 9.1, w: 0.9, h: 0.9, fill: '#1f1f1f' }) as const),
      { type: 'line', x1: 7, y1: 9.55, x2: 11.2, y2: 9.55, stroke: '#1f1f1f', strokeWidth: 0.12 },
      { type: 'line', x1: 24.9, y1: 9.55, x2: 29, y2: 9.55, stroke: '#1f1f1f', strokeWidth: 0.12 },
    ],
  },

  // Vintage carnival marquee letter "A": a red-painted metal letter with a grey galvanised rim and round bulbs set down its strokes.
  'sign-marquee-letter-18x24': {
    w: 18,
    h: 24,
    parts: [
      { type: 'path', d: MARQUEE.d, evenOdd: true, fill: 'body', stroke: '#8a8d91', strokeWidth: 0.68 },
      { type: 'path', d: MARQUEE.d, evenOdd: true, fill: 'none', stroke: '#6e7175', strokeWidth: 0.12 },
      ...BULBS.flatMap(([x, y]): ArtPart[] => {
        const [cx, cy] = MARQUEE.map(x, y);
        return [
          { type: 'circle', cx, cy, r: 0.95, fill: '#8a8d91' },
          { type: 'circle', cx, cy, r: 0.68, fill: '#fff1cf' },
          { type: 'circle', cx: r2(cx - 0.2), cy: r2(cy - 0.22), r: 0.2, fill: '#ffffff' },
        ];
      }),
      ...[
        [2.3, 19.8],
        [15.7, 19.8],
      ].map(([x, y]) => {
        const [cx, cy] = MARQUEE.map(x!, y!);
        return { type: 'circle', cx, cy, r: 0.18, fill: '#6e7175' } as const;
      }),
    ],
  },

  // Neon script sign: "love" in one red glowing tube, mounted on a clear acrylic backer with four silver standoffs.
  'sign-neon-24x12': {
    w: 24,
    h: 12,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 24, h: 12, rx: 0.8, fill: '#e4edf1', opacity: 0.35 },
      { type: 'path', d: fit(NEON_WORD, 1.0, 2.3, 1.2), fill: 'none', stroke: '#ff4a3d', strokeWidth: 1.3, opacity: 0.25 },
      { type: 'path', d: fit(NEON_WORD, 1.0, 2.3, 1.2), fill: 'none', stroke: 'body', strokeWidth: 0.5 },
      { type: 'path', d: fit(NEON_WORD, 1.0, 2.3, 1.2), fill: 'none', stroke: '#ff8a7a', strokeWidth: 0.24 },
      { type: 'path', d: fit(NEON_WORD, 1.0, 2.3, 1.2), fill: 'none', stroke: '#ffe2dc', strokeWidth: 0.08 },
      { type: 'path', d: 'M4,10.6 C9,10 15,10 20.5,10.6', fill: 'none', stroke: '#ff4a3d', strokeWidth: 0.9, opacity: 0.25 },
      { type: 'path', d: 'M4,10.6 C9,10 15,10 20.5,10.6', fill: 'none', stroke: '#ff8a7a', strokeWidth: 0.24 },
      ...[
        [1, 1],
        [23, 1],
        [1, 11],
        [23, 11],
      ].map(([cx, cy]) => ({ type: 'circle', cx: cx!, cy: cy!, r: 0.4, fill: '#b7babf' }) as const),
    ],
  },
};
