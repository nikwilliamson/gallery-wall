import type { ArtPart, ObjectArtSet } from './types';

type Knot = readonly [y: number, r: number];

/** Half-width of a turned profile at `y`: monotone cubic through the knots, so it never overshoots a knot. */
function profile(knots: readonly Knot[]): (y: number) => number {
  const n = knots.length;
  const d = knots.slice(0, -1).map(([y0, r0], i) => (knots[i + 1]![1] - r0) / (knots[i + 1]![0] - y0));
  const m = knots.map((_, i) => {
    if (i === 0) return d[0]!;
    if (i === n - 1) return d[n - 2]!;
    const a = d[i - 1]!;
    const b = d[i]!;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (y) => {
    let i = 0;
    while (i < n - 2 && y > knots[i + 1]![0]) i++;
    const [y0, r0] = knots[i]!;
    const [y1, r1] = knots[i + 1]!;
    const h = y1 - y0;
    const t = Math.min(1, Math.max(0, (y - y0) / h));
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * r0 + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * r1 + (t3 - t2) * h * m[i + 1]!;
  };
}

const f2 = (v: number) => Math.round(v * 1000) / 1000;

/** The band of a turned profile between y0 and y1 (centre cx), as a closed path, optionally inset. */
function band(r: (y: number) => number, cx: number, y0: number, y1: number, inset = 0): string {
  const steps = Math.max(2, Math.ceil((y1 - y0) / 0.08));
  const ys = Array.from({ length: steps + 1 }, (_, k) => y0 + ((y1 - y0) * k) / steps);
  const right = ys.map((y) => `${f2(cx + r(y) - inset)} ${f2(y)}`);
  const left = [...ys].reverse().map((y) => `${f2(cx - r(y) + inset)} ${f2(y)}`);
  return `M${right.join(' L')} L${left.join(' L')} Z`;
}

/** A narrow pointed leaf from (x, y) at angle `a` (radians, 0 = right, y down) of length `len`. */
function leaf(x: number, y: number, a: number, len: number, wid: number): string {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const p = (u: number, v: number) => `${f2(x + u * c - v * s)} ${f2(y + u * s + v * c)}`;
  return `M${p(0, 0)} Q${p(len * 0.45, wid)} ${p(len, 0)} Q${p(len * 0.45, -wid)} ${p(0, 0)} Z`;
}

/** Deterministic scatter in 0..1. */
const rnd = (k: number) => {
  const v = Math.sin(k * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// ---- profiles ----
const stripedR = profile([
  [0, 0.95], [0.35, 0.82], [2.6, 0.55], [3.6, 0.75], [5.2, 1.7], [6.4, 2.3], [7.4, 2.5], [8.5, 2.4], [9.6, 2.15], [11.5, 1.25], [12, 1.15],
]);
const scandiOuter = profile([
  [0, 1.55], [0.5, 1.3], [2.2, 1.25], [4.2, 1.9], [7.0, 3.0], [9.2, 2.6], [10, 2.3],
]);
const scandiInner = profile([
  [0.5, 0.95], [2.2, 0.9], [4.2, 1.5], [7.0, 2.6], [8.9, 2.1], [9.3, 1.6],
]);
const plasterR = profile([
  [0, 1.9], [0.5, 1.65], [1.8, 1.5], [3.4, 2.4], [6.4, 3.5], [9.6, 3.0], [11.6, 2.1], [12, 2.0],
]);
const budR = profile([
  [0, 0.48], [0.25, 0.4], [1.4, 0.34], [2.3, 0.7], [3.4, 1.4], [4.4, 1.5], [5.5, 1.1], [6, 0.95],
]);
const oliveVaseR = profile([
  [19, 1.45], [19.4, 1.28], [20.2, 1.35], [22.6, 2.25], [25.6, 2.5], [28.4, 2.25], [30, 1.8],
]);

// Olive branches: stems that rise out of the vase mouth, leaves set along them.
type Stem = { readonly x0: number; readonly y0: number; readonly cx: number; readonly cy: number; readonly x1: number; readonly y1: number };
const OLIVE_STEMS: readonly Stem[] = [
  { x0: 3.9, y0: 19.3, cx: 3.3, cy: 10, x1: 4.5, y1: 0.95 },
  { x0: 3.6, y0: 19.3, cx: 1.8, cy: 13, x1: 0.9, y1: 5.4 },
  { x0: 4.3, y0: 19.3, cx: 6.3, cy: 13, x1: 7.0, y1: 6.2 },
  { x0: 3.8, y0: 19.3, cx: 2.5, cy: 16.6, x1: 0.8, y1: 13.8 },
  { x0: 4.2, y0: 19.3, cx: 5.7, cy: 17, x1: 7.2, y1: 14.6 },
  { x0: 4.0, y0: 19.3, cx: 3.0, cy: 13.5, x1: 2.6, y1: 8.6 },
];
const qAt = (s: Stem, t: number) => ({
  x: (1 - t) * (1 - t) * s.x0 + 2 * (1 - t) * t * s.cx + t * t * s.x1,
  y: (1 - t) * (1 - t) * s.y0 + 2 * (1 - t) * t * s.cy + t * t * s.y1,
  a: Math.atan2(2 * (1 - t) * (s.cy - s.y0) + 2 * t * (s.y1 - s.cy), 2 * (1 - t) * (s.cx - s.x0) + 2 * t * (s.x1 - s.cx)),
});
const OLIVE_LEAVES: readonly ArtPart[] = OLIVE_STEMS.flatMap((s, si) =>
  Array.from({ length: 13 }, (_, k): ArtPart => {
    const t = 0.32 + (k * 0.68) / 12;
    const { x, y, a } = qAt(s, t);
    const side = k % 2 === 0 ? 1 : -1;
    let ang = a + side * (0.5 + 0.35 * rnd(si * 10 + k));
    const len = 1.15 + 0.35 * rnd(si * 7 + k);
    const tipX = x + len * Math.cos(ang);
    // Keep every leaf inside the box: swing it to the other side of the stem if its tip would leave.
    if (tipX < 0.05 || tipX > 7.95) ang = Math.PI - ang;
    if (y + len * Math.sin(ang) < 0) ang = -Math.PI / 2 + (x < 4 ? -0.3 : 0.3);
    return { type: 'path', d: leaf(x, y, ang, len, 0.17), fill: (k + si) % 3 === 0 ? 'body' : (k + si) % 3 === 1 ? '#8f9f7e' : '#b3bea6' };
  }),
);
const OLIVES: readonly ArtPart[] = OLIVE_STEMS.slice(0, 5).map((s, si): ArtPart => {
  const { x, y } = qAt(s, 0.62 + 0.05 * si);
  return { type: 'ellipse', cx: f2(x + 0.18), cy: f2(y + 0.2), rx: 0.17, ry: 0.23, fill: '#3e3a2e' };
});

// Upright books on a shelf: [width, height, colour, band colour].
const ROW: readonly (readonly [number, number, `#${string}`, `#${string}`])[] = [
  [0.9, 8.6, '#3f6ea8', '#efe5cf'],
  [0.7, 9.3, '#b8423a', '#c9a03a'],
  [1.2, 10, '#1f1f1f', '#c9a03a'],
  [0.6, 8.2, '#efe5cf', '#3f6ea8'],
  [0.85, 9.0, '#5a8f5a', '#efe5cf'],
  [0.95, 7.6, '#d9a441', '#1f1f1f'],
  [0.65, 8.8, '#7a5232', '#efe5cf'],
  [1.1, 9.6, '#c9c3b8', '#b8423a'],
  [0.75, 8.4, '#2f4f6f', '#efe5cf'],
  [0.9, 9.2, '#b9856a', '#1f1f1f'],
  [0.6, 7.9, '#1f1f1f', '#efe5cf'],
  [1.0, 8.9, '#8c5a2e', '#c9a03a'],
  [1.7, 9.4, '#efe5cf', '#5a8f5a'],
];
const rowX = ROW.reduce<number[]>((xs, [w]) => [...xs, xs[xs.length - 1]! + w], [0]);

export const ART: ObjectArtSet = {
  // Hepworth-like abstract carved stone: a leaning organic ovoid pierced by an oval hole, on a small plinth.
  'surface-stone-sculpture-6x10': {
    w: 6,
    h: 10,
    parts: [
      {
        type: 'path',
        evenOdd: true,
        d: 'M2.1 9.1 C1 8.9 0 7.4 0 5.6 C0 3.2 1.7 0 3.6 0 C5.1 0 6 1.6 6 3.4 C6 5.3 5 6.4 4.8 7.6 C4.6 8.6 4.2 9.1 3.6 9.1 Z M2.25 4.3 A0.95 1.35 0 1 0 4.15 4.3 A0.95 1.35 0 1 0 2.25 4.3 Z',
      },
      { type: 'path', d: 'M2.25 4.3 A0.95 1.35 0 0 1 4.15 4.3 C3.8 3.6 2.6 3.6 2.25 4.3 Z', fill: '#a49d91' },
      { type: 'path', d: 'M0.7 6.6 C0.6 4.4 1.6 1.6 3.2 0.6 C2.2 1.8 1.2 4 1.2 6.4 C1.2 7.6 1.6 8.4 2.1 8.8 C1.3 8.5 0.8 7.7 0.7 6.6 Z', fill: '#ddd8cf' },
      { type: 'path', d: 'M5.4 4.6 C5.1 5.6 4.5 6.5 4.3 7.6 C4.1 8.4 3.9 8.8 3.6 9.1 C4.2 9.1 4.6 8.6 4.8 7.6 C5 6.4 5.6 5.6 5.8 4.4 Z', fill: '#a9a297' },
      { type: 'rect', x: 1.5, y: 9.1, w: 3.2, h: 0.9, fill: '#8a8379' },
      { type: 'rect', x: 1.5, y: 9.1, w: 3.2, h: 0.18, fill: '#a49d91' },
    ],
  },

  // A polished white-and-grey veined marble sphere resting on the shelf.
  'surface-marble-sphere-4': {
    w: 4,
    h: 4,
    parts: [
      { type: 'circle', cx: 2, cy: 2, r: 2, fill: '#ebe8e2' },
      { type: 'path', d: 'M0.3 2.9 C1.1 2.4 1.6 2.9 2.4 2.2 C3 1.7 3.4 1.9 3.9 1.5', fill: 'none', stroke: 'body', strokeWidth: 0.1 },
      { type: 'path', d: 'M0.9 0.8 C1.4 1.3 1.3 1.9 2 2.3 C2.6 2.7 2.7 3.4 3.3 3.6', fill: 'none', stroke: '#9e988d', strokeWidth: 0.06 },
      { type: 'path', d: 'M1.6 3.9 C1.9 3.4 2.6 3.2 3.1 2.6', fill: 'none', stroke: 'body', strokeWidth: 0.05 },
      { type: 'path', d: 'M2 4 A2 2 0 0 0 4 2 C3.6 3.1 2.9 3.7 2 4 Z', fill: '#c9c3b8', opacity: 0.7 },
      { type: 'ellipse', cx: 1.3, cy: 1.1, rx: 0.45, ry: 0.28, fill: '#ffffff', opacity: 0.8 },
    ],
  },

  // Classical plaster bust: curly-haired head, neck, draped shoulders cut in a curve, on a round turned socle.
  'surface-plaster-bust-6x10': {
    w: 6,
    h: 10,
    parts: [
      {
        type: 'path',
        d: 'M1.4 10 L4.6 10 L4.6 9.6 C4.6 9.2 3.8 9.1 3.6 8.8 L3.6 8.5 C4.6 8.4 5.8 8 6 7 C6 6.2 5.4 5.7 4.2 5.5 C3.8 5.4 3.75 5 3.75 4.6 C4.3 4.2 4.6 3.4 4.6 2.4 C4.6 1 3.9 0 3 0 C2.1 0 1.4 1 1.4 2.4 C1.4 3.4 1.7 4.2 2.25 4.6 C2.25 5 2.2 5.4 1.8 5.5 C0.6 5.7 0 6.2 0 7 C0.2 8 1.4 8.4 2.4 8.5 L2.4 8.8 C2.2 9.1 1.4 9.2 1.4 9.6 Z',
        fill: 'body',
      },
      // hair cap with curls
      { type: 'path', d: 'M1.45 2.2 C1.4 0.9 2.1 0 3 0 C3.9 0 4.6 0.9 4.55 2.2 C4.3 1.5 3.9 1.2 3.4 1.3 C3 1.1 2.5 1.2 2.3 1.4 C1.9 1.4 1.6 1.8 1.45 2.2 Z', fill: '#e6e2d8' },
      ...[1.7, 2.3, 2.95, 3.6, 4.2].map((x): ArtPart => ({ type: 'circle', cx: x, cy: x < 2 || x > 4 ? 1.5 : 1.15, r: 0.28, fill: '#e6e2d8' })),
      // brows, eyes, nose, mouth
      { type: 'path', d: 'M2.15 2.35 Q2.45 2.15 2.8 2.35 M3.2 2.35 Q3.55 2.15 3.85 2.35', fill: 'none', stroke: '#c9c5bb', strokeWidth: 0.07 },
      { type: 'ellipse', cx: 2.5, cy: 2.6, rx: 0.22, ry: 0.1, fill: '#d6d2c8' },
      { type: 'ellipse', cx: 3.5, cy: 2.6, rx: 0.22, ry: 0.1, fill: '#d6d2c8' },
      { type: 'path', d: 'M3 2.5 L2.85 3.3 Q3 3.4 3.15 3.3', fill: 'none', stroke: '#c9c5bb', strokeWidth: 0.07 },
      { type: 'path', d: 'M2.7 3.75 Q3 3.9 3.3 3.75', fill: 'none', stroke: '#c9c5bb', strokeWidth: 0.07 },
      // shadow under the jaw on the neck
      { type: 'path', d: 'M2.25 4.6 C2.6 4.9 3.4 4.9 3.75 4.6 C3.75 4.9 3.75 5.1 3.7 5.25 C3.3 5.05 2.7 5.05 2.3 5.25 C2.25 5.1 2.25 4.9 2.25 4.6 Z', fill: '#dedad0' },
      // drapery folds across the chest
      { type: 'path', d: 'M0.6 6.1 C1.8 6.3 2.6 7.2 3.2 8.4 M5.5 6.2 C4.6 6.6 4.2 7.4 4.1 8.3 M1.2 7.6 C1.9 7.5 2.4 7.9 2.7 8.4', fill: 'none', stroke: '#d3cfc4', strokeWidth: 0.09 },
      // socle
      { type: 'line', x1: 1.5, y1: 9.6, x2: 4.5, y2: 9.6, stroke: '#d3cfc4', strokeWidth: 0.06 },
      { type: 'rect', x: 2.4, y: 8.5, w: 1.2, h: 0.15, fill: '#dedad0' },
    ],
  },

  // Kay Bojesen-style teak monkey sitting: round head with a pale limba face, long curving arms, tucked feet.
  'surface-teak-animal-6x8': {
    w: 6,
    h: 8,
    parts: [
      { type: 'ellipse', cx: 3, cy: 5.2, rx: 1.75, ry: 2.0 },
      { type: 'path', d: 'M1.8 3.9 C0.7 4.1 0 5.0 0 6.0 C0 6.6 0.4 6.9 0.85 6.8 C1.1 6.7 1.05 6.3 0.85 6.1 C0.8 5.4 1.3 4.9 2.0 4.8 Z' },
      { type: 'path', d: 'M4.2 3.9 C5.3 4.1 6 5.0 6 6.0 C6 6.6 5.6 6.9 5.15 6.8 C4.9 6.7 4.95 6.3 5.15 6.1 C5.2 5.4 4.7 4.9 4.0 4.8 Z' },
      { type: 'ellipse', cx: 1.9, cy: 6.9, rx: 0.75, ry: 0.65 },
      { type: 'ellipse', cx: 4.1, cy: 6.9, rx: 0.75, ry: 0.65 },
      { type: 'ellipse', cx: 2.0, cy: 7.68, rx: 0.8, ry: 0.32, fill: '#d4b383' },
      { type: 'ellipse', cx: 4.0, cy: 7.68, rx: 0.8, ry: 0.32, fill: '#d4b383' },
      { type: 'circle', cx: 0.6, cy: 6.45, r: 0.36, fill: '#d4b383' },
      { type: 'circle', cx: 5.4, cy: 6.45, r: 0.36, fill: '#d4b383' },
      { type: 'circle', cx: 1.3, cy: 1.75, r: 0.55 },
      { type: 'circle', cx: 4.7, cy: 1.75, r: 0.55 },
      { type: 'circle', cx: 1.3, cy: 1.75, r: 0.3, fill: '#d4b383' },
      { type: 'circle', cx: 4.7, cy: 1.75, r: 0.3, fill: '#d4b383' },
      { type: 'circle', cx: 3, cy: 1.75, r: 1.75 },
      { type: 'path', d: 'M3 1.25 C3.3 0.7 4.3 0.8 4.2 1.8 C4.2 2.7 3.6 3.2 3 3.2 C2.4 3.2 1.8 2.7 1.8 1.8 C1.7 0.8 2.7 0.7 3 1.25 Z', fill: '#d4b383' },
      { type: 'circle', cx: 2.5, cy: 1.75, r: 0.16, fill: '#1f1f1f' },
      { type: 'circle', cx: 3.5, cy: 1.75, r: 0.16, fill: '#1f1f1f' },
      { type: 'path', d: 'M2.6 2.55 Q3 2.85 3.4 2.55', fill: 'none', stroke: '#5c3d2a', strokeWidth: 0.07 },
      { type: 'path', d: 'M2.2 4.6 C2.6 5.6 2.6 6.4 2.3 7.0 M3.8 4.6 C3.4 5.6 3.4 6.4 3.7 7.0', fill: 'none', stroke: '#8a5d33', strokeWidth: 0.06 },
    ],
  },

  // A pair of tall polished marble blocks used as bookends, white with grey veining.
  'surface-bookends-marble': {
    w: 4,
    h: 6,
    parts: [
      { type: 'path', d: 'M0 0 H1.8 V6 H0 Z M2.2 0 H4 V6 H2.2 Z', fill: '#ebe8e2' },
      { type: 'path', d: 'M0 4.2 C0.5 3.6 0.9 3.9 1.2 3.1 C1.4 2.6 1.6 2.4 1.8 2.3', fill: 'none', stroke: '#a49d91', strokeWidth: 0.07 },
      { type: 'path', d: 'M0.3 0 C0.5 0.8 0.3 1.4 0.8 2 C1.1 2.4 1 3 1.4 3.4', fill: 'none', stroke: 'body', strokeWidth: 0.06 },
      { type: 'path', d: 'M2.2 1.6 C2.7 2 3 1.6 3.4 2.3 C3.7 2.8 3.8 3.4 4 3.6', fill: 'none', stroke: '#a49d91', strokeWidth: 0.07 },
      { type: 'path', d: 'M3.2 6 C3 5.2 3.4 4.6 2.9 3.8 C2.7 3.4 2.6 3 2.2 2.8', fill: 'none', stroke: 'body', strokeWidth: 0.06 },
      { type: 'rect', x: 0, y: 0, w: 1.8, h: 0.2, fill: '#ffffff', opacity: 0.6 },
      { type: 'rect', x: 2.2, y: 0, w: 1.8, h: 0.2, fill: '#ffffff', opacity: 0.6 },
      { type: 'rect', x: 1.55, y: 0.2, w: 0.25, h: 5.8, fill: '#c9c3b8', opacity: 0.6 },
      { type: 'rect', x: 3.75, y: 0.2, w: 0.25, h: 5.8, fill: '#c9c3b8', opacity: 0.6 },
    ],
  },

  // A pair of faceted brass bookends, each a tall wedge with its upright face turned in toward the books.
  'surface-bookends-brass': {
    w: 4,
    h: 6,
    parts: [
      { type: 'path', d: 'M0 6 L1.8 6 L1.8 0 L0.55 2.6 Z M2.2 6 L4 6 L3.45 2.6 L2.2 0 Z' },
      { type: 'path', d: 'M0 6 L0.55 2.6 L1.8 0 L1.05 6 Z', fill: '#a8832c' },
      { type: 'path', d: 'M4 6 L3.45 2.6 L2.2 0 L2.95 6 Z', fill: '#e0bd5c' },
      { type: 'path', d: 'M1.8 0 L1.05 6 L1.8 6 Z', fill: '#d9b24c' },
      { type: 'path', d: 'M2.2 0 L2.95 6 L2.2 6 Z', fill: '#b48f34' },
      { type: 'rect', x: 0, y: 5.75, w: 1.8, h: 0.25, fill: '#8c6a22' },
      { type: 'rect', x: 2.2, y: 5.75, w: 1.8, h: 0.25, fill: '#8c6a22' },
    ],
  },

  // Four large-format art books stacked flat, spines out, staggered, each a different coloured cloth.
  'surface-books-stack': {
    w: 10,
    h: 4,
    parts: [
      { type: 'path', d: 'M0 4 L10 4 L10 2.85 L9.4 2.85 L9.4 1.9 L9.1 1.9 L9.1 1.2 L8.7 1.2 L8.7 0 L1.1 0 L1.1 1.2 L0.3 1.2 L0.3 1.9 L0.5 1.9 L0.5 2.85 L0 2.85 Z', fill: '#efe5cf' },
      { type: 'rect', x: 0, y: 2.85, w: 10, h: 1.15, fill: '#1f1f1f' },
      { type: 'rect', x: 0.5, y: 1.9, w: 8.9, h: 0.95, fill: '#b8423a' },
      { type: 'rect', x: 0.3, y: 1.2, w: 8.8, h: 0.7, fill: '#efe5cf' },
      { type: 'rect', x: 1.1, y: 0, w: 7.6, h: 1.2, fill: '#3f6ea8' },
      { type: 'rect', x: 2.4, y: 3.3, w: 4.2, h: 0.18, fill: '#c9a03a' },
      { type: 'rect', x: 7.6, y: 3.25, w: 1.4, h: 0.28, fill: '#efe5cf' },
      { type: 'rect', x: 1.6, y: 2.27, w: 3.4, h: 0.16, fill: '#efe5cf' },
      { type: 'rect', x: 6.2, y: 2.27, w: 1.2, h: 0.16, fill: '#efe5cf' },
      { type: 'rect', x: 0.3, y: 1.2, w: 0.9, h: 0.7, fill: '#1f1f1f' },
      { type: 'rect', x: 2.2, y: 1.47, w: 4, h: 0.14, fill: '#1f1f1f' },
      { type: 'rect', x: 2.0, y: 0.5, w: 3.6, h: 0.18, fill: '#efe5cf' },
      { type: 'rect', x: 6.8, y: 0.42, w: 1.2, h: 0.34, fill: '#c9a03a' },
    ],
  },

  // A row of upright books of mixed heights and coloured spines with title bands.
  'surface-books-row': {
    w: 12,
    h: 10,
    parts: [
      {
        type: 'path',
        d: `M0 10 ${ROW.map(([w, h], i) => `L${f2(rowX[i]!)} ${f2(10 - h)} L${f2(rowX[i]! + w)} ${f2(10 - h)}`).join(' ')} L12 10 Z`,
        fill: '#efe5cf',
      },
      ...ROW.map(([w, h, c], i): ArtPart => ({ type: 'rect', x: f2(rowX[i]!), y: f2(10 - h), w, h, fill: c })),
      ...ROW.flatMap(([w, h, , b], i): ArtPart[] => [
        { type: 'rect', x: f2(rowX[i]! + 0.1), y: f2(10 - h + 0.6), w: f2(w - 0.2), h: 0.16, fill: b },
        { type: 'rect', x: f2(rowX[i]! + 0.1), y: f2(10 - h * 0.55), w: f2(w - 0.2), h: f2(h * 0.18), fill: b, opacity: 0.85 },
        { type: 'rect', x: f2(rowX[i]! + 0.1), y: 9.3, w: f2(w - 0.2), h: 0.12, fill: b },
      ]),
      ...rowX.slice(1, -1).map((x): ArtPart => ({ type: 'line', x1: f2(x), y1: 10, x2: f2(x), y2: 2, stroke: '#1f1f1f', strokeWidth: 0.03, opacity: 0.35 })),
    ],
  },

  // Bitossi-style Italian bottle vase: tall neck, full belly, glazed in cobalt with orange, white and green rings.
  'surface-vase-striped-ceramic-5x12': {
    w: 5,
    h: 12,
    parts: [
      { type: 'path', d: band(stripedR, 2.5, 0, 12) },
      ...(
        [
          [0, 0.35, '#efe5cf'],
          [1.2, 1.45, '#d9773a'],
          [3.6, 3.85, '#efe5cf'],
          [4.6, 5.1, '#d9773a'],
          [5.5, 5.75, '#5a8f5a'],
          [6.6, 6.85, '#efe5cf'],
          [7.6, 8.4, '#d9773a'],
          [8.9, 9.15, '#efe5cf'],
          [9.9, 10.2, '#5a8f5a'],
          [11.0, 11.25, '#efe5cf'],
        ] as const
      ).map(([y0, y1, c]): ArtPart => ({ type: 'path', d: band(stripedR, 2.5, y0, y1), fill: c })),
      { type: 'path', d: 'M1.0 6.5 C0.8 7.6 1.0 8.6 1.4 9.4', fill: 'none', stroke: '#ffffff', strokeWidth: 0.14, opacity: 0.6 },
    ],
  },

  // Holmegaard-style cased Scandinavian glass vase: a heavy clear shell around a deep blue teardrop core.
  'surface-vase-scandi-glass-6x10': {
    w: 6,
    h: 10,
    parts: [
      { type: 'path', d: band(scandiOuter, 3, 0, 10), fill: '#d8e6ee', opacity: 0.85 },
      { type: 'path', d: band(scandiInner, 3, 0.5, 9.3) },
      { type: 'path', d: band(scandiInner, 3, 0.5, 9.3, 0.45), fill: '#5d8cc4', opacity: 0.7 },
      { type: 'ellipse', cx: 3, cy: 0.5, rx: 0.95, ry: 0.14, fill: '#2c5585' },
      { type: 'path', d: 'M0.9 5.4 C0.6 6.6 0.7 7.8 1.2 8.7', fill: 'none', stroke: '#ffffff', strokeWidth: 0.16, opacity: 0.75 },
      { type: 'path', d: 'M2.1 1.0 L2.1 2.6', fill: 'none', stroke: '#ffffff', strokeWidth: 0.12, opacity: 0.7 },
    ],
  },

  // Rough hand-finished plaster vase: wide-shouldered urn with a short neck, chalky cream with pitted texture.
  'surface-vase-plaster-7x12': {
    w: 7,
    h: 12,
    parts: [
      { type: 'path', d: band(plasterR, 3.5, 0, 12) },
      { type: 'ellipse', cx: 3.5, cy: 0.25, rx: 1.55, ry: 0.16, fill: '#cbbd9e' },
      ...Array.from({ length: 34 }, (_, k): ArtPart => {
        const y = 1.2 + rnd(k) * 10.2;
        const r = plasterR(y) - 0.35;
        return { type: 'ellipse', cx: f2(3.5 + (rnd(k + 50) * 2 - 1) * r), cy: f2(y), rx: f2(0.12 + rnd(k + 90) * 0.18), ry: f2(0.07 + rnd(k + 130) * 0.08), fill: '#d6c8a8', opacity: 0.8 };
      }),
      { type: 'path', d: 'M0.9 4.6 C0.5 6.4 0.6 8.4 1.3 9.9', fill: 'none', stroke: '#fbf6ea', strokeWidth: 0.25, opacity: 0.7 },
    ],
  },

  // Low wide ikebana vessel: matte black stoneware with a pale stone glaze rim dripping down the sides.
  'surface-vase-ikebana-low-8x4': {
    w: 8,
    h: 4,
    parts: [
      { type: 'path', d: 'M0 0.3 C0 0.1 0.1 0 0.3 0 L7.7 0 C7.9 0 8 0.1 8 0.3 L7.55 3.6 L7.2 3.6 L7.2 4 L0.8 4 L0.8 3.6 L0.45 3.6 Z', fill: '#1f1f1f' },
      { type: 'path', d: 'M0 0.3 C0 0.1 0.1 0 0.3 0 L7.7 0 C7.9 0 8 0.1 8 0.3 L7.93 0.8 C7.6 0.9 7.5 1.5 7.2 1.5 C6.9 1.5 6.9 0.9 6.4 0.9 C5.9 0.9 5.9 1.9 5.5 1.9 C5.1 1.9 5.2 0.9 4.6 0.9 C4.1 0.9 4.1 1.3 3.7 1.3 C3.3 1.3 3.2 0.9 2.7 0.9 C2.2 0.9 2.2 2.1 1.8 2.1 C1.4 2.1 1.5 0.9 1.0 0.9 C0.6 0.9 0.4 1.2 0.07 0.8 Z', fill: '#c9c3b8' },
      { type: 'rect', x: 0.3, y: 0, w: 7.4, h: 0.18, fill: '#a49d91' },
      { type: 'rect', x: 0.8, y: 3.6, w: 6.4, h: 0.4, fill: '#333333' },
    ],
  },

  // Small Japanese stoneware bud vase: round belly, slim neck, creamy speckled glaze dipped over a raw stone foot.
  'surface-bud-vase-3x6': {
    w: 3,
    h: 6,
    parts: [
      { type: 'path', d: band(budR, 1.5, 0, 6), fill: '#c9c3b8' },
      { type: 'path', d: band(budR, 1.5, 0, 4.9), fill: 'body' },
      { type: 'path', d: 'M0.11 4.9 Q0.6 5.15 1.0 4.95 T1.9 5.0 T2.89 4.9 L2.89 4.8 L0.11 4.8 Z', fill: 'body' },
      ...Array.from({ length: 14 }, (_, k): ArtPart => {
        const y = 2.4 + rnd(k + 3) * 2.4;
        const r = budR(y) - 0.18;
        return { type: 'circle', cx: f2(1.5 + (rnd(k + 40) * 2 - 1) * r), cy: f2(y), r: 0.045, fill: '#7a5232', opacity: 0.6 };
      }),
      { type: 'ellipse', cx: 1.5, cy: 0.08, rx: 0.32, ry: 0.06, fill: '#7a6e5c' },
      { type: 'path', d: 'M0.6 3.3 C0.4 3.8 0.45 4.3 0.7 4.6', fill: 'none', stroke: '#ffffff', strokeWidth: 0.1, opacity: 0.7 },
    ],
  },

  // Tall cream stoneware vase holding a loose armful of silvery-green olive branches.
  'surface-olive-branch-vase-8x30': {
    w: 8,
    h: 30,
    parts: [
      ...OLIVE_STEMS.map((s): ArtPart => ({ type: 'path', d: `M${s.x0} ${s.y0} Q${s.cx} ${s.cy} ${s.x1} ${s.y1}`, fill: 'none', stroke: '#6b5a43', strokeWidth: 0.12 })),
      ...OLIVE_LEAVES,
      ...OLIVES,
      { type: 'path', d: band(oliveVaseR, 4, 19, 30), fill: '#efe5cf' },
      { type: 'path', d: band(oliveVaseR, 4, 19, 19.45), fill: '#e4d8bd' },
      { type: 'ellipse', cx: 4, cy: 19.12, rx: 1.3, ry: 0.11, fill: '#8a7d68' },
      { type: 'path', d: band(oliveVaseR, 4, 29.5, 30), fill: '#d8ccb0' },
      { type: 'path', d: 'M2.2 23.4 C1.9 25 2.0 26.8 2.5 28.2', fill: 'none', stroke: '#ffffff', strokeWidth: 0.25, opacity: 0.7 },
    ],
  },
};
