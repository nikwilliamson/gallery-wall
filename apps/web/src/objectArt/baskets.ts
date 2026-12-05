import type { ArtPart, ObjectArtSet } from './types';

const f = (n: number): string => n.toFixed(3);
const pt = (cx: number, cy: number, r: number, a: number): string => `${f(cx + r * Math.sin(a))} ${f(cy - r * Math.cos(a))}`;

/** A ring of `n` triangles with bases on radius `r1` and tips on radius `r2` (tips straight up first, shifted by `phase`). */
function triangles(cx: number, cy: number, n: number, r1: number, r2: number, phase = 0): string {
  const half = Math.PI / n;
  return Array.from({ length: n }, (_, k) => {
    const a = phase + k * 2 * half;
    return `M${pt(cx, cy, r1, a - half)} L${pt(cx, cy, r2, a)} L${pt(cx, cy, r1, a + half)} Z`;
  }).join(' ');
}

/** Concentric circles from `from` to `to` every `step`, as one path (for coil and weave texture). */
function rings(cx: number, cy: number, from: number, to: number, step: number): string {
  let d = '';
  for (let r = from; r <= to + 1e-6; r += step) {
    d += `M${f(cx - r)} ${f(cy)} A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)} A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)} `;
  }
  return d.trim();
}

/** `n` short radial ticks between radii `r1` and `r2`, as one path. */
function ticks(cx: number, cy: number, n: number, r1: number, r2: number, phase = 0): string {
  return Array.from({ length: n }, (_, k) => {
    const a = phase + (k * 2 * Math.PI) / n;
    return `M${pt(cx, cy, r1, a)} L${pt(cx, cy, r2, a)}`;
  }).join(' ');
}

/** A scalloped outline with `n` soft lobes whose crests reach radius `peak` (one crest straight up). */
function scallop(cx: number, cy: number, peak: number, valley: number, n: number, phase = 0): string {
  const step = (2 * Math.PI) / n;
  const ctrl = 2 * peak - valley * Math.cos(step / 2);
  let d = `M${pt(cx, cy, valley, phase - step / 2)}`;
  for (let k = 0; k < n; k++) {
    const a = phase + k * step;
    d += ` Q${pt(cx, cy, ctrl, a)} ${pt(cx, cy, valley, a + step / 2)}`;
  }
  return `${d} Z`;
}

/** Tobacco basket: wide white-oak splints in an open over-under lattice inside a wooden rim. */
function tobacco(): ArtPart[] {
  const n = 8;
  const start = 1.3;
  const pitch = 21.4 / n;
  const slat = 2.0;
  const off = (pitch - slat) / 2;
  const parts: ArtPart[] = [
    { type: 'rect', x: 0, y: 0, w: 24, h: 24, rx: 0.7, fill: '#a0703f' },
    { type: 'rect', x: start, y: start, w: 21.4, h: 21.4, fill: '#4a3524' },
  ];
  for (let i = 0; i < n; i++) {
    parts.push({ type: 'rect', x: start, y: start + off + i * pitch, w: 21.4, h: slat, fill: 'body' });
  }
  for (let i = 0; i < n; i++) {
    parts.push({ type: 'rect', x: start + off + i * pitch, y: start, w: slat, h: 21.4, fill: '#c9b077' });
  }
  let over = '';
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if ((i + j) % 2 === 1) {
        const x = start + off + i * pitch;
        const y = start + off + j * pitch;
        over += `M${f(x - 0.1)} ${f(y)} h${f(slat + 0.2)} v${f(slat)} h${f(-slat - 0.2)} Z `;
      }
    }
  }
  parts.push({ type: 'path', d: over.trim(), fill: 'body' });
  // Grain on the splints, the rim's inner edge, and the nails holding the rim strips.
  parts.push({ type: 'rect', x: start, y: start, w: 21.4, h: 21.4, fill: 'none', stroke: '#6e4a28', strokeWidth: 0.2 });
  parts.push({ type: 'rect', x: 0.55, y: 0.55, w: 22.9, h: 22.9, rx: 0.35, fill: 'none', stroke: '#7a5232', strokeWidth: 0.08 });
  const nails = Array.from({ length: 6 }, (_, k) => 2 + k * 4);
  for (const v of nails) {
    for (const [x, y] of [[v, 0.65], [v, 23.35], [0.65, v], [23.35, v]] as const) {
      parts.push({ type: 'circle', cx: x, cy: y, r: 0.12, fill: '#3a2a1c' });
    }
  }
  return parts;
}

