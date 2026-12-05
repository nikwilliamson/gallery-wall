import type { ArtPart, ObjectArtSet } from './types';

const f = (n: number): string => n.toFixed(3);

/** A full-circle path (two arcs), for annuli and holes in even-odd paths. */
function ring(cx: number, cy: number, r: number): string {
  return `M${f(cx - r)} ${f(cy)} A${f(r)} ${f(r)} 0 1 0 ${f(cx + r)} ${f(cy)} A${f(r)} ${f(r)} 0 1 0 ${f(cx - r)} ${f(cy)} Z`;
}

/** Point on a circle, angle in radians clockwise from 12 o'clock. */
function polar(cx: number, cy: number, r: number, a: number): [number, number] {
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}

/** A spur-gear outline: `n` teeth, tips on radius `tip`, roots on `root`, arcs for tips and roots. */
function gear(cx: number, cy: number, n: number, tip: number, root: number): string {
  const p = (2 * Math.PI) / n;
  let d = '';
  for (let k = 0; k < n; k++) {
    const c = k * p;
    const pts = [polar(cx, cy, root, c - 0.32 * p), polar(cx, cy, tip, c - 0.17 * p), polar(cx, cy, tip, c + 0.17 * p), polar(cx, cy, root, c + 0.32 * p)];
    const [a, b, e, g] = pts as [[number, number], [number, number], [number, number], [number, number]];
    d += `${k === 0 ? 'M' : 'L'}${f(a[0])} ${f(a[1])} L${f(b[0])} ${f(b[1])} A${f(tip)} ${f(tip)} 0 0 1 ${f(e[0])} ${f(e[1])} L${f(g[0])} ${f(g[1])}`;
    const next = polar(cx, cy, root, c + p - 0.32 * p);
    d += ` A${f(root)} ${f(root)} 0 0 1 ${f(next[0])} ${f(next[1])} `;
  }
  return `${d}Z`;
}

/** Vertical/horizontal string lines clipped to an ellipse. */
function ellipseStrings(cx: number, cy: number, rx: number, ry: number, step: number, stroke: `#${string}`, sw: number): ArtPart[] {
  const out: ArtPart[] = [];
  for (let x = cx - rx + step / 2; x < cx + rx; x += step) {
    const t = (x - cx) / rx;
    const dy = ry * Math.sqrt(Math.max(0, 1 - t * t));
    out.push({ type: 'line', x1: x, y1: cy - dy, x2: x, y2: cy + dy, stroke, strokeWidth: sw });
  }
  for (let y = cy - ry + step / 2; y < cy + ry; y += step) {
    const t = (y - cy) / ry;
    const dx = rx * Math.sqrt(Math.max(0, 1 - t * t));
    out.push({ type: 'line', x1: cx - dx, y1: y, x2: cx + dx, y2: y, stroke, strokeWidth: sw });
  }
  return out;
}

