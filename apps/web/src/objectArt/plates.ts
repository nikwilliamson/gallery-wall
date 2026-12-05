import type { ArtPart, ObjectArtSet } from './types';

const f = (n: number): string => n.toFixed(3);

/** A pointed petal or leaf from (cx, cy), `len` long, `width` across, at `angle` radians clockwise from up. */
function petal(cx: number, cy: number, len: number, width: number, angle: number): string {
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const tx = cx + len * s;
  const ty = cy - len * c;
  const mx = cx + 0.5 * len * s;
  const my = cy - 0.5 * len * c;
  const px = c * width;
  const py = s * width;
  return `M${f(cx)} ${f(cy)} Q${f(mx + px)} ${f(my + py)} ${f(tx)} ${f(ty)} Q${f(mx - px)} ${f(my - py)} ${f(cx)} ${f(cy)} Z`;
}

/** `n` points evenly round a circle, the first straight up, offset by `phase` radians. */
function around<T>(n: number, cx: number, cy: number, r: number, make: (x: number, y: number, a: number, k: number) => T, phase = 0): T[] {
  return Array.from({ length: n }, (_, k) => {
    const a = phase + (k * 2 * Math.PI) / n;
    return make(cx + r * Math.sin(a), cy - r * Math.cos(a), a, k);
  });
}

/** A scalloped outline with `n` bumps whose crests reach radius `peak` (one crest straight up). */
function scallop(cx: number, cy: number, peak: number, valley: number, n: number): string {
  const step = (2 * Math.PI) / n;
  const ctrl = 2 * peak - valley * Math.cos(step / 2);
  const pt = (r: number, a: number) => `${f(cx + r * Math.sin(a))} ${f(cy - r * Math.cos(a))}`;
  let d = `M${pt(valley, -step / 2)}`;
  for (let k = 0; k < n; k++) {
    const a = k * step;
    d += ` Q${pt(ctrl, a)} ${pt(valley, a + step / 2)}`;
  }
  return `${d} Z`;
}

/** A small deterministic pseudo-random sequence, for speckles. */
function rand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const speckles = (): ArtPart[] => {
  const r = rand(7);
  return Array.from({ length: 46 }, () => {
    const a = r() * 2 * Math.PI;
    const d = Math.sqrt(r()) * 4.5;
    return { type: 'circle', cx: 5 + d * Math.sin(a), cy: 5 - d * Math.cos(a), r: 0.035 + r() * 0.05, fill: '#6b5a48', opacity: 0.8 } as const;
  });
};

const glazeEdge = (): string => {
  const pts = Array.from({ length: 60 }, (_, k) => {
    const a = (k * 2 * Math.PI) / 60;
    const r = 4.45 + 0.08 * Math.sin(5 * a) + 0.06 * Math.sin(3 * a + 1);
    return `${f(5 + r * Math.sin(a))} ${f(5 - r * Math.cos(a))}`;
  });
  return `M${pts.join(' L')} Z`;
};

