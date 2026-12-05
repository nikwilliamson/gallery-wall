import type { ArtColor, ArtPart, ObjectArtSet } from './types';

const r2 = (n: number) => Math.round(n * 100) / 100;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** A pointed leaf from base (bx, by) toward `deg` (0 = straight up, clockwise), `len` long and about `wid` across. */
function leaf(bx: number, by: number, deg: number, len: number, wid: number, fill: ArtColor, opacity?: number): ArtPart {
  const dx = Math.sin(rad(deg));
  const dy = -Math.cos(rad(deg));
  const nx = -dy;
  const ny = dx;
  const w = wid * 0.68;
  const p = (along: number, side: number) => `${r2(bx + dx * len * along + nx * side)},${r2(by + dy * len * along + ny * side)}`;
  return {
    type: 'path',
    d: `M${p(0, 0)} C${p(0.15, w)} ${p(0.7, w * 0.9)} ${p(1, 0)} C${p(0.7, -w * 0.9)} ${p(0.15, -w)} ${p(0, 0)} Z`,
    fill,
    ...(opacity === undefined ? {} : { opacity }),
  };
}

/** A heart-shaped pothos leaf hanging from (bx, by) toward `deg`. */
function heart(bx: number, by: number, deg: number, len: number, fill: ArtColor): ArtPart {
  const dx = Math.sin(rad(deg));
  const dy = -Math.cos(rad(deg));
  const nx = -dy;
  const ny = dx;
  const w = len * 0.62;
  const p = (along: number, side: number) => `${r2(bx + dx * len * along + nx * side)},${r2(by + dy * len * along + ny * side)}`;
  return {
    type: 'path',
    d: `M${p(0.08, 0)} C${p(-0.12, w * 0.6)} ${p(0.25, w * 1.05)} ${p(0.55, w * 0.7)} C${p(0.75, w * 0.45)} ${p(0.9, w * 0.15)} ${p(1, 0)} C${p(0.9, -w * 0.15)} ${p(0.75, -w * 0.45)} ${p(0.55, -w * 0.7)} C${p(0.25, -w * 1.05)} ${p(-0.12, -w * 0.6)} ${p(0.08, 0)} Z`,
    fill,
  };
}

/** A forked staghorn frond: a tapered strap that splits in two, `depth` times. */
function antler(bx: number, by: number, deg: number, len: number, wid: number, depth: number, fill: ArtColor): ArtPart[] {
  const dx = Math.sin(rad(deg));
  const dy = -Math.cos(rad(deg));
  const nx = -dy;
  const ny = dx;
  const tw = wid * 0.62;
  const tx = bx + dx * len;
  const ty = by + dy * len;
  const pt = (x: number, y: number) => `${r2(x)},${r2(y)}`;
  const strap: ArtPart = {
    type: 'path',
    d: `M${pt(bx + (nx * wid) / 2, by + (ny * wid) / 2)} Q${pt(bx + dx * len * 0.5 + nx * wid * 0.55, by + dy * len * 0.5 + ny * wid * 0.55)} ${pt(tx + (nx * tw) / 2, ty + (ny * tw) / 2)} Q${pt(tx + dx * tw * 0.7, ty + dy * tw * 0.7)} ${pt(tx - (nx * tw) / 2, ty - (ny * tw) / 2)} Q${pt(bx + dx * len * 0.5 - nx * wid * 0.55, by + dy * len * 0.5 - ny * wid * 0.55)} ${pt(bx - (nx * wid) / 2, by - (ny * wid) / 2)} Z`,
    fill,
  };
  if (depth <= 0) return [strap];
  const back = tw * 0.4;
  const sx = tx - dx * back;
  const sy = ty - dy * back;
  return [strap, ...antler(sx, sy, deg - 24, len * 0.55, tw, depth - 1, fill), ...antler(sx, sy, deg + 24, len * 0.55, tw, depth - 1, fill)];
}