export const ART: ObjectArtSet = {
  // Acoustic dreadnought-style guitar hung by its headstock: figure-eight body, dark sound hole and rosette, bridge, long neck with frets, six strings.
  'found-guitar-15x40': {
    w: 15,
    h: 40,
    parts: [
      {
        type: 'path',
        d: 'M7.5 19 C10.6 19 13 20.6 13 23.5 C13 25.6 12 26.6 12 27.8 C12 29.2 15 30.2 15 33.6 C15 37.6 11.6 40 7.5 40 C3.4 40 0 37.6 0 33.6 C0 30.2 3 29.2 3 27.8 C3 26.6 2 25.6 2 23.5 C2 20.6 4.4 19 7.5 19 Z',
      },
      // Pickguard, rosette and sound hole.
      { type: 'path', d: 'M9.6 27.6 C10.8 28 11.3 29.4 10.8 30.6 C10.2 31.6 8.6 31.4 8.2 30.2 C9.3 29.8 9.9 28.8 9.6 27.6 Z', fill: '#4a2e1c', opacity: 0.85 },
      { type: 'circle', cx: 7.5, cy: 27, r: 2.55, fill: 'none', stroke: '#5c3d2a', strokeWidth: 0.35 },
      { type: 'circle', cx: 7.5, cy: 27, r: 2, fill: '#2a1d12' },
      // Bridge and saddle.
      { type: 'rect', x: 5.2, y: 33.6, w: 4.6, h: 1.2, rx: 0.4, fill: '#3a2618' },
      { type: 'line', x1: 6, y1: 33.9, x2: 9, y2: 33.9, stroke: '#efe5cf', strokeWidth: 0.12 },
      // Neck, frets, headstock.
      { type: 'rect', x: 6.55, y: 4.6, w: 1.9, h: 16.4, fill: '#5c3d2a' },
      ...Array.from({ length: 10 }, (_, k): ArtPart => {
        const y = 5.4 + 13.6 * (1 - Math.pow(0.86, k + 1)) * 1.15;
        return { type: 'line', x1: 6.6, y1: y, x2: 8.4, y2: y, stroke: '#c9c3b8', strokeWidth: 0.08 };
      }),
      { type: 'path', d: 'M6.1 0.6 Q6.1 0 6.7 0 L8.3 0 Q8.9 0 8.9 0.6 L9.2 4.4 Q9.2 5 8.6 5 L6.4 5 Q5.8 5 5.8 4.4 Z', fill: '#3a2618' },
      ...[1.2, 2.4, 3.6].flatMap((y): ArtPart[] => [
        { type: 'rect', x: 4.9, y: y - 0.3, w: 1.1, h: 0.6, rx: 0.25, fill: '#b7babf' },
        { type: 'rect', x: 9, y: y - 0.3, w: 1.1, h: 0.6, rx: 0.25, fill: '#b7babf' },
      ]),
      // Nut, then strings.
      { type: 'rect', x: 6.55, y: 4.6, w: 1.9, h: 0.25, fill: '#efe5cf' },
      ...Array.from({ length: 6 }, (_, k): ArtPart => ({
        type: 'line', x1: 6.85 + k * 0.26, y1: 4.7, x2: 6.3 + k * 0.48, y2: 33.9, stroke: '#e8e4da', strokeWidth: 0.05,
      })),
      // Wall hanger yoke under the headstock.
      { type: 'path', d: 'M5.6 5.2 L6.5 5.2 L6.5 5.9 L8.5 5.9 L8.5 5.2 L9.4 5.2 L9.4 6.5 L5.6 6.5 Z', fill: '#1f1f1f' },
    ],
  },

  // Skateboard deck hung graphic-side out: double-kick popsicle shape, bold sunset stripes, two trucks with urethane wheels.
  'found-skateboard-8x32': {
    w: 8,
    h: 32,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 8, h: 32, rx: 4, fill: '#2f4f7a' },
      { type: 'circle', cx: 4, cy: 13, r: 3, fill: '#e0a83a' },
      { type: 'rect', x: 0, y: 14, w: 8, h: 1.4, fill: '#d9773a' },
      { type: 'rect', x: 0, y: 15.4, w: 8, h: 1.4, fill: '#b8423a' },
      { type: 'rect', x: 0, y: 16.8, w: 8, h: 1.4, fill: '#8f3a5e' },
      { type: 'rect', x: 0, y: 18.2, w: 8, h: 1.4, fill: '#efe5cf' },
      { type: 'path', d: 'M0.6 9 L7.4 9', stroke: '#efe5cf', strokeWidth: 0.25, opacity: 0.6 },
      { type: 'path', d: 'M0.6 22.5 L7.4 22.5', stroke: '#efe5cf', strokeWidth: 0.25, opacity: 0.6 },
      // Trucks: baseplate, hanger, wheels.
      ...[6.2, 25.8].flatMap((y): ArtPart[] => [
        { type: 'rect', x: 2.6, y: y - 1.1, w: 2.8, h: 2.2, rx: 0.3, fill: '#8a8d91' },
        { type: 'rect', x: 1.2, y: y - 0.35, w: 5.6, h: 0.7, rx: 0.3, fill: '#b7babf' },
        { type: 'rect', x: 0.25, y: y - 1.05, w: 1.35, h: 2.1, rx: 0.5, fill: '#f6f5f1' },
        { type: 'rect', x: 6.4, y: y - 1.05, w: 1.35, h: 2.1, rx: 0.5, fill: '#f6f5f1' },
      ]),
    ],
  },

  // Vintage wooden tennis racket: laminated oval head with a natural-gut string bed, open wedge throat, leather-wrapped handle.
  'found-tennis-racket-11x27': {
    w: 11,
    h: 27,
    parts: [
      { type: 'ellipse', cx: 5.5, cy: 7, rx: 5.5, ry: 7 },
      {
        type: 'path',
        d: 'M2.4 12 C3.8 13.8 4.45 15.4 4.45 17.4 L6.55 17.4 C6.55 15.4 7.2 13.8 8.6 12 C7.6 12.9 6.6 13.4 5.5 13.6 C4.4 13.4 3.4 12.9 2.4 12 Z M4.6 14.4 L6.4 14.4 L5.5 16.2 Z',
        evenOdd: true,
      },
      { type: 'ellipse', cx: 5.5, cy: 7, rx: 4.75, ry: 6.2, fill: '#efe7d2' },
      ...ellipseStrings(5.5, 7, 4.75, 6.2, 0.62, '#b9a678', 0.05),
      { type: 'ellipse', cx: 5.5, cy: 7, rx: 5.15, ry: 6.6, fill: 'none', stroke: '#8b6a3c', strokeWidth: 0.08 },
      // Shaft and leather grip.
      { type: 'rect', x: 4.45, y: 16.8, w: 2.1, h: 2.4 },
      { type: 'rect', x: 4.25, y: 19, w: 2.5, h: 8, rx: 0.5, fill: '#7a5232' },
      ...Array.from({ length: 9 }, (_, k): ArtPart => ({
        type: 'line', x1: 4.35, y1: 19.6 + k * 0.82, x2: 6.65, y2: 19.2 + k * 0.82, stroke: '#5c3d2a', strokeWidth: 0.07,
      })),
      { type: 'rect', x: 4.25, y: 26.2, w: 2.5, h: 0.8, rx: 0.35, fill: '#3a2618' },
    ],
  },

  // Canoe paddle with a T grip, painted blade: red tip with a cream diamond motif, red and black bands on the shaft.
  'found-canoe-paddle-7x54': {
    w: 7,
    h: 54,
    parts: [
      {
        type: 'path',
        d: 'M1.4 0 L5.6 0 Q6 0 5.8 0.6 C5.4 1.6 4.2 2.2 4.15 3.4 L4.15 25 C4.15 27.6 7 30 7 36 L7 48 C7 51.5 5 54 3.5 54 C2 54 0 51.5 0 48 L0 36 C0 30 2.85 27.6 2.85 25 L2.85 3.4 C2.8 2.2 1.6 1.6 1.2 0.6 Q1 0 1.4 0 Z',
      },
      // Shaft bands.
      { type: 'rect', x: 2.85, y: 5.5, w: 1.3, h: 1.4, fill: '#b8423a' },
      { type: 'rect', x: 2.85, y: 6.9, w: 1.3, h: 0.45, fill: '#1f1f1f' },
      { type: 'rect', x: 2.85, y: 7.35, w: 1.3, h: 0.7, fill: '#b8423a' },
      // Painted blade.
      { type: 'path', d: 'M0 39.5 L7 39.5 L7 48 C7 51.5 5 54 3.5 54 C2 54 0 51.5 0 48 Z', fill: '#b8423a' },
      { type: 'rect', x: 0, y: 37.6, w: 7, h: 0.9, fill: '#1f1f1f' },
      { type: 'rect', x: 0, y: 38.5, w: 7, h: 1, fill: '#efe5cf' },
      { type: 'path', d: 'M3.5 41.5 L5.6 45.5 L3.5 49.5 L1.4 45.5 Z', fill: '#efe5cf' },
      { type: 'path', d: 'M3.5 43.3 L4.6 45.5 L3.5 47.7 L2.4 45.5 Z', fill: '#1f1f1f' },
      { type: 'path', d: 'M0.7 41 L1.6 42.4 L0.7 43.8 M6.3 41 L5.4 42.4 L6.3 43.8', fill: 'none', stroke: '#efe5cf', strokeWidth: 0.25 },
      // Spine down the blade.
      { type: 'line', x1: 3.5, y1: 28, x2: 3.5, y2: 37.4, stroke: '#b8955f', strokeWidth: 0.12 },
    ],
  },

  // Woven straw boater hung on a peg, crown facing out: wide brim, raised crown, dark ribbon band tied in a bow with trailing tails.
  'found-straw-hat-16': {
    w: 16,
    h: 16,
    parts: [
      { type: 'circle', cx: 8, cy: 8, r: 8 },
      ...[7.4, 6.7, 6.0].map((r): ArtPart => ({ type: 'circle', cx: 8, cy: 8, r, fill: 'none', stroke: '#b9a26a', strokeWidth: 0.1 })),
      { type: 'circle', cx: 8, cy: 8, r: 5.3, fill: '#a8915c', opacity: 0.45 },
      { type: 'circle', cx: 8, cy: 8, r: 4.9, fill: 'none', stroke: '#3a2a22', strokeWidth: 0.8 },
      { type: 'circle', cx: 8, cy: 8, r: 4.5, fill: '#e3cf98' },
      ...[3.6, 2.7, 1.8, 0.9].map((r): ArtPart => ({ type: 'circle', cx: 8, cy: 8, r, fill: 'none', stroke: '#c3ab70', strokeWidth: 0.1 })),
      // Bow and ribbon tails at the band.
      { type: 'path', d: 'M12.6 9.2 L14.2 12.6 L13.3 12.4 L12.9 13.3 L11.9 9.8 Z', fill: '#3a2a22' },
      { type: 'path', d: 'M12.6 9.6 C13.6 8.4 14.4 8.6 14.3 9.6 C14.2 10.5 13.3 10.4 12.6 9.6 C11.8 10.6 11 10.5 11 9.6 C11 8.6 11.7 8.5 12.6 9.6 Z', fill: '#3a2a22' },
      { type: 'circle', cx: 12.6, cy: 9.6, r: 0.35, fill: '#56423a' },
    ],
  },

  // Road bicycle wheel: black tyre, silver rim, 32 crossed spokes laced to a small hub, valve stem.
  'found-bike-wheel-26': {
    w: 26,
    h: 26,
    parts: [
      { type: 'path', d: `${ring(13, 13, 13)} ${ring(13, 13, 12)}`, evenOdd: true, fill: '#1f1f1f' },
      { type: 'circle', cx: 13, cy: 13, r: 11.6, fill: 'none', stroke: '#b7babf', strokeWidth: 0.8 },
      { type: 'circle', cx: 13, cy: 13, r: 11.2, fill: 'none', stroke: '#8a8d91', strokeWidth: 0.08 },
      ...Array.from({ length: 32 }, (_, k): ArtPart => {
        const a = (k * 2 * Math.PI) / 32;
        const dir = k % 2 === 0 ? 1 : -1;
        const [x1, y1] = polar(13, 13, 1.1, a);
        const [x2, y2] = polar(13, 13, 11.2, a + dir * 0.55);
        return { type: 'line', x1, y1, x2, y2, stroke: '#a9acb1', strokeWidth: 0.07 };
      }),
      { type: 'circle', cx: 13, cy: 13, r: 1.35, fill: '#b7babf' },
      { type: 'circle', cx: 13, cy: 13, r: 0.7, fill: '#8a8d91' },
      { type: 'circle', cx: 13, cy: 13, r: 0.3, fill: '#1f1f1f' },
      { type: 'rect', x: 12.8, y: 1.5, w: 0.4, h: 1.1, fill: '#8a8d91' },
    ],
  },

  // Old paddle-shaped bread board: rounded rectangle with a short handle, hang hole and leather loop, worn grain.
  'found-cutting-boards-10x18': {
    w: 10,
    h: 18,
    parts: [
      {
        type: 'path',
        d: `M3.4 1 Q3.4 0 4.4 0 L5.6 0 Q6.6 0 6.6 1 L6.6 3.8 Q6.6 5 8 5 L8.8 5 Q10 5 10 6.3 L10 16.6 Q10 18 8.6 18 L1.4 18 Q0 18 0 16.6 L0 6.3 Q0 5 1.2 5 L2 5 Q3.4 5 3.4 3.8 Z ${ring(5, 1.6, 0.5)}`,
        evenOdd: true,
      },
      { type: 'path', d: 'M2 7 C3.5 9 2.5 12 3.2 16.8', fill: 'none', stroke: '#8a5c32', strokeWidth: 0.1 },
      { type: 'path', d: 'M5.2 6.4 C4.6 9.5 5.8 12.5 5 17', fill: 'none', stroke: '#8a5c32', strokeWidth: 0.1 },
      { type: 'path', d: 'M7.6 7 C8.4 10 7.2 13 7.9 16.6', fill: 'none', stroke: '#8a5c32', strokeWidth: 0.1 },
      { type: 'path', d: 'M4.4 10 C3.8 11 4.1 12.2 4.6 12.6 C4.4 11.6 4.3 10.8 4.4 10 Z', fill: '#8a5c32', opacity: 0.6 },
      // Knife scores and darker worn centre.
      { type: 'line', x1: 3, y1: 13, x2: 6.5, y2: 12.2, stroke: '#c9a37a', strokeWidth: 0.05 },
      { type: 'line', x1: 4, y1: 14.6, x2: 7.2, y2: 14, stroke: '#c9a37a', strokeWidth: 0.05 },
    ],
  },

  // Salvaged six-light window sash: chippy white-painted frame and muntins, old glass panes, bare wood showing through.
  'found-window-sash-24x30': {
    w: 24,
    h: 30,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 24, h: 30 },
      ...[0, 1].flatMap((c) =>
        [0, 1, 2].map((r): ArtPart => ({ type: 'rect', x: 2.2 + c * 10.2, y: 2.2 + r * 8.53, w: 9.4, h: 7.73, fill: '#b9c9cf' })),
      ),
      ...[0, 1].flatMap((c) =>
        [0, 1, 2].map((r): ArtPart => ({
          type: 'path',
          d: `M${f(3.2 + c * 10.2)} ${f(6.6 + r * 8.53)} L${f(6.4 + c * 10.2)} ${f(3.2 + r * 8.53)} M${f(4.2 + c * 10.2)} ${f(7.2 + r * 8.53)} L${f(7.6 + c * 10.2)} ${f(3.6 + r * 8.53)}`,
          fill: 'none', stroke: '#ffffff', strokeWidth: 0.2, opacity: 0.55,
        })),
      ),
      // Bottom rail line and chipped paint.
      { type: 'line', x1: 0.8, y1: 28.4, x2: 23.2, y2: 28.4, stroke: '#d8d6cf', strokeWidth: 0.12 },
      ...[
        [0.45, 9.6], [1.1, 18.4], [16.2, 28.9], [22.9, 5.2], [12, 13.4], [7, 0.7], [20.6, 28.8], [23.1, 21.5],
      ].map(([x, y], k): ArtPart => {
        const a = x!;
        const b = y!;
        const s = 0.35 + (k % 3) * 0.15;
        return { type: 'path', d: `M${f(a - s)} ${f(b)} L${f(a - s * 0.2)} ${f(b - s * 0.7)} L${f(a + s)} ${f(b - s * 0.2)} L${f(a + s * 0.4)} ${f(b + s * 0.6)} L${f(a - s * 0.5)} ${f(b + s * 0.4)} Z`, fill: '#b08a5c' };
      }),
    ],
  },

  // Carved wood corbel in profile: square top block, big scroll under it sweeping down to a small curl, chippy white paint over wood.
  'found-corbel-6x10': {
    w: 6,
    h: 10,
    parts: [
      { type: 'path', d: 'M0 0 L6 0 L6 1.3 L5.2 1.3 C6 2 6.1 3.9 4.7 4.3 C3.5 4.6 2.8 5.8 2.6 7.2 C2.5 8 2.9 8.5 3 9.1 C3.1 9.8 2.5 10 1.9 10 L0 10 Z' },
      // Recessed side panel following the profile.
      { type: 'path', d: 'M0.6 1.9 L4.3 1.9 C4.9 2.4 4.9 3.3 4.2 3.6 C3 3.9 2.1 5.4 1.9 7.2 C1.8 8 2.1 8.6 2 9.4 L0.6 9.4 Z', fill: '#e2ded4' },
      { type: 'line', x1: 0, y1: 1.3, x2: 5.2, y2: 1.3, stroke: '#9c968a', strokeWidth: 0.12 },
      // Big volute and small curl.
      { type: 'circle', cx: 4.6, cy: 2.85, r: 1.05, fill: '#f6f5f1', stroke: '#9c968a', strokeWidth: 0.14 },
      { type: 'path', d: 'M4.6 3.9 C3.9 3.9 3.6 3.2 3.9 2.6 C4.2 2.1 5 2.1 5.2 2.7 C5.3 3.2 4.8 3.4 4.55 3.1', fill: 'none', stroke: '#8a8478', strokeWidth: 0.14 },
      { type: 'circle', cx: 2.35, cy: 9.15, r: 0.6, fill: '#f6f5f1', stroke: '#9c968a', strokeWidth: 0.12 },
      { type: 'path', d: 'M2.35 9.75 C1.9 9.7 1.8 9 2.25 8.85 C2.6 8.8 2.75 9.2 2.45 9.35', fill: 'none', stroke: '#8a8478', strokeWidth: 0.11 },
      // Acanthus leaf down the front.
      { type: 'path', d: 'M3.6 4.5 C2.6 5.2 2.1 6.8 2.3 8.5 C2.7 7.2 2.9 5.9 3.6 4.5 Z', fill: '#cfcabf' },
      // Bare wood where the paint has chipped.
      { type: 'path', d: 'M5.3 0 L6 0 L6 0.8 L5.6 0.6 L5.5 0.3 Z', fill: '#a0703f' },
      { type: 'path', d: 'M0 5.6 L0.35 5.8 L0.5 6.3 L0.3 6.6 L0 6.7 Z', fill: '#a0703f' },
      { type: 'path', d: 'M1.2 0.4 L1.7 0.3 L2 0.55 L1.6 0.8 L1.25 0.7 Z', fill: '#a0703f' },
      { type: 'path', d: 'M2.75 6.4 L2.95 6.2 L3 6.7 L2.7 6.9 Z', fill: '#a0703f' },
    ],
  },

  // Shaker peg rail: a plain maple board with chamfered edges and six turned mushroom pegs, seen end-on.
  'found-shaker-peg-rail-36': {
    w: 36,
    h: 3.5,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 36, h: 3.5, rx: 0.15 },
      { type: 'line', x1: 0.2, y1: 0.35, x2: 35.8, y2: 0.35, stroke: '#b8975f', strokeWidth: 0.08 },
      { type: 'line', x1: 0.2, y1: 3.15, x2: 35.8, y2: 3.15, stroke: '#b8975f', strokeWidth: 0.08 },
      ...Array.from({ length: 6 }, (_, k): ArtPart[] => {
        const cx = 3.5 + k * 5.8;
        return [
          { type: 'circle', cx: cx + 0.12, cy: 1.85, r: 0.95, fill: '#7a5232', opacity: 0.35 },
          { type: 'circle', cx, cy: 1.75, r: 0.9, fill: '#c19a62' },
          { type: 'circle', cx, cy: 1.75, r: 0.55, fill: '#d9bb8c' },
          { type: 'circle', cx: cx - 0.2, cy: 1.55, r: 0.18, fill: '#ecd9b6' },
        ];
      }).flat(),
      // Screw plugs at each end.
      { type: 'circle', cx: 0.9, cy: 1.75, r: 0.22, fill: '#b8975f' },
      { type: 'circle', cx: 35.1, cy: 1.75, r: 0.22, fill: '#b8975f' },
    ],
  },

  // Wooden foundry pattern for a spur gear: dark-stained toothed rim, five lightening holes in the web, grey-painted hub with a bore.
  'found-foundry-gear-16': {
    w: 16,
    h: 16,
    parts: [
      {
        type: 'path',
        d: `${gear(8, 8, 20, 8, 6.9)} ${Array.from({ length: 5 }, (_, k) => {
          const [x, y] = polar(8, 8, 3.85, (k * 2 * Math.PI) / 5 + Math.PI / 5);
          return ring(x, y, 1.45);
        }).join(' ')}`,
        evenOdd: true,
      },
      { type: 'circle', cx: 8, cy: 8, r: 6.1, fill: 'none', stroke: '#3e281a', strokeWidth: 0.18 },
      ...Array.from({ length: 5 }, (_, k): ArtPart => {
        const [x, y] = polar(8, 8, 3.85, (k * 2 * Math.PI) / 5 + Math.PI / 5);
        return { type: 'circle', cx: x, cy: y, r: 1.45, fill: 'none', stroke: '#3e281a', strokeWidth: 0.14 };
      }),
      { type: 'circle', cx: 8, cy: 8, r: 2, fill: '#8a8d91' },
      { type: 'circle', cx: 8, cy: 8, r: 1.55, fill: 'none', stroke: '#6e7175', strokeWidth: 0.1 },
      { type: 'circle', cx: 8, cy: 8, r: 0.75, fill: '#2a1d12' },
      { type: 'rect', x: 7.75, y: 6.95, w: 0.5, h: 0.4, fill: '#2a1d12' },
      // Grain streaks.
      { type: 'path', d: 'M3 4.2 C4.4 3.6 5.4 3.5 6.2 3.8 M10.4 12.6 C11.4 12.4 12.4 11.8 13 11', fill: 'none', stroke: '#7a5232', strokeWidth: 0.1 },
    ],
  },

  // Brown hardboard clipboard with a silver lever clip holding a cream botanical print.
  'found-clipboard-9x12': {
    w: 9,
    h: 12.5,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 9, h: 12.5, rx: 0.45 },
      { type: 'rect', x: 0.75, y: 1.6, w: 7.5, h: 10.2, fill: '#f6f2e6' },
      // The print: a leafy stem.
      { type: 'path', d: 'M4.5 10.6 C4.4 8.4 4.6 6 4.5 3.6', fill: 'none', stroke: '#4f6b45', strokeWidth: 0.1 },
      ...[
        [4.5, 9.2, 1],
        [4.5, 8, -1],
        [4.5, 6.8, 1],
        [4.5, 5.6, -1],
        [4.5, 4.5, 1],
      ].map(([x, y, s]): ArtPart => {
        const sx = s!;
        const x0 = x!;
        const y0 = y!;
        return {
          type: 'path',
          d: `M${f(x0)} ${f(y0)} C${f(x0 + sx * 0.6)} ${f(y0 - 1)} ${f(x0 + sx * 1.8)} ${f(y0 - 1)} ${f(x0 + sx * 2)} ${f(y0 - 1.3)} C${f(x0 + sx * 1.7)} ${f(y0 - 0.3)} ${f(x0 + sx * 0.9)} ${f(y0 + 0.1)} ${f(x0)} ${f(y0)} Z`,
          fill: '#6f8f5e',
        };
      }),
      { type: 'circle', cx: 4.5, cy: 3.4, r: 0.35, fill: '#c8553d' },
      { type: 'rect', x: 3.4, y: 10.95, w: 2.2, h: 0.12, fill: '#8a8d91' },
      // Lever clip.
      { type: 'path', d: 'M3.1 0.9 C3.1 0.2 5.9 0.2 5.9 0.9 L5.7 1.1 C5.6 0.6 3.4 0.6 3.3 1.1 Z', fill: '#9a9da2' },
      { type: 'rect', x: 2.4, y: 0.9, w: 4.2, h: 1.5, rx: 0.3, fill: '#b7babf' },
      { type: 'rect', x: 2.7, y: 1.95, w: 3.6, h: 0.25, fill: '#8a8d91' },
      { type: 'circle', cx: 3, cy: 1.35, r: 0.14, fill: '#6e7175' },
      { type: 'circle', cx: 6, cy: 1.35, r: 0.14, fill: '#6e7175' },
    ],
  },

  // Black welded wire grid panel: heavier border wire around a 3-inch grid, with a postcard pinned by a binder clip.
  'found-wire-grid-24x36': {
    w: 24,
    h: 36,
    parts: [
      { type: 'rect', x: 0.15, y: 0.15, w: 23.7, h: 35.7, fill: 'none', stroke: 'body', strokeWidth: 0.3 },
      ...Array.from({ length: 7 }, (_, k): ArtPart => ({ type: 'line', x1: 3 + k * 3, y1: 0.15, x2: 3 + k * 3, y2: 35.85, stroke: 'body', strokeWidth: 0.12 })),
      ...Array.from({ length: 11 }, (_, k): ArtPart => ({ type: 'line', x1: 0.15, y1: 3 + k * 3, x2: 23.85, y2: 3 + k * 3, stroke: 'body', strokeWidth: 0.12 })),
      // Postcard on a binder clip.
      { type: 'rect', x: 13.4, y: 9.6, w: 6, h: 4.2, fill: '#efe5cf' },
      { type: 'rect', x: 13.8, y: 10, w: 5.2, h: 3.4, fill: '#7fa3b5' },
      { type: 'path', d: 'M13.8 13.4 L15.8 11.4 L17.2 12.6 L18 11.8 L19 12.8 L19 13.4 Z', fill: '#5a8f5a' },
      { type: 'path', d: 'M15.6 9 L17.2 9 L17 10.4 L15.8 10.4 Z', fill: '#1f1f1f' },
      { type: 'path', d: 'M15.9 9 C15.7 8.2 15.9 7.9 16.4 8.4 M16.9 9 C17.1 8.2 16.9 7.9 16.4 8.4', fill: 'none', stroke: '#b7babf', strokeWidth: 0.08 },
      // A second print lower down.
      { type: 'rect', x: 3.6, y: 19.6, w: 5, h: 6.6, fill: '#f6f5f1' },
      { type: 'rect', x: 4.1, y: 20.1, w: 4, h: 4.6, fill: '#d9773a' },
      { type: 'circle', cx: 6.1, cy: 22.2, r: 1.2, fill: '#efe5cf' },
      { type: 'path', d: 'M5.3 19.2 L6.9 19.2 L6.7 20.4 L5.5 20.4 Z', fill: '#1f1f1f' },
    ],
  },
};