export const ART: ObjectArtSet = {
  // Blue-and-white porcelain plate: blue rim, a ring of dots, a blue flower medallion in the white well.
  'plate-blue-white-10': {
    w: 10,
    h: 10,
    parts: [
      { type: 'circle', cx: 5, cy: 5, r: 5 },
      { type: 'circle', cx: 5, cy: 5, r: 4.6, fill: '#f6f5f1' },
      ...around(16, 5, 5, 4.12, (x, y) => ({ type: 'circle', cx: x, cy: y, r: 0.2, fill: 'body' }) as const),
      { type: 'circle', cx: 5, cy: 5, r: 3.5, fill: 'none', stroke: 'body', strokeWidth: 0.08 },
      ...around(6, 5, 5, 0, (_x, _y, a) => ({ type: 'path', d: petal(5, 5, 2.5, 0.9, a), fill: 'body' }) as const),
      ...around(6, 5, 5, 2.2, (x, y) => ({ type: 'circle', cx: x, cy: y, r: 0.22, fill: 'body' }) as const, Math.PI / 6),
      { type: 'circle', cx: 5, cy: 5, r: 0.55, fill: '#f6f5f1', stroke: 'body', strokeWidth: 0.12 },
    ],
  },

  // Large Kraak-style blue-and-white charger: blue edge, panelled rim, an eight-petal lotus in a ringed well.
  'plate-blue-white-charger-14': {
    w: 14,
    h: 14,
    parts: [
      { type: 'circle', cx: 7, cy: 7, r: 7 },
      { type: 'circle', cx: 7, cy: 7, r: 6.7, fill: '#f6f5f1' },
      ...around(8, 7, 7, 4.75, (x, y, a) => ({ type: 'path', d: petal(x, y, 1.8, 0.75, a), fill: 'body' }) as const),
      ...around(8, 7, 7, 5.35, (x, y, a) => ({ type: 'path', d: petal(x, y, 0.7, 0.16, a), fill: '#f6f5f1' }) as const),
      ...around(8, 7, 7, 5.75, (x, y) => ({ type: 'circle', cx: x, cy: y, r: 0.3, fill: 'body' }) as const, Math.PI / 8),
      { type: 'circle', cx: 7, cy: 7, r: 4.5, fill: 'none', stroke: 'body', strokeWidth: 0.16 },
      { type: 'circle', cx: 7, cy: 7, r: 3.6, fill: 'none', stroke: 'body', strokeWidth: 0.06 },
      ...around(8, 7, 7, 0, (_x, _y, a) => ({ type: 'path', d: petal(7, 7, 3.1, 1.0, a), fill: 'body', opacity: 0.85 }) as const, Math.PI / 8),
      ...around(8, 7, 7, 0, (_x, _y, a) => ({ type: 'path', d: petal(7, 7, 2.1, 0.6, a), fill: 'body' }) as const),
      { type: 'circle', cx: 7, cy: 7, r: 0.7, fill: '#f6f5f1', stroke: 'body', strokeWidth: 0.14 },
    ],
  },

  // Green transferware plate: white body, green banded rim, a botanical sprig with leaves and blooms.
  'plate-botanical-9': {
    w: 9,
    h: 9,
    parts: [
      { type: 'circle', cx: 4.5, cy: 4.5, r: 4.5, fill: '#f6f5f1' },
      { type: 'circle', cx: 4.5, cy: 4.5, r: 4.2, fill: 'none', stroke: 'body', strokeWidth: 0.14 },
      { type: 'circle', cx: 4.5, cy: 4.5, r: 3.85, fill: 'none', stroke: 'body', strokeWidth: 0.05 },
      ...around(20, 4.5, 4.5, 4.02, (_x, _y, a) => ({ type: 'path', d: petal(4.5 + 4.02 * Math.sin(a), 4.5 - 4.02 * Math.cos(a), 0.3, 0.12, a + Math.PI / 2), fill: 'body' }) as const),
      { type: 'path', d: 'M4.6 7.2 C4.3 6.1 4.8 4.6 4.4 2.5', fill: 'none', stroke: 'body', strokeWidth: 0.09 },
      { type: 'path', d: 'M4.5 5.2 C5.2 4.8 5.8 4.5 6.1 3.8', fill: 'none', stroke: 'body', strokeWidth: 0.07 },
      { type: 'path', d: petal(4.55, 6.4, 1.3, 0.45, -1.1), fill: 'body' },
      { type: 'path', d: petal(4.6, 5.9, 1.2, 0.42, 1.2), fill: 'body' },
      { type: 'path', d: petal(4.55, 4.7, 1.1, 0.38, -1.0), fill: 'body' },
      { type: 'path', d: petal(4.45, 3.6, 0.9, 0.32, 0.9), fill: 'body' },
      ...around(5, 4.4, 2.5, 0, (_x, _y, a) => ({ type: 'path', d: petal(4.4, 2.5, 0.65, 0.3, a), fill: 'body', opacity: 0.85 }) as const),
      { type: 'circle', cx: 4.4, cy: 2.5, r: 0.16, fill: '#e0a83a' },
      ...around(5, 6.1, 3.8, 0, (_x, _y, a) => ({ type: 'path', d: petal(6.1, 3.8, 0.45, 0.22, a), fill: 'body', opacity: 0.85 }) as const, 0.3),
      { type: 'circle', cx: 6.1, cy: 3.8, r: 0.11, fill: '#e0a83a' },
    ],
  },

  // White scalloped-edge dessert plate with a gilt line following the scallops and a plain well.
  'plate-scalloped-8': {
    w: 8,
    h: 8,
    parts: [
      { type: 'path', d: scallop(4, 4, 4, 3.72, 20) },
      { type: 'path', d: scallop(4, 4, 3.72, 3.46, 20), fill: 'none', stroke: '#c9a03a', strokeWidth: 0.07 },
      { type: 'circle', cx: 4, cy: 4, r: 2.6, fill: '#ecebe6' },
      { type: 'circle', cx: 4, cy: 4, r: 2.45, fill: '#f6f5f1' },
      { type: 'circle', cx: 4, cy: 4, r: 2.75, fill: 'none', stroke: '#c9a03a', strokeWidth: 0.04 },
    ],
  },

  // Fornasetti-style face plate: white ground, black rim lines, a woman's face in black line with dark hair.
  'plate-face-illustrated-10': {
    w: 10,
    h: 10,
    parts: [
      { type: 'circle', cx: 5, cy: 5, r: 5 },
      { type: 'circle', cx: 5, cy: 5, r: 4.65, fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.12 },
      { type: 'circle', cx: 5, cy: 5, r: 4.4, fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.04 },
      { type: 'path', d: 'M4.3 7.9 L4.25 9.0 M5.7 7.9 L5.75 9.0', fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.07 },
      { type: 'ellipse', cx: 5, cy: 5.3, rx: 2.05, ry: 2.85, fill: '#f6f5f1', stroke: '#1f1f1f', strokeWidth: 0.08 },
      { type: 'path', d: 'M2.65 5.6 C2.2 2.6 3.6 1.5 5 1.5 C6.4 1.5 7.8 2.6 7.35 5.6 C7.1 4.0 6.3 3.0 5 3.25 C3.7 3.0 2.9 4.0 2.65 5.6 Z', fill: '#1f1f1f' },
      { type: 'path', d: 'M5 1.55 C4.95 2.2 5.0 2.8 5.0 3.25', fill: 'none', stroke: '#f6f5f1', strokeWidth: 0.07 },
      { type: 'path', d: 'M4.7 1.9 C3.9 2.0 3.3 2.6 3.0 3.6 M5.3 1.9 C6.1 2.0 6.7 2.6 7.0 3.6', fill: 'none', stroke: '#6b6b6b', strokeWidth: 0.04 },
      { type: 'path', d: 'M3.65 4.3 Q4.1 3.95 4.6 4.22 M5.4 4.22 Q5.9 3.95 6.35 4.3', fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.09 },
      { type: 'path', d: 'M3.7 4.82 Q4.12 4.48 4.58 4.82 Q4.12 5.02 3.7 4.82 Z M6.3 4.82 Q5.88 4.48 5.42 4.82 Q5.88 5.02 6.3 4.82 Z', fill: '#f6f5f1', stroke: '#1f1f1f', strokeWidth: 0.06 },
      { type: 'circle', cx: 4.13, cy: 4.77, r: 0.13, fill: '#1f1f1f' },
      { type: 'circle', cx: 5.87, cy: 4.77, r: 0.13, fill: '#1f1f1f' },
      { type: 'path', d: 'M5.05 4.95 L4.85 6.0 Q5.0 6.15 5.25 6.05', fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.06 },
      { type: 'path', d: 'M4.4 6.75 Q4.7 6.5 5 6.65 Q5.3 6.5 5.6 6.75 Q5.0 6.85 4.4 6.75 Z', fill: '#1f1f1f' },
      { type: 'path', d: 'M4.45 6.82 Q5.0 7.25 5.55 6.82 Z', fill: '#1f1f1f', opacity: 0.75 },
    ],
  },

  // 1950s abstract ceramic plate: dark teal rim, cream ground, biomorphic boomerang and dots in orange, mustard, blue, red.
  'plate-mcm-abstract-10': {
    w: 10,
    h: 10,
    parts: [
      { type: 'circle', cx: 5, cy: 5, r: 5, fill: '#2e5d5a' },
      { type: 'circle', cx: 5, cy: 5, r: 4.55, fill: '#efe5cf' },
      { type: 'circle', cx: 6.6, cy: 5.6, r: 1.3, fill: '#e0a83a' },
      { type: 'path', d: 'M2.2 4.0 Q4.0 2.2 6.6 2.6 Q5.0 3.2 4.4 4.4 Q3.4 4.0 2.2 4.0 Z', fill: '#d9773a' },
      { type: 'path', d: 'M2.6 6.2 C2.8 5.2 4.2 5.0 4.6 5.9 C5.0 6.8 4.6 7.8 3.6 7.6 C2.9 7.5 2.5 6.9 2.6 6.2 Z', fill: '#3f6ea8' },
      { type: 'circle', cx: 5.4, cy: 7.7, r: 0.5, fill: '#b8423a' },
      { type: 'path', d: 'M3.1 8.4 L7.7 3.0 M7.2 7.8 L8.2 6.7 M7.6 8.1 L8.5 7.1', fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.09 },
      ...[[6.0, 3.9], [3.2, 3.0], [8.0, 4.6], [4.2, 8.6], [2.0, 5.2]].map(([x, y]) => ({ type: 'circle', cx: x!, cy: y!, r: 0.14, fill: '#1f1f1f' }) as const),
    ],
  },

  // Japandi handmade stoneware plate: cream glaze with a wobbly edge over a raw stone rim, iron speckles.
  'plate-stoneware-speckled-10': {
    w: 10,
    h: 10,
    parts: [
      { type: 'circle', cx: 5, cy: 5, r: 5, fill: '#c9c3b8' },
      { type: 'path', d: glazeEdge(), fill: 'body' },
      { type: 'circle', cx: 5, cy: 5, r: 3.0, fill: 'none', stroke: '#d9ccb0', strokeWidth: 0.12 },
      { type: 'circle', cx: 5, cy: 5, r: 1.6, fill: 'none', stroke: '#e0d4ba', strokeWidth: 0.08 },
      ...speckles(),
    ],
  },

  // White ironstone oval platter: plain oval, a raised rim and a softly shadowed well.
  'plate-ironstone-platter-16x12': {
    w: 16,
    h: 12,
    parts: [
      { type: 'ellipse', cx: 8, cy: 6, rx: 8, ry: 6 },
      { type: 'ellipse', cx: 8, cy: 6, rx: 7.55, ry: 5.55, fill: 'none', stroke: '#e3e0d6', strokeWidth: 0.12 },
      { type: 'ellipse', cx: 8, cy: 6, rx: 6.0, ry: 4.3, fill: '#ecebe4' },
      { type: 'ellipse', cx: 8.15, cy: 6.12, rx: 5.75, ry: 4.08, fill: '#f6f5f1' },
      { type: 'ellipse', cx: 8, cy: 6, rx: 6.0, ry: 4.3, fill: 'none', stroke: '#d9d6cc', strokeWidth: 0.07 },
    ],
  },

  // Round silver serving tray: gadrooned edge, raised rim, a flat centre with an engraved border and cartouche.
  'plate-silver-tray-14': {
    w: 14,
    h: 14,
    parts: [
      { type: 'circle', cx: 7, cy: 7, r: 7 },
      ...around(48, 7, 7, 6.2, (x, y, a) => ({ type: 'line', x1: x, y1: y, x2: 7 + 6.85 * Math.sin(a), y2: 7 - 6.85 * Math.cos(a), stroke: '#868a90', strokeWidth: 0.16 }) as const),
      ...around(48, 7, 7, 6.2, (x, y, a) => ({ type: 'line', x1: x, y1: y, x2: 7 + 6.8 * Math.sin(a), y2: 7 - 6.8 * Math.cos(a), stroke: '#e1e3e6', strokeWidth: 0.12 }) as const, Math.PI / 48),
      { type: 'circle', cx: 7, cy: 7, r: 6.15, fill: '#9a9ea4' },
      { type: 'circle', cx: 7, cy: 7, r: 5.85, fill: '#c6c9cd' },
      { type: 'circle', cx: 7, cy: 7, r: 5.2, fill: 'none', stroke: '#8f9399', strokeWidth: 0.05 },
      ...around(32, 7, 7, 4.9, (x, y) => ({ type: 'circle', cx: x, cy: y, r: 0.08, fill: '#8f9399' }) as const),
      { type: 'circle', cx: 7, cy: 7, r: 4.6, fill: 'none', stroke: '#8f9399', strokeWidth: 0.05 },
      { type: 'path', d: 'M7 5.4 C7.8 5.4 8.0 6.2 8.6 6.2 C8.6 6.8 8.6 7.2 8.6 7.8 C8.0 7.8 7.8 8.6 7 8.6 C6.2 8.6 6.0 7.8 5.4 7.8 C5.4 7.2 5.4 6.8 5.4 6.2 C6.0 6.2 6.2 5.4 7 5.4 Z', fill: 'none', stroke: '#8f9399', strokeWidth: 0.07 },
      { type: 'path', d: 'M2.9 4.6 L4.6 2.9 M3.2 5.8 L5.8 3.2', fill: 'none', stroke: '#ffffff', strokeWidth: 0.18, opacity: 0.7 },
    ],
  },
};
