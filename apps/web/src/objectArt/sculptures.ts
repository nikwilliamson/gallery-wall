import type { ArtColor, ArtPart, ObjectArtSet } from './types';

type Pt = readonly [number, number];

const f = (n: number): string => String(Math.round(n * 1000) / 1000);
const poly = (pts: readonly Pt[]): string => `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(' L')} Z`;

/** Points along a cubic Bezier. */
function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 18): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]] as const;
  });
}

/** A filled, tapering limb along a polyline: width w0 at the start, w1 at the tip. */
function taper(pts: readonly Pt[], w0: number, w1: number): string {
  const left: Pt[] = [];
  const right: Pt[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const hw = (w0 + (w1 - w0) * (i / (pts.length - 1))) / 2;
    left.push([p[0] - (dy / len) * hw, p[1] + (dx / len) * hw]);
    right.push([p[0] + (dy / len) * hw, p[1] - (dx / len) * hw]);
  });
  return poly([...left, ...right.reverse()]);
}

const mirror = (pts: readonly Pt[], w: number): Pt[] => pts.map((p) => [w - p[0], p[1]] as const);

/** Deterministic pseudo-random numbers for torch-cut texture. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// ---------- sunburst ----------
const sunburst: ArtPart[] = (() => {
  const c = 18;
  const parts: ArtPart[] = [];
  const n = 48;
  for (let k = 0; k < n; k++) {
    const a = (k * 2 * Math.PI) / n;
    const s = Math.sin(a);
    const co = Math.cos(a);
    const kind = k % 3;
    const len = kind === 0 ? 17.85 : kind === 1 ? 12 : 15;
    parts.push({ type: 'line', x1: c + 4 * s, y1: c - 4 * co, x2: c + len * s, y2: c - len * co, stroke: kind === 1 ? '#b38a2c' : '#c9a03a', strokeWidth: kind === 0 ? 0.3 : 0.22 });
    if (kind === 1) parts.push({ type: 'circle', cx: c + 12 * s, cy: c - 12 * co, r: 0.6, fill: '#d9b34d' });
    if (kind === 2) parts.push({ type: 'circle', cx: c + 15 * s, cy: c - 15 * co, r: 0.38, fill: '#a8822a' });
  }
  parts.push(
    { type: 'circle', cx: c, cy: c, r: 4.6, fill: 'body' },
    { type: 'circle', cx: c, cy: c, r: 3.6, fill: '#a8822a' },
    { type: 'circle', cx: c, cy: c, r: 2.9, fill: '#d9b34d' },
    { type: 'circle', cx: c, cy: c, r: 1.6, fill: '#b38a2c' },
    { type: 'circle', cx: c, cy: c, r: 0.7, fill: '#e6c86a' },
  );
  return parts;
})();

// ---------- birds in flight ----------
function bird(cx: number, cy: number, s: number, fill: ArtColor): ArtPart {
  const P = (x: number, y: number): string => `${f(cx + x * s)} ${f(cy + y * s)}`;
  return {
    type: 'path',
    fill,
    d:
      `M${P(-1, -0.5)} C${P(-0.6, -0.36)} ${P(-0.3, -0.18)} ${P(-0.1, -0.06)} ` +
      `Q${P(0, -0.2)} ${P(0.1, -0.06)} ` +
      `C${P(0.3, -0.18)} ${P(0.6, -0.36)} ${P(1, -0.5)} ` +
      `C${P(0.6, -0.16)} ${P(0.3, 0.1)} ${P(0.12, 0.12)} ` +
      `L${P(0.2, 0.3)} L${P(0, 0.22)} L${P(-0.2, 0.3)} L${P(-0.12, 0.1)} ` +
      `C${P(-0.3, 0.1)} ${P(-0.6, -0.16)} ${P(-1, -0.5)} Z`,
  };
}

// ---------- brutalist panel ----------
const brutalist: ArtPart[] = (() => {
  const r = rng(7);
  const parts: ArtPart[] = [{ type: 'rect', x: 0, y: 0, w: 48, h: 16 }];
  for (let sec = 0; sec < 3; sec++) {
    const x0 = sec * 16;
    // torch-cut raised plate
    const pts: Pt[] = [
      [x0 + 1.2 + r(), 1 + r()],
      [x0 + 8, 0.8 + r() * 0.8],
      [x0 + 14.6 - r(), 1.2 + r()],
      [x0 + 15 - r() * 0.8, 8],
      [x0 + 14.4 - r(), 14.8 - r()],
      [x0 + 8, 15.2 - r() * 0.8],
      [x0 + 1.4 + r(), 14.6 - r()],
      [x0 + 1 + r() * 0.8, 8],
    ];
    parts.push({ type: 'path', d: poly(pts), fill: sec === 1 ? '#6e4423' : '#a06a36' });
    // overlapping welded slabs
    for (let k = 0; k < 3; k++) {
      const w = 3 + r() * 4;
      const h = 2.5 + r() * 4;
      const x = x0 + 2 + r() * (12 - w);
      const y = 2 + r() * (12 - h);
      const jag: Pt[] = [
        [x, y + r() * 0.6],
        [x + w * 0.5, y - r() * 0.4],
        [x + w, y + r() * 0.6],
        [x + w - r() * 0.5, y + h],
        [x + w * 0.4, y + h + r() * 0.4],
        [x + r() * 0.5, y + h - r() * 0.4],
      ];
      parts.push({ type: 'path', d: poly(jag), fill: k % 2 ? '#5e3a1c' : '#b98149' });
    }
    // torch-cut gouges
    for (let k = 0; k < 4; k++) {
      const x = x0 + 2 + r() * 9;
      const y = 2 + r() * 12;
      parts.push({ type: 'path', d: `M${f(x)} ${f(y)} q1 -0.5 2 0 t2 0`, fill: 'none', stroke: '#3e2410', strokeWidth: 0.18 });
    }
    // weld drips
    for (let k = 0; k < 5; k++) parts.push({ type: 'circle', cx: x0 + 2.5 + r() * 11, cy: 2.5 + r() * 11, r: 0.35 + r() * 0.45, fill: '#c89559' });
  }
  parts.push(
    { type: 'line', x1: 16, y1: 0.2, x2: 16, y2: 15.8, stroke: '#3e2410', strokeWidth: 0.25 },
    { type: 'line', x1: 32, y1: 0.2, x2: 32, y2: 15.8, stroke: '#3e2410', strokeWidth: 0.25 },
  );
  return parts;
})();

// ---------- carved wood relief ----------
const woodRelief: ArtPart[] = (() => {
  const parts: ArtPart[] = [
    { type: 'rect', x: 0, y: 0, w: 24, h: 24 },
    { type: 'rect', x: 0.8, y: 0.8, w: 22.4, h: 22.4, fill: '#6f4a28' },
  ];
  const cell = 5.5;
  const shades = ['#c49461', '#a0703f', '#7d5530', '#8a5f36'] as const;
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      const x = 1 + i * cell;
      const y = 1 + j * cell;
      const c: Pt = [x + cell / 2, y + cell / 2];
      const tl: Pt = [x + 0.1, y + 0.1];
      const tr: Pt = [x + cell - 0.1, y + 0.1];
      const br: Pt = [x + cell - 0.1, y + cell - 0.1];
      const bl: Pt = [x + 0.1, y + cell - 0.1];
      const sunk = (i + j) % 2 === 1;
      const tris: Pt[][] = [
        [tl, tr, c],
        [tl, bl, c],
        [tr, br, c],
        [bl, br, c],
      ];
      // raised pyramids lit from top-left; sunk ones reversed
      const order = sunk ? [2, 3, 0, 1] : [0, 1, 3, 2];
      tris.forEach((t, k) => parts.push({ type: 'path', d: poly(t), fill: shades[order[k]!]! }));
    }
  return parts;
})();

// ---------- ceramic tile ----------
const tile: ArtPart[] = [
  { type: 'rect', x: 0, y: 0, w: 8, h: 8, rx: 0.2 },
  { type: 'rect', x: 0.55, y: 0.55, w: 6.9, h: 6.9, rx: 0.15, fill: 'none', stroke: '#d6c7a6', strokeWidth: 0.22 },
  ...([
    [0.6, 0.6, 1, 1],
    [7.4, 0.6, -1, 1],
    [0.6, 7.4, 1, -1],
    [7.4, 7.4, -1, -1],
  ] as const).flatMap(([x, y, sx, sy]): ArtPart[] => [
    { type: 'path', d: `M${f(x + 0.1 * sx)} ${f(y + 2.3 * sy)} A2.2 2.2 0 0 ${sx * sy > 0 ? 0 : 1} ${f(x + 2.3 * sx)} ${f(y + 0.1 * sy)} L${f(x + 0.1 * sx)} ${f(y + 0.1 * sy)} Z`, fill: '#ddcfae' },
    { type: 'path', d: `M${f(x)} ${f(y + 1.4 * sy)} A1.4 1.4 0 0 ${sx * sy > 0 ? 0 : 1} ${f(x + 1.4 * sx)} ${f(y)}`, fill: 'none', stroke: '#fbf6ea', strokeWidth: 0.18 },
  ]),
  { type: 'circle', cx: 4.12, cy: 4.12, r: 1.9, fill: '#d6c7a6' },
  { type: 'circle', cx: 4, cy: 4, r: 1.9, fill: '#f6eedb' },
  { type: 'circle', cx: 4, cy: 4, r: 1.2, fill: 'none', stroke: '#d6c7a6', strokeWidth: 0.2 },
  { type: 'circle', cx: 4.06, cy: 4.06, r: 0.55, fill: '#c9b892' },
  { type: 'circle', cx: 4, cy: 4, r: 0.5, fill: '#fbf6ea' },
  ...([
    [4, 0.9, 4, 1.9],
    [4, 6.1, 4, 7.1],
    [0.9, 4, 1.9, 4],
    [6.1, 4, 7.1, 4],
  ] as const).map(([x1, y1, x2, y2]): ArtPart => ({ type: 'line', x1, y1, x2, y2, stroke: '#d6c7a6', strokeWidth: 0.3 })),
];

// ---------- plaster scallop shell ----------
const shell: ArtPart[] = (() => {
  const cx = 7;
  const cy = 7.05;
  const rx = 7.0;
  const ry = 7.05;
  const at = (phi: number, k: number): Pt => [cx + k * rx * Math.sin(phi), cy - k * ry * Math.cos(phi)];
  const n = 13;
  const step = (210 / (n - 1)) * (Math.PI / 180);
  const start = (-105 * Math.PI) / 180;
  const ribs = Array.from({ length: n }, (_, i) => start + i * step);
  // edge: valleys between ribs, rounded bumps over each rib
  const v0 = at(start - step / 2, 0.9);
  let d = `M${f(v0[0])} ${f(v0[1])}`;
  for (const phi of ribs) {
    const c = at(phi, 1.1);
    const v = at(phi + step / 2, 0.9);
    d += ` Q${f(c[0])} ${f(c[1])} ${f(v[0])} ${f(v[1])}`;
  }
  // down to the hinge and its two ears
  d += ' L9.2 11.6 L10.6 11.9 L10.3 14 L3.7 14 L3.4 11.9 L4.8 11.6 Z';
  const hinge: Pt = [7, 12.2];
  const parts: ArtPart[] = [{ type: 'path', d }];
  ribs.forEach((phi, i) => {
    if (i % 2 === 1) {
      const a = at(phi - step / 2, 0.9);
      const b = at(phi + step / 2, 0.9);
      parts.push({ type: 'path', d: poly([hinge, a, b]), fill: '#e8e5de' });
    }
  });
  ribs.forEach((phi) => {
    const e = at(phi, 0.96);
    parts.push({ type: 'line', x1: hinge[0], y1: hinge[1], x2: e[0], y2: e[1], stroke: '#d2cec5', strokeWidth: 0.16 });
  });
  parts.push(
    { type: 'path', d: 'M3.7 12.3 L10.3 12.3', fill: 'none', stroke: '#d2cec5', strokeWidth: 0.14 },
    { type: 'path', d: 'M5.6 12.6 Q7 12.1 8.4 12.6 L8.2 13.6 L5.8 13.6 Z', fill: '#e8e5de' },
  );
  return parts;
})();

// ---------- plaster relief disc ----------
const disc: ArtPart[] = [
  { type: 'circle', cx: 10, cy: 10, r: 10 },
  { type: 'circle', cx: 10, cy: 10, r: 9.5, fill: 'none', stroke: '#dedbd3', strokeWidth: 0.3 },
  ...[1.3, 2.7, 4.1, 5.5, 6.9].flatMap((r): ArtPart[] => [
    { type: 'circle', cx: 8.75, cy: 8.75, r, fill: 'none', stroke: '#d9d5cc', strokeWidth: 0.42 },
    { type: 'circle', cx: 8.55, cy: 8.55, r, fill: 'none', stroke: '#ffffff', strokeWidth: 0.22 },
  ]),
  { type: 'circle', cx: 8.65, cy: 8.65, r: 0.55, fill: '#d9d5cc' },
];

// ---------- carved wood paddle ----------
const paddle: ArtPart[] = [
  {
    type: 'path',
    d: 'M3.1 1 Q3.1 0 4 0 Q4.9 0 4.9 1 L4.9 11 C4.9 12.6 8 14 8 20 C8 26 6.2 30 4 30 C1.8 30 0 26 0 20 C0 14 3.1 12.6 3.1 11 Z',
  },
  { type: 'circle', cx: 4, cy: 1.3, r: 0.38, fill: '#5c4630' },
  { type: 'path', d: 'M4 13.2 C2.2 15 1.2 17 1.2 20.4 C1.2 25 2.4 28.6 4 28.9', fill: 'none', stroke: '#b8955f', strokeWidth: 0.12 },
  { type: 'path', d: 'M4 13.2 C5.8 15 6.8 17 6.8 20.4 C6.8 25 5.6 28.6 4 28.9', fill: 'none', stroke: '#e6cfa5', strokeWidth: 0.12 },
  { type: 'path', d: 'M4 12 C3.6 16 3.5 22 4 29.4', fill: 'none', stroke: '#c4a26e', strokeWidth: 0.2 },
  { type: 'path', d: 'M2.6 16.5 C2.2 19 2.3 23 2.9 26', fill: 'none', stroke: '#c4a26e', strokeWidth: 0.08 },
  { type: 'path', d: 'M5.3 16 C5.8 19 5.7 23 5.1 26.5', fill: 'none', stroke: '#c4a26e', strokeWidth: 0.08 },
  { type: 'line', x1: 4, y1: 2.2, x2: 4, y2: 11.4, stroke: '#c4a26e', strokeWidth: 0.1 },
];

// ---------- uchiwa fan ----------
const uchiwa: ArtPart[] = [
  { type: 'path', d: 'M0 5 A5 5 0 1 1 10 5 A5 5 0 1 1 0 5 Z M4.55 9.4 L5.45 9.4 L5.45 14.6 Q5.45 15 5 15 Q4.55 15 4.55 14.6 Z' },
  { type: 'circle', cx: 5, cy: 5, r: 4.72, fill: '#efe5cf' },
  ...Array.from({ length: 25 }, (_, k): ArtPart => {
    const a = (Math.PI / 180) * (-150 + k * 12.5);
    return { type: 'line', x1: 5, y1: 9.3, x2: 5 + 4.65 * Math.sin(a), y2: 5 - 4.65 * Math.cos(a), stroke: '#c9b27a', strokeWidth: 0.05, opacity: 0.7 };
  }),
  { type: 'circle', cx: 6.4, cy: 3.4, r: 1.35, fill: '#b8423a' },
  { type: 'path', d: 'M1.2 6.6 Q3 5.6 4.6 6.6 Q6.4 7.6 8.8 6.4', fill: 'none', stroke: '#3f6ea8', strokeWidth: 0.28 },
  { type: 'path', d: 'M1.8 7.8 Q3.4 7 5 7.8 Q6.6 8.6 8.2 7.6', fill: 'none', stroke: '#3f6ea8', strokeWidth: 0.2 },
  { type: 'path', d: 'M4.1 9.6 Q5 8.9 5.9 9.6 L5.45 9.9 L4.55 9.9 Z', fill: '#b8a06a' },
  { type: 'line', x1: 5, y1: 10, x2: 5, y2: 14.7, stroke: '#b8a06a', strokeWidth: 0.12 },
];

// ---------- welded steel abstract ----------
const steel: ArtPart[] = [
  { type: 'path', d: poly([[0, 9], [14, 2], [19, 13], [5, 20]]) },
  { type: 'path', d: poly([[13, 11], [28, 5.5], [32.5, 17], [17, 24]]), fill: '#1f1f1f' },
  { type: 'circle', cx: 27.5, cy: 7, r: 7, fill: '#a3a6aa' },
  { type: 'circle', cx: 27.5, cy: 7, r: 3.2, fill: '#1f1f1f' },
  { type: 'circle', cx: 27.5, cy: 7, r: 1.4, fill: '#8a8d91' },
  { type: 'rect', x: 20, y: 18.4, w: 16, h: 1.3, fill: '#5a5d61' },
  { type: 'circle', cx: 8.5, cy: 10, r: 1.6, fill: '#1f1f1f' },
  { type: 'line', x1: 2.5, y1: 22.5, x2: 12.5, y2: 3, stroke: '#1f1f1f', strokeWidth: 0.55 },
  { type: 'line', x1: 21, y1: 1.5, x2: 29, y2: 22.5, stroke: '#6e7175', strokeWidth: 0.55 },
  { type: 'path', d: 'M10 21.5 Q22 15.5 34.5 22.5', fill: 'none', stroke: '#8a8d91', strokeWidth: 0.5 },
  { type: 'path', d: poly([[15.5, 13.5], [22, 11], [23.5, 15], [17, 17.5]]), fill: '#6e7175' },
  ...([
    [9.1, 9.1],
    [22.6, 5.8],
    [26.4, 15.8],
    [20.8, 18.4],
    [16.6, 12.3],
  ] as const).map(([cx, cy]): ArtPart => ({ type: 'circle', cx, cy, r: 0.45, fill: '#b7babf' })),
];

// ---------- carved mask ----------
const mask: ArtPart[] = [
  { type: 'path', d: 'M4.5 0 C7.2 0 9 2.2 9 5.5 C9 9 7.4 12.5 5.6 15.2 Q4.5 16.8 3.4 15.2 C1.6 12.5 0 9 0 5.5 C0 2.2 1.8 0 4.5 0 Z' },
  { type: 'path', d: 'M1.2 6.6 Q2.7 5.3 4.5 6.3 Q6.3 5.3 7.8 6.6 Q6.3 6.1 4.5 6.9 Q2.7 6.1 1.2 6.6 Z', fill: '#7a5538' },
  { type: 'ellipse', cx: 2.75, cy: 7.55, rx: 1.15, ry: 0.55, fill: '#7a5538' },
  { type: 'ellipse', cx: 6.25, cy: 7.55, rx: 1.15, ry: 0.55, fill: '#7a5538' },
  { type: 'path', d: 'M1.7 7.55 Q2.75 7.25 3.8 7.55 Q2.75 7.8 1.7 7.55 Z', fill: '#1a0f08' },
  { type: 'path', d: 'M5.2 7.55 Q6.25 7.25 7.3 7.55 Q6.25 7.8 5.2 7.55 Z', fill: '#1a0f08' },
  { type: 'path', d: 'M4.2 6.6 L4.8 6.6 L5.05 10.2 Q5.7 10.6 5.4 11 L3.6 11 Q3.3 10.6 3.95 10.2 Z', fill: '#7a5538' },
  { type: 'ellipse', cx: 4.05, cy: 10.85, rx: 0.2, ry: 0.12, fill: '#2a1a10' },
  { type: 'ellipse', cx: 4.95, cy: 10.85, rx: 0.2, ry: 0.12, fill: '#2a1a10' },
  { type: 'ellipse', cx: 4.5, cy: 12.7, rx: 0.95, ry: 0.5, fill: '#6b4a32' },
  { type: 'line', x1: 3.75, y1: 12.7, x2: 5.25, y2: 12.7, stroke: '#1a0f08', strokeWidth: 0.12 },
  ...[1.2, 2.2, 3.2, 4.2].map((y): ArtPart => ({ type: 'ellipse', cx: 4.5, cy: y, rx: 0.22, ry: 0.32, fill: '#7a5538' })),
  ...([
    [1.4, 9.2],
    [1.6, 9.9],
    [1.9, 10.6],
  ] as const).flatMap(([x, y]): ArtPart[] => [
    { type: 'line', x1: x, y1: y, x2: x + 0.9, y2: y, stroke: '#3b2619', strokeWidth: 0.14 },
    { type: 'line', x1: 9 - x, y1: y, x2: 9 - x - 0.9, y2: y, stroke: '#3b2619', strokeWidth: 0.14 },
  ]),
];

// ---------- antler mount ----------
const antlers: ArtPart[] = (() => {
  const beam = cubic([10.6, 10.8], [3, 11.8], [-1.9, 6.5], [1.7, 0.2], 20);
  const at = (t: number): Pt => beam[Math.round(t * 20)]!;
  const tine = (t: number, tip: Pt, bend: Pt): Pt[] => {
    const p = at(t);
    return cubic(p, [p[0] + (bend[0] - p[0]) * 0.5, p[1] + (bend[1] - p[1]) * 0.5], bend, tip, 10);
  };
  const tines: Array<{ pts: Pt[]; w: number }> = [
    { pts: tine(0.12, [8.9, 5.2], [8.4, 8.2]), w: 0.9 },
    { pts: tine(0.4, [5.6, 1.0], [4.4, 5.0]), w: 0.9 },
    { pts: tine(0.62, [4.0, 0.5], [2.9, 3.4]), w: 0.75 },
  ];
  const left: string[] = [taper(beam, 1.7, 0.4), ...tines.map((t) => taper(t.pts, t.w, 0.2))];
  const right: string[] = [taper(mirror(beam, 24), 1.7, 0.4), ...tines.map((t) => taper(mirror(t.pts, 24), t.w, 0.2))];
  const shield = 'M8.6 9.4 L15.4 9.4 Q15.6 13 13.6 14.6 Q12.6 15.3 12 16 Q11.4 15.3 10.4 14.6 Q8.4 13 8.6 9.4 Z';
  return [
    { type: 'path', d: shield, fill: '#7a5232' },
    { type: 'path', d: 'M9.3 10 L14.7 10 Q14.8 12.8 13.2 14 Q12.4 14.6 12 15.1 Q11.6 14.6 10.8 14 Q9.2 12.8 9.3 10 Z', fill: '#5c3d2a' },
    ...[...left, ...right].map((d): ArtPart => ({ type: 'path', d, fill: 'body', stroke: '#c4ae84', strokeWidth: 0.08 })),
    ...[...left, ...right].map((d): ArtPart => ({ type: 'path', d, fill: 'body' })),
    { type: 'ellipse', cx: 12, cy: 10.6, rx: 2.1, ry: 1.1, fill: '#e2d4b4' },
    { type: 'circle', cx: 10.5, cy: 10.6, r: 0.75, fill: '#cdb994' },
    { type: 'circle', cx: 13.5, cy: 10.6, r: 0.75, fill: '#cdb994' },
  ];
})();

// ---------- gilt bracket ----------
const bracket: ArtPart[] = [
  {
    type: 'path',
    d:
      'M0 0 H8 V0.8 H7.4 V1.4 C7.4 2.4 6.6 2.8 6 3.2 C5.4 3.8 5.4 5.5 5 6.5 C4.8 7 5 7.5 5 7.8 C5 8.4 4.7 8.6 4.6 8.8 C5.3 9.1 5 10 4 10 ' +
      'C3 10 2.7 9.1 3.4 8.8 C3.3 8.6 3 8.4 3 7.8 C3 7.5 3.2 7 3 6.5 C2.6 5.5 2.6 3.8 2 3.2 C1.4 2.8 0.6 2.4 0.6 1.4 V0.8 H0 Z',
  },
  { type: 'rect', x: 0.1, y: 0.12, w: 7.8, h: 0.2, fill: '#e6c86a' },
  { type: 'rect', x: 0.6, y: 0.8, w: 6.8, h: 0.16, fill: '#a8822a' },
  { type: 'circle', cx: 6.35, cy: 2.35, r: 0.62, fill: '#a8822a' },
  { type: 'circle', cx: 6.4, cy: 2.3, r: 0.32, fill: '#e6c86a' },
  { type: 'circle', cx: 1.65, cy: 2.35, r: 0.62, fill: '#a8822a' },
  { type: 'circle', cx: 1.6, cy: 2.3, r: 0.32, fill: '#e6c86a' },
  { type: 'path', d: 'M4 1.4 C5.4 2.2 5 4.4 4.4 6.6 Q4.2 7.4 4 7.8 Q3.8 7.4 3.6 6.6 C3 4.4 2.6 2.2 4 1.4 Z', fill: '#a8822a' },
  { type: 'path', d: 'M4 1.9 C4.5 3 4.4 5 4 7.2 C3.6 5 3.5 3 4 1.9 Z', fill: '#e6c86a' },
  { type: 'path', d: 'M2.6 1.5 Q3.4 2.6 3.1 3.6 M5.4 1.5 Q4.6 2.6 4.9 3.6', fill: 'none', stroke: '#a8822a', strokeWidth: 0.14 },
  { type: 'line', x1: 3.3, y1: 8.8, x2: 4.7, y2: 8.8, stroke: '#a8822a', strokeWidth: 0.16 },
  { type: 'ellipse', cx: 4, cy: 9.35, rx: 0.45, ry: 0.35, fill: '#e6c86a' },
];

export const ART: ObjectArtSet = {
  // Curtis Jeré-style sunburst: a brass hub of stacked discs, dozens of brass rods of three lengths, small brass balls on some tips.
  'sculpture-sunburst-brass-36': { w: 36, h: 36, parts: sunburst },
  // A flock of cut-metal birds with swept-up wings, rising from lower left to upper right and growing as they climb.
  'sculpture-birds-flight-40x20': {
    w: 40,
    h: 20,
    parts: [
      bird(3, 19.1, 3, 'body'),
      bird(10, 14.5, 3.5, 'body'),
      bird(20, 17, 2.5, '#a06a36'),
      bird(17.5, 11.5, 4, 'body'),
      bird(29, 13, 3, '#6e4423'),
      bird(25.5, 7.5, 4.5, 'body'),
      bird(34, 3, 6, 'body'),
    ],
  },
  // Paul Evans / Jeré brutalist wall panel: three welded bronze sections of torch-cut plates, slabs and drip welds.
  'sculpture-brutalist-panel-48x16': { w: 48, h: 16, parts: brutalist },
  // Square carved wood panel: a 4x4 grid of pyramid facets, raised and sunk in a checkerboard, so light catches alternate cells.
  'sculpture-wood-relief-24': { w: 24, h: 24, parts: woodRelief },
  // Cream glazed relief tile: raised border, quarter-round corners, a central boss with spokes.
  'sculpture-ceramic-tile-8': { w: 8, h: 8, parts: tile },
  // White plaster scallop shell: a ribbed fan with a scalloped rim, closing to a hinge with two small ears.
  'sculpture-plaster-shell-14': { w: 14, h: 14, parts: shell },
  // Round white plaster disc carved with off-centre concentric ripples.
  'sculpture-plaster-disc-20': { w: 20, h: 20, parts: disc },
  // Pale carved wood paddle: a slim handle with a hanging hole above a long rounded blade with a soft centre ridge.
  'sculpture-wood-paddle-8x30': { w: 8, h: 30, parts: paddle },
  // Japanese uchiwa: a round paper face on fine bamboo ribs, painted with a red sun and blue waves, on a straight bamboo handle.
  'sculpture-uchiwa-fan-10x15': { w: 10, h: 15, parts: uchiwa },
  // Welded steel abstract: overlapping gray and black plates, a ring disc, a crossbar and welded rods.
  'sculpture-welded-steel-36x24': { w: 36, h: 24, parts: steel },
  // Dark carved African-style mask: long oval face, heavy brow, slit eyes, long thin nose, small pursed mouth, scarification marks.
  'sculpture-mask-carved-9x16': { w: 9, h: 16, parts: mask },
  // Pair of cream deer antlers on a skull cap, mounted on a dark wood shield plaque.
  'sculpture-antlers-24x16': { w: 24, h: 16, parts: antlers },
  // Gilt carved wall bracket: a flat moulded shelf over volute scrolls and an acanthus leaf, ending in an acorn drop.
  'sculpture-gilt-bracket-8x10': { w: 8, h: 10, parts: bracket },
};