export const ART: ObjectArtSet = {
  // Bolga basket from Ghana seen face-on: elephant-grass weave in concentric bands of red, black, blue and yellow triangles, leather-wrapped handle.
  'basket-bolga-16': {
    w: 16,
    h: 16,
    parts: [
      { type: 'circle', cx: 8, cy: 8, r: 8 },
      { type: 'path', d: rings(8, 8, 6.6, 7.8, 0.4), fill: 'none', stroke: '#b9a36a', strokeWidth: 0.06 },
      { type: 'path', d: ticks(8, 8, 72, 6.5, 7.9), fill: 'none', stroke: '#c4ad73', strokeWidth: 0.05 },
      { type: 'circle', cx: 8, cy: 8, r: 6.35, fill: '#3f6ea8' },
      { type: 'path', d: triangles(8, 8, 14, 6.35, 4.55, Math.PI / 14), fill: '#e0a83a' },
      { type: 'circle', cx: 8, cy: 8, r: 4.55, fill: '#1f1f1f' },
      { type: 'circle', cx: 8, cy: 8, r: 3.75, fill: 'body' },
      { type: 'path', d: triangles(8, 8, 10, 1.4, 3.75), fill: '#b8423a' },
      { type: 'circle', cx: 8, cy: 8, r: 1.4, fill: '#1f1f1f' },
      { type: 'circle', cx: 8, cy: 8, r: 0.7, fill: 'body' },
      { type: 'path', d: `M${pt(8, 8, 7.4, -1.1)} Q8 -1.6 ${pt(8, 8, 7.4, 1.1)}`, fill: 'none', stroke: '#5c3d2a', strokeWidth: 0.9 },
      { type: 'path', d: `M${pt(8, 8, 7.4, -1.1)} Q8 -1.6 ${pt(8, 8, 7.4, 1.1)}`, fill: 'none', stroke: '#7a5232', strokeWidth: 0.25 },
    ],
  },

  // Large flat coiled seagrass basket: tight concentric coils stitched together, a small spiral at the centre and a thicker rolled rim.
  'basket-flat-coil-22': {
    w: 22,
    h: 22,
    parts: [
      { type: 'circle', cx: 11, cy: 11, r: 11 },
      { type: 'path', d: rings(11, 11, 1.2, 10.3, 0.7), fill: 'none', stroke: '#b59d62', strokeWidth: 0.08 },
      { type: 'path', d: ticks(11, 11, 36, 1.2, 10.3), fill: 'none', stroke: '#c7b07a', strokeWidth: 0.06 },
      { type: 'path', d: ticks(11, 11, 36, 4.0, 10.3, Math.PI / 36), fill: 'none', stroke: '#c7b07a', strokeWidth: 0.06 },
      { type: 'circle', cx: 11, cy: 11, r: 10.65, fill: 'none', stroke: '#bba26a', strokeWidth: 0.6 },
      { type: 'path', d: 'M11 11 C11.4 11 11.6 10.5 11.2 10.3 C10.6 10 10.1 10.6 10.3 11.2 C10.6 12 11.8 12.1 12.2 11.2 C12.5 10.4 11.9 9.6 11 9.6', fill: 'none', stroke: '#a88f56', strokeWidth: 0.14 },
    ],
  },

  // Small woven wall plate: natural fibre with a darker eight-point star woven at the centre and a dark band towards the wrapped rim.
  'basket-flat-coil-12': {
    w: 12,
    h: 12,
    parts: [
      { type: 'circle', cx: 6, cy: 6, r: 6 },
      { type: 'path', d: rings(6, 6, 0.9, 5.4, 0.45), fill: 'none', stroke: '#bba26a', strokeWidth: 0.06 },
      { type: 'path', d: triangles(6, 6, 8, 1.1, 3.4), fill: '#9c7f48' },
      { type: 'circle', cx: 6, cy: 6, r: 1.1, fill: '#9c7f48' },
      { type: 'circle', cx: 6, cy: 6, r: 0.5, fill: 'body' },
      { type: 'circle', cx: 6, cy: 6, r: 4.35, fill: 'none', stroke: '#9c7f48', strokeWidth: 0.55 },
      { type: 'path', d: triangles(6, 6, 24, 4.65, 5.15), fill: '#9c7f48', opacity: 0.8 },
      { type: 'circle', cx: 6, cy: 6, r: 5.75, fill: 'none', stroke: '#b89f66', strokeWidth: 0.4 },
      { type: 'path', d: ticks(6, 6, 60, 5.55, 5.95), fill: 'none', stroke: '#a88f56', strokeWidth: 0.05 },
    ],
  },

  // Cameroonian juju hat: a big fluffy disc of white feathers in layers, with a small woven raffia crown at the centre.
  'basket-juju-hat-28': {
    w: 28,
    h: 28,
    parts: [
      { type: 'path', d: scallop(14, 14, 14, 12.9, 40) },
      { type: 'path', d: ticks(14, 14, 80, 4.5, 13.2), fill: 'none', stroke: '#dedad1', strokeWidth: 0.07 },
      { type: 'path', d: scallop(14, 14, 11.2, 10.1, 34, Math.PI / 34), fill: '#eeebe4' },
      { type: 'path', d: ticks(14, 14, 68, 4.5, 10.6, Math.PI / 68), fill: 'none', stroke: '#d6d2c8', strokeWidth: 0.07 },
      { type: 'path', d: scallop(14, 14, 8.2, 7.3, 26), fill: '#f6f5f1' },
      { type: 'path', d: ticks(14, 14, 52, 4.5, 7.7, Math.PI / 52), fill: 'none', stroke: '#dedad1', strokeWidth: 0.07 },
      { type: 'circle', cx: 14, cy: 14, r: 4.4, fill: '#d8c38a' },
      { type: 'path', d: rings(14, 14, 1.2, 4.0, 0.55), fill: 'none', stroke: '#b59d62', strokeWidth: 0.12 },
      { type: 'circle', cx: 14, cy: 14, r: 4.4, fill: 'none', stroke: '#a0703f', strokeWidth: 0.25 },
      { type: 'circle', cx: 14, cy: 14, r: 1.0, fill: '#a0703f' },
    ],
  },

  // Antique tobacco basket: shallow and square, wide oak splints in an open over-under lattice, a nailed wooden rim.
  'basket-tobacco-24': {
    w: 24,
    h: 24,
    parts: tobacco(),
  },
};