export const ART: ObjectArtSet = {
  // Mid-century ceramic half-cylinder planter: a white glazed half-tube flat to the wall, pothos spilling over the rim and trailing.
  'plant-wall-planter-cylinder-6': {
    w: 6,
    h: 6,
    parts: [
      { type: 'path', d: 'M0.9,2.6 L5.1,2.6 L5.1,5.3 Q5.1,6 4.4,6 L1.6,6 Q0.9,6 0.9,5.3 Z', fill: 'body' },
      { type: 'rect', x: 3.9, y: 2.9, w: 0.6, h: 2.8, rx: 0.3, fill: '#ffffff', opacity: 0.8 },
      { type: 'rect', x: 1.1, y: 2.9, w: 0.5, h: 2.8, rx: 0.25, fill: '#d9d6cd', opacity: 0.7 },
      heart(3.2, 2.7, -8, 2.7, '#4f8a4f'),
      heart(2.4, 2.7, -40, 2.4, '#5a8f5a'),
      heart(3.8, 2.7, 35, 2.5, '#6aa36a'),
      heart(4.5, 2.6, 75, 1.5, '#5a8f5a'),
      { type: 'rect', x: 0.8, y: 2.4, w: 4.4, h: 0.45, rx: 0.2, fill: '#e8e6df' },
      { type: 'path', d: 'M1.4,2.7 C0.6,3.2 0.9,4.2 0.6,5.4', fill: 'none', stroke: '#3f6f3f', strokeWidth: 0.12 },
      heart(1.3, 2.75, -150, 1.35, '#5a8f5a'),
      heart(0.95, 3.9, -120, 1.05, '#6aa36a'),
      heart(0.7, 5, -165, 1.0, '#4f8a4f'),
      heart(4.7, 2.75, 155, 1.2, '#6aa36a'),
    ],
  },

  // Staghorn fern mounted on a wooden plank: a round moss-covered shield frond at the centre, forked antler fronds splaying out.
  'plant-staghorn-12x16': {
    w: 12,
    h: 16,
    parts: [
      { type: 'rect', x: 2.6, y: 2.4, w: 6.8, h: 11.2, rx: 0.4, fill: '#a0703f' },
      ...[4.4, 6.6].map((x) => ({ type: 'line', x1: x, y1: 2.6, x2: x, y2: 13.4, stroke: '#7d5530', strokeWidth: 0.08 }) as const),
      { type: 'circle', cx: 6, cy: 3.2, r: 0.18, fill: '#5c3d2a' },
      ...antler(5.5, 7.4, -24, 4.55, 1.8, 2, '#6f9a5a'),
      ...antler(6.5, 7.4, 26, 4.45, 1.8, 2, '#5f8a4c'),
      ...antler(5.2, 9, -116, 3.27, 1.6, 2, '#6f9a5a'),
      ...antler(6.8, 9, 118, 3.29, 1.6, 2, '#5f8a4c'),
      ...antler(5.6, 10, 194, 3.62, 1.7, 2, '#6f9a5a'),
      ...antler(6.5, 10, 166, 3.3, 1.5, 2, '#5f8a4c'),
      { type: 'ellipse', cx: 6, cy: 8.7, rx: 3.1, ry: 2.8, fill: '#9a9a5a' },
      { type: 'path', d: 'M3.6,8.4 C4.4,6.6 7.6,6.6 8.4,8.4', fill: 'none', stroke: '#7a7a44', strokeWidth: 0.18 },
      { type: 'path', d: 'M3.8,9.8 C4.8,8.6 7.2,8.6 8.2,9.8', fill: 'none', stroke: '#7a7a44', strokeWidth: 0.18 },
      { type: 'ellipse', cx: 6, cy: 10.9, rx: 1.9, ry: 0.7, fill: '#5d6b35' },
    ],
  },

  // Thin brass hoop on a nail with a silvery-green tillandsia air plant cradled in its bottom curve.
  'plant-airplant-ring-8': {
    w: 8,
    h: 8,
    parts: [
      { type: 'circle', cx: 4, cy: 4, r: 3.82, fill: 'none', stroke: 'body', strokeWidth: 0.36 },
      { type: 'line', x1: 3.1, y1: 0.55, x2: 4.9, y2: 0.55, stroke: '#a8822c', strokeWidth: 0.12 },
      ...[-62, -40, -18, 0, 20, 42, 64].map((deg, k) => leaf(4, 7.2, deg, k % 2 ? 2.6 : 3.3, 0.5, k % 2 ? '#9db59a' : '#87a685')),
      ...[-82, -50, 52, 84].map((deg) => leaf(4, 7.3, deg, 2.1, 0.45, '#b5c7b0')),
      { type: 'ellipse', cx: 4, cy: 7.25, rx: 0.75, ry: 0.42, fill: '#7d9a6f' },
    ],
  },

  // Minimal white ceramic wall bud vase: a flat-backed teardrop with a narrow neck, a sprig of eucalyptus and one small bloom.
  'plant-bud-vase-wall-4x10': {
    w: 4,
    h: 10,
    parts: [
      { type: 'path', d: 'M1.45,3.9 L2.55,3.9 C2.55,5.3 4,6.1 4,8 C4,9.3 3.1,10 2,10 C0.9,10 0,9.3 0,8 C0,6.1 1.45,5.3 1.45,3.9 Z', fill: 'body' },
      { type: 'path', d: 'M2,4.2 C1.9,2.8 1.3,1.8 0.9,0.9', fill: 'none', stroke: '#6d8b5a', strokeWidth: 0.09 },
      { type: 'path', d: 'M2.05,4.2 C2.2,2.9 2.9,1.8 3.3,1', fill: 'none', stroke: '#6d8b5a', strokeWidth: 0.09 },
      ...[
        [1.9, 3.3, -70],
        [1.75, 2.6, 60],
        [1.45, 1.9, -75],
        [1.25, 1.4, 55],
        [2.3, 3.1, 75],
        [2.55, 2.4, -60],
        [2.85, 1.8, 80],
      ].map(([x, y, deg]) => ({ type: 'ellipse', cx: r2(x! + 0.45 * Math.sin(rad(deg!))), cy: r2(y! - 0.45 * Math.cos(rad(deg!))), rx: 0.36, ry: 0.36, fill: '#8fa88a' }) as const),
      ...Array.from({ length: 5 }, (_, k) => {
        const a = (k * 2 * Math.PI) / 5;
        return { type: 'circle', cx: r2(0.82 + 0.38 * Math.sin(a)), cy: r2(0.68 - 0.38 * Math.cos(a)), r: 0.3, fill: '#e7b9a8' } as const;
      }),
      { type: 'circle', cx: 0.82, cy: 0.68, r: 0.17, fill: '#c9a03a' },
      { type: 'circle', cx: 3.35, cy: 0.9, r: 0.22, fill: '#d6c6a0' },
      { type: 'ellipse', cx: 2, cy: 3.95, rx: 0.55, ry: 0.13, fill: '#d9d6cd' },
      { type: 'circle', cx: 2, cy: 6.3, r: 0.17, fill: '#b9b4a6' },
      { type: 'path', d: 'M0.65,7.4 C0.7,6.7 1.1,6.1 1.5,5.7', fill: 'none', stroke: '#ffffff', strokeWidth: 0.16, opacity: 0.9 },
    ],
  },

  // Japanese bamboo hanging vase: a cut culm with nodes and a window carved in front, a camellia sprig leaning out of it.
  'plant-bamboo-ikebana-4x14': {
    w: 4,
    h: 14,
    parts: [
      { type: 'rect', x: 0.8, y: 0, w: 2.4, h: 14, rx: 0.25, fill: 'body' },
      { type: 'rect', x: 2.5, y: 0.2, w: 0.35, h: 13.6, fill: '#e6cfa4', opacity: 0.8 },
      { type: 'rect', x: 1.05, y: 0.2, w: 0.3, h: 13.6, fill: '#b8955f', opacity: 0.6 },
      ...[0.8, 9.6, 13.2].map((y) => ({ type: 'rect', x: 0.75, y, w: 2.5, h: 0.32, rx: 0.15, fill: '#a98858' }) as const),
      { type: 'circle', cx: 2, cy: 1.8, r: 0.18, fill: '#3d2f1f' },
      { type: 'path', d: 'M1.15,7.6 L1.15,4.6 Q1.15,3.6 2,3.6 Q2.85,3.6 2.85,4.6 L2.85,7.6 Z', fill: '#3d2f1f' },
      { type: 'path', d: 'M1.9,7.2 C1.6,5.6 1.1,4.6 0.6,3.6', fill: 'none', stroke: '#4a3a24', strokeWidth: 0.12 },
      { type: 'path', d: 'M2.1,7.2 C2.4,6.2 3,5.6 3.5,5.3', fill: 'none', stroke: '#4a3a24', strokeWidth: 0.1 },
      leaf(1.2, 4.9, -60, 1.3, 0.6, '#3f6b3a'),
      leaf(1.6, 6.0, -105, 1.45, 0.65, '#4f7d45'),
      leaf(2.7, 5.9, 60, 1.35, 0.6, '#3f6b3a'),
      leaf(3.0, 5.5, 25, 1.0, 0.5, '#4f7d45'),
      { type: 'circle', cx: 0.75, cy: 3.4, r: 0.6, fill: '#b8423a' },
      { type: 'circle', cx: 0.75, cy: 3.4, r: 0.22, fill: '#e0b84a' },
    ],
  },

  // Dried wreath on a grapevine base: round silver-sage eucalyptus leaves mixed with slender dark olive leaves.
  'plant-dried-wreath-20': {
    w: 20,
    h: 20,
    parts: [
      { type: 'path', d: 'M10,1.2 A8.8,8.8 0 1 1 9.99,1.2 Z M10,3.6 A6.4,6.4 0 1 0 10.01,3.6 Z', evenOdd: true, fill: '#7a6a4f' },
      ...Array.from({ length: 30 }, (_, k) => {
        const a = (k * 2 * Math.PI) / 30;
        return { type: 'circle', cx: r2(10 + 8.85 * Math.sin(a)), cy: r2(10 - 8.85 * Math.cos(a)), r: 1.1, fill: k % 3 ? '#9fb39a' : '#87a08a' } as const;
      }),
      ...Array.from({ length: 26 }, (_, k) => {
        const a = ((k + 0.5) * 2 * Math.PI) / 26;
        return { type: 'circle', cx: r2(10 + 6.9 * Math.sin(a)), cy: r2(10 - 6.9 * Math.cos(a)), r: 0.95, fill: k % 2 ? '#a9bca4' : '#8fa88e' } as const;
      }),
      ...Array.from({ length: 28 }, (_, k) => {
        const a = (k * 360) / 28;
        const bx = 10 + 7.3 * Math.sin(rad(a));
        const by = 10 - 7.3 * Math.cos(rad(a));
        return leaf(bx, by, a + (k % 2 ? 60 : 120), 2.5, 0.55, k % 3 === 0 ? '#9fae8c' : k % 2 ? 'body' : '#6b7d4f');
      }),
      ...Array.from({ length: 16 }, (_, k) => {
        const a = (k * 2 * Math.PI) / 16 + 0.12;
        return { type: 'circle', cx: r2(10 + 7.95 * Math.sin(a)), cy: r2(10 - 7.95 * Math.cos(a)), r: 0.75, fill: '#b3c2ad' } as const;
      }),
    ],
  },
};
