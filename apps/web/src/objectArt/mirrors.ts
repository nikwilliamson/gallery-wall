import type { ArtPart, ObjectArtSet } from './types';

/** Rounds to 3 decimals so generated path strings stay short. */
const f = (n: number): number => Math.round(n * 1000) / 1000;

/** Point at radius r and angle a (radians, 0 = straight up, clockwise) around (cx, cy). */
const polar = (cx: number, cy: number, r: number, a: number): [number, number] => [f(cx + r * Math.sin(a)), f(cy - r * Math.cos(a))];

/** A tapered spike from radius r0 (half-width hw) out to a point at r1. */
function spike(cx: number, cy: number, a: number, r0: number, r1: number, hw: number): string {
  const [bx, by] = polar(cx, cy, r0, a);
  const px = Math.cos(a) * hw;
  const py = Math.sin(a) * hw;
  const [tx, ty] = polar(cx, cy, r1, a);
  return `M${f(bx - px)} ${f(by - py)}L${tx} ${ty}L${f(bx + px)} ${f(by + py)}Z`;
}

/** Two short white glints across the upper left of a round glass of radius r. */
function glints(cx: number, cy: number, r: number): ArtPart[] {
  return [
    { type: 'line', x1: f(cx - 0.62 * r), y1: f(cy - 0.12 * r), x2: f(cx - 0.12 * r), y2: f(cy - 0.62 * r), stroke: '#ffffff', strokeWidth: f(Math.max(0.12, r * 0.035)), opacity: 0.7 },
    { type: 'line', x1: f(cx - 0.6 * r), y1: f(cy + 0.12 * r), x2: f(cx + 0.12 * r), y2: f(cy - 0.6 * r), stroke: '#ffffff', strokeWidth: f(Math.max(0.1, r * 0.025)), opacity: 0.6 },
  ];
}

/** A closed polyline through the given points, normalised to fill exactly the box w by h. */
function fitPolygon(pts: readonly (readonly [number, number])[], w: number, h: number): string {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const sx = w / (Math.max(...xs) - x0);
  const sy = h / (Math.max(...ys) - y0);
  return `${pts.map((p, i) => `${i ? 'L' : 'M'}${f((p[0] - x0) * sx)} ${f((p[1] - y0) * sy)}`).join('')}Z`;
}

/** A rounded rattan petal loop (outer edge then inner hole, even-odd) pointing out at angle a. */
function petal(cx: number, cy: number, a: number, r0: number, r1: number, hw: number, wall: number): string {
  const loop = (inR0: number, inR1: number, w: number): string => {
    const rc = inR1 - w;
    const pt = (r: number, side: number): string => {
      const [x, y] = polar(cx, cy, r, a);
      return `${f(x + Math.cos(a) * side)} ${f(y + Math.sin(a) * side)}`;
    };
    return `M${pt(inR0, 0)}C${pt(inR0 + (rc - inR0) * 0.35, -w * 0.9)} ${pt(rc - w * 0.4, -w)} ${pt(rc, -w)}A${w} ${w} 0 0 1 ${pt(rc, w)}C${pt(rc - w * 0.4, w)} ${pt(inR0 + (rc - inR0) * 0.35, w * 0.9)} ${pt(inR0, 0)}Z`;
  };
  return loop(r0, r1, hw) + loop(r0 + wall * 1.6, r1 - wall, hw - wall);
}

const sunburstRays = Array.from({ length: 32 }, (_, k) => k);
const flowerPetals = Array.from({ length: 12 }, (_, k) => (k * Math.PI) / 6);

export const ART: ObjectArtSet = {
  // Brass sunburst: a round glass in a brass ring, 32 brass rods of three lengths, the longest tipped with small balls.
  'mirror-sunburst-brass-30': {
    w: 30,
    h: 30,
    parts: [
      {
        type: 'path',
        d: sunburstRays
          .filter((k) => k % 4 !== 0)
          .map((k) => spike(15, 15, (k * Math.PI) / 16, 5.5, k % 2 === 0 ? 13 : 10.8, 0.32))
          .join(''),
      },
      ...sunburstRays
        .filter((k) => k % 4 === 0)
        .map((k): ArtPart => {
          const a = (k * Math.PI) / 16;
          const [x1, y1] = polar(15, 15, 5.5, a);
          const [x2, y2] = polar(15, 15, 14.3, a);
          return { type: 'line', x1, y1, x2, y2, stroke: 'body', strokeWidth: 0.3 };
        }),
      ...sunburstRays
        .filter((k) => k % 4 === 0)
        .map((k): ArtPart => {
          const [cx, cy] = polar(15, 15, 14.3, (k * Math.PI) / 16);
          return { type: 'circle', cx, cy, r: 0.7 };
        }),
      { type: 'circle', cx: 15, cy: 15, r: 6.2 },
      { type: 'circle', cx: 15, cy: 15, r: 5.6, fill: 'none', stroke: '#a8822a', strokeWidth: 0.25 },
      { type: 'circle', cx: 15, cy: 15, r: 5, fill: 'glass' },
      ...glints(15, 15, 5),
    ],
  },

  // Small gilt starburst: a ring of carved gilt wedge points, long and short alternating, around a small round glass.
  'mirror-starburst-gilt-18': {
    w: 18,
    h: 18,
    parts: [
      {
        type: 'path',
        d: Array.from({ length: 16 }, (_, k) => spike(9, 9, (k * Math.PI) / 8, 3.8, k % 2 === 0 ? 9 : 7.4, k % 2 === 0 ? 0.95 : 0.8)).join(''),
      },
      ...Array.from({ length: 16 }, (_, k): ArtPart => {
        const a = (k * Math.PI) / 8;
        const [x1, y1] = polar(9, 9, 4.2, a);
        const [x2, y2] = polar(9, 9, k % 2 === 0 ? 8.3 : 6.8, a);
        return { type: 'line', x1, y1, x2, y2, stroke: '#a8822a', strokeWidth: 0.1 };
      }),
      {
        type: 'path',
        d: Array.from({ length: 16 }, (_, k) => spike(9, 9, ((k + 0.5) * Math.PI) / 8, 3.8, 5.6, 0.55)).join(''),
        fill: '#d9b552',
      },
      { type: 'circle', cx: 9, cy: 9, r: 4.4 },
      { type: 'circle', cx: 9, cy: 9, r: 4, fill: '#a8822a' },
      { type: 'circle', cx: 9, cy: 9, r: 3.75, fill: '#e2c35e' },
      { type: 'circle', cx: 9, cy: 9, r: 3.5, fill: 'glass' },
      ...glints(9, 9, 3.5),
    ],
  },

  // Round thin brass mirror: a large round glass in a very slim polished brass rim.
  'mirror-round-brass-thin-24': {
    w: 24,
    h: 24,
    parts: [
      { type: 'circle', cx: 12, cy: 12, r: 12 },
      { type: 'circle', cx: 12, cy: 12, r: 11.75, fill: '#e2c35e' },
      { type: 'circle', cx: 12, cy: 12, r: 11.55, fill: 'glass' },
      ...glints(12, 12, 11.55),
    ],
  },

  // Round black metal mirror: plain round glass in a slim matte black metal frame.
  'mirror-round-black-metal-24': {
    w: 24,
    h: 24,
    parts: [
      { type: 'circle', cx: 12, cy: 12, r: 12 },
      { type: 'circle', cx: 12, cy: 12, r: 11.3, fill: 'glass' },
      { type: 'circle', cx: 12, cy: 12, r: 11.3, fill: 'none', stroke: '#3a3a3a', strokeWidth: 0.12 },
      ...glints(12, 12, 11.3),
    ],
  },

  // Danish teak oval: a tall oval glass in a smooth rounded solid-teak frame with a visible grain.
  'mirror-oval-teak-18x28': {
    w: 18,
    h: 28,
    parts: [
      { type: 'ellipse', cx: 9, cy: 14, rx: 9, ry: 14 },
      { type: 'path', d: 'M2.2 6.5C3.8 3 6.4 1.4 9 1.2M15.8 21.5C14.2 25 11.6 26.6 9 26.8', fill: 'none', stroke: '#b98552', strokeWidth: 0.35 },
      { type: 'path', d: 'M1.4 11C1.8 8.8 2.6 7.2 3.4 6M16.6 17C16.2 19.2 15.4 20.8 14.6 22', fill: 'none', stroke: '#7a5232', strokeWidth: 0.2 },
      { type: 'ellipse', cx: 9, cy: 14, rx: 7.9, ry: 12.8, fill: '#7a5232' },
      { type: 'ellipse', cx: 9, cy: 14, rx: 7.6, ry: 12.5, fill: 'glass' },
      { type: 'line', x1: 3.6, y1: 11, x2: 6.6, y2: 5, stroke: '#ffffff', strokeWidth: 0.3, opacity: 0.7 },
      { type: 'line', x1: 4, y1: 15, x2: 7.6, y2: 7.6, stroke: '#ffffff', strokeWidth: 0.22, opacity: 0.6 },
    ],
  },

  // Freeform asymmetric mirror: frameless glass cut to a soft, lopsided pebble shape with a bevelled edge.
  'mirror-freeform-22x30': {
    w: 22,
    h: 30,
    parts: [
      {
        type: 'path',
        d: 'M9 0C15.5 0 22 4.5 22 12C22 18 17.5 20 18 24.5C18.4 28 15.5 30 11.5 30C5 30 0 26 0 19C0 14 3.5 12 3 8C2.6 3.5 4.5 0 9 0Z',
        fill: 'glass',
      },
      {
        type: 'path',
        d: 'M9 0.8C15 0.8 21.2 5 21.2 12C21.2 17.6 16.7 19.8 17.2 24.5C17.6 27.6 15 29.2 11.5 29.2C5.5 29.2 0.8 25.6 0.8 19C0.8 14.3 4.3 12.2 3.8 8C3.4 4 5.2 0.8 9 0.8Z',
        fill: 'none',
        stroke: '#c6d2d8',
        strokeWidth: 0.25,
      },
      { type: 'line', x1: 4.5, y1: 12, x2: 9.5, y2: 4.5, stroke: '#ffffff', strokeWidth: 0.35, opacity: 0.7 },
      { type: 'line', x1: 5, y1: 16.5, x2: 12, y2: 6, stroke: '#ffffff', strokeWidth: 0.25, opacity: 0.6 },
    ],
  },

  // Capsule mirror: a tall pill-shaped glass with fully rounded ends in a thin black metal frame.
  'mirror-pill-18x36': {
    w: 18,
    h: 36,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 18, h: 36, rx: 9 },
      { type: 'rect', x: 0.6, y: 0.6, w: 16.8, h: 34.8, rx: 8.4, fill: 'glass' },
      { type: 'line', x1: 3.5, y1: 12, x2: 8, y2: 5, stroke: '#ffffff', strokeWidth: 0.35, opacity: 0.7 },
      { type: 'line', x1: 3.8, y1: 17, x2: 10.5, y2: 6.5, stroke: '#ffffff', strokeWidth: 0.25, opacity: 0.6 },
    ],
  },

  // Arched oak mirror: a tall round-topped glass in a flat, fairly wide light-oak frame.
  'mirror-arch-oak-20x30': {
    w: 20,
    h: 30,
    parts: [
      { type: 'path', d: 'M0 30V10A10 10 0 0 1 20 10V30Z' },
      { type: 'path', d: 'M0.7 29.3V10M19.3 29.3V10', fill: 'none', stroke: '#bf9c69', strokeWidth: 0.15 },
      { type: 'path', d: 'M1.6 28.4V10A8.4 8.4 0 0 1 18.4 10V28.4Z', fill: '#b8955f' },
      { type: 'path', d: 'M1.9 28.1V10A8.1 8.1 0 0 1 18.1 10V28.1Z', fill: 'glass' },
      { type: 'line', x1: 4, y1: 13, x2: 8, y2: 6, stroke: '#ffffff', strokeWidth: 0.35, opacity: 0.7 },
      { type: 'line', x1: 4.3, y1: 17.5, x2: 10.2, y2: 7.4, stroke: '#ffffff', strokeWidth: 0.25, opacity: 0.6 },
    ],
  },

  // Textured plaster mirror: a chunky, hand-formed cream plaster ring with a lumpy edge around a smaller round glass.
  'mirror-plaster-round-24': {
    w: 24,
    h: 24,
    parts: [
      {
        type: 'path',
        d: fitPolygon(
          Array.from({ length: 96 }, (_, k) => {
            const a = (k * Math.PI * 2) / 96;
            const r = 11.4 + 0.35 * Math.sin(5 * a + 0.4) + 0.22 * Math.sin(9 * a + 1.3) + 0.12 * Math.sin(17 * a);
            return [12 + r * Math.sin(a), 12 - r * Math.cos(a)] as const;
          }),
          24,
          24,
        ),
      },
      ...[
        [5, 6, 1.6, 0.9],
        [18.5, 5.5, 1.3, 0.8],
        [20, 15, 1.2, 1.5],
        [6, 18.5, 1.7, 1],
        [12.5, 21.2, 1.4, 0.6],
        [3.2, 11.5, 0.6, 1.4],
      ].map(([cx, cy, rx, ry]): ArtPart => ({ type: 'ellipse', cx: cx!, cy: cy!, rx: rx!, ry: ry!, fill: '#ddd0b2', opacity: 0.55 })),
      { type: 'circle', cx: 12, cy: 12, r: 8.4, fill: '#f8f1e2' },
      { type: 'circle', cx: 12, cy: 12, r: 7.6, fill: '#d7c9a8' },
      { type: 'circle', cx: 12, cy: 12, r: 7.3, fill: 'glass' },
      ...glints(12, 12, 7.3),
    ],
  },

  // Black windowpane arch: tall arched glass in black metal, divided into panes with a fanlight of radiating bars in the arch.
  'mirror-arch-windowpane-24x36': {
    w: 24,
    h: 36,
    parts: [
      { type: 'path', d: 'M0 36V12A12 12 0 0 1 24 12V36Z' },
      { type: 'path', d: 'M1.1 34.9V12A10.9 10.9 0 0 1 22.9 12V34.9Z', fill: 'glass' },
      {
        type: 'path',
        d: 'M12 1.1V34.9M1.1 12H22.9M1.1 19.6H22.9M1.1 27.2H22.9M6.55 12V34.9M17.45 12V34.9M12 12L4.3 4.3M12 12L19.7 4.3M8.2 12A3.8 3.8 0 0 1 15.8 12',
        fill: 'none',
        stroke: 'body',
        strokeWidth: 0.5,
      },
      { type: 'line', x1: 2.4, y1: 17.8, x2: 5.2, y2: 13.4, stroke: '#ffffff', strokeWidth: 0.3, opacity: 0.7 },
      { type: 'line', x1: 13.6, y1: 25.4, x2: 16.2, y2: 21.2, stroke: '#ffffff', strokeWidth: 0.3, opacity: 0.6 },
    ],
  },

  // Barnwood mirror: a rough plank frame of weathered wood with black iron straps and rivets across the top and bottom rails.
  'mirror-barn-door-24x36': {
    w: 24,
    h: 36,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 24, h: 36 },
      { type: 'path', d: 'M4 0V36M20 0V36M4 6.5H20M4 29.5H20', fill: 'none', stroke: '#6b4529', strokeWidth: 0.18 },
      { type: 'path', d: 'M1.4 8C1.6 14 1.2 20 1.6 28M2.6 10C2.8 16 2.5 22 2.7 26M21.5 9C21.3 15 21.7 21 21.4 27M22.6 12C22.4 18 22.7 24 22.5 30M7 3.2C11 3 15 3.5 18 3.2M6 33C10 32.8 14 33.3 17 33.1', fill: 'none', stroke: '#8a5d33', strokeWidth: 0.12 },
      { type: 'rect', x: 4, y: 6.5, w: 16, h: 23, fill: '#5c3d2a' },
      { type: 'rect', x: 4.4, y: 6.9, w: 15.2, h: 22.2, fill: 'glass' },
      { type: 'rect', x: 0, y: 1.6, w: 24, h: 2.2, fill: '#1f1f1f' },
      { type: 'rect', x: 0, y: 32.2, w: 24, h: 2.2, fill: '#1f1f1f' },
      ...[1.2, 6, 12, 18, 22.8].flatMap((x): ArtPart[] => [
        { type: 'circle', cx: x, cy: 2.7, r: 0.38, fill: '#4a4a4a' },
        { type: 'circle', cx: x, cy: 33.3, r: 0.38, fill: '#4a4a4a' },
      ]),
      { type: 'line', x1: 6.5, y1: 14, x2: 10.5, y2: 9, stroke: '#ffffff', strokeWidth: 0.3, opacity: 0.7 },
      { type: 'line', x1: 6.8, y1: 18.5, x2: 13, y2: 10.6, stroke: '#ffffff', strokeWidth: 0.22, opacity: 0.6 },
    ],
  },

  // Porthole mirror: a heavy bronze ship's porthole, a bolted outer flange, inner ring, hinge on the left and dog latch on the right.
  'mirror-porthole-22': {
    w: 22,
    h: 22,
    parts: [
      { type: 'circle', cx: 11, cy: 11, r: 11 },
      { type: 'circle', cx: 11, cy: 11, r: 9.2, fill: '#6f4522' },
      ...Array.from({ length: 12 }, (_, k): ArtPart => {
        const [cx, cy] = polar(11, 11, 10.1, ((k + 0.5) * Math.PI) / 6);
        return { type: 'circle', cx, cy, r: 0.42, fill: '#5a3818' };
      }),
      { type: 'circle', cx: 11, cy: 11, r: 8.9, fill: '#b07a43' },
      { type: 'circle', cx: 11, cy: 11, r: 8.9, fill: 'none', stroke: '#6f4522', strokeWidth: 0.15 },
      { type: 'circle', cx: 11, cy: 11, r: 7.3, fill: '#6f4522' },
      { type: 'circle', cx: 11, cy: 11, r: 7, fill: 'glass' },
      { type: 'rect', x: 0.6, y: 9, w: 3.2, h: 4, rx: 0.4, fill: '#9a6634' },
      { type: 'rect', x: 1.2, y: 8.4, w: 1.2, h: 5.2, rx: 0.6, fill: '#6f4522' },
      { type: 'rect', x: 18.6, y: 10, w: 2.8, h: 2, rx: 0.4, fill: '#9a6634' },
      { type: 'circle', cx: 20.4, cy: 11, r: 0.85, fill: '#6f4522' },
      ...glints(11, 11, 7),
    ],
  },

  // Rattan flower mirror: twelve open woven-rattan petal loops radiating from a rattan-wrapped ring around a round glass.
  'mirror-rattan-flower-28': {
    w: 28,
    h: 28,
    parts: [
      { type: 'path', d: flowerPetals.map((a) => petal(14, 14, a, 5.4, 14, 2.9, 0.75)).join(''), evenOdd: true },
      {
        type: 'path',
        d: flowerPetals.map((a) => petal(14, 14, a, 5.6, 13.6, 2.5, 0.01).split('M')[1]).map((s) => `M${s}`).join(''),
        fill: 'none',
        stroke: '#b59c62',
        strokeWidth: 0.1,
      },
      { type: 'circle', cx: 14, cy: 14, r: 7.2 },
      ...Array.from({ length: 36 }, (_, k): ArtPart => {
        const a = (k * Math.PI) / 18;
        const [x1, y1] = polar(14, 14, 6.2, a + 0.05);
        const [x2, y2] = polar(14, 14, 7.1, a - 0.05);
        return { type: 'line', x1, y1, x2, y2, stroke: '#b59c62', strokeWidth: 0.12 };
      }),
      { type: 'circle', cx: 14, cy: 14, r: 6.15, fill: '#b59c62' },
      { type: 'circle', cx: 14, cy: 14, r: 6, fill: 'glass' },
      ...glints(14, 14, 6),
    ],
  },

  // Rattan mirror with macramé: a round glass in a wrapped rattan ring, a cream macramé band and fringe hanging ~7in below.
  'mirror-rattan-macrame-23': {
    w: 23,
    h: 30,
    parts: [
      { type: 'circle', cx: 11.5, cy: 11.5, r: 11.5 },
      ...Array.from({ length: 48 }, (_, k): ArtPart => {
        const a = (k * Math.PI) / 24;
        const [x1, y1] = polar(11.5, 11.5, 9.1, a + 0.04);
        const [x2, y2] = polar(11.5, 11.5, 11.3, a - 0.04);
        return { type: 'line', x1, y1, x2, y2, stroke: '#b59c62', strokeWidth: 0.12 };
      }),
      { type: 'circle', cx: 11.5, cy: 11.5, r: 9, fill: '#b59c62' },
      { type: 'circle', cx: 11.5, cy: 11.5, r: 8.8, fill: 'glass' },
      ...glints(11.5, 11.5, 8.8),
      { type: 'path', d: 'M6.4 23.6H16.6L16.1 30H6.9Z', fill: '#efe5cf' },
      {
        type: 'path',
        d: Array.from({ length: 13 }, (_, k) => {
          const x = 7 + k * 0.75;
          return `M${f(x)} 24.4L${f(x + (k - 6) * 0.03)} 29.9`;
        }).join(''),
        fill: 'none',
        stroke: '#d6c7a2',
        strokeWidth: 0.12,
      },
      { type: 'path', d: 'M5 20.4Q11.5 23.4 18 20.4L17.2 24.2Q11.5 25.4 5.8 24.2Z', fill: '#efe5cf' },
      {
        type: 'path',
        d: 'M6.2 21.3L8.3 24.4L10.4 22.3L12.6 24.6L14.7 22.3L16.8 24.4M8.3 21.9L10.4 24.6L12.6 22.6L14.7 24.6M5.6 23.4L6.2 21.3M17.4 23.4L16.8 21.6',
        fill: 'none',
        stroke: '#cdbd96',
        strokeWidth: 0.16,
      },
      { type: 'path', d: 'M5 20.4Q11.5 23.4 18 20.4', fill: 'none', stroke: '#e3d6b8', strokeWidth: 0.5 },
      ...[7.3, 9.4, 11.5, 13.6, 15.7].map((cx): ArtPart => ({ type: 'circle', cx, cy: 24.5, r: 0.45, fill: '#e3d6b8' })),
    ],
  },

  // Federal convex mirror: round gilt frame studded with gilt balls, an ebonised inner fillet, convex glass, a spread-winged eagle crest on a plinth and a small acanthus drop below.
  'mirror-convex-federal-20x30': {
    w: 20,
    h: 30,
    parts: [
      { type: 'circle', cx: 10, cy: 17, r: 10 },
      { type: 'path', d: 'M9.4 4.2C8 3 6.2 1.6 4.2 0C4.9 1.4 5.4 2.6 6 3.6C5.3 3.5 4.7 3.3 4.2 3.1C5.2 4.6 6.6 5.6 8.2 6L9.4 6Z' },
      { type: 'path', d: 'M10.6 4.2C12 3 13.8 1.6 15.8 0C15.1 1.4 14.6 2.6 14 3.6C14.7 3.5 15.3 3.3 15.8 3.1C14.8 4.6 13.4 5.6 11.8 6L10.6 6Z' },
      { type: 'path', d: 'M6 3.6C6.9 3.9 7.8 4.6 8.6 5.2M14 3.6C13.1 3.9 12.2 4.6 11.4 5.2', fill: 'none', stroke: '#a8822a', strokeWidth: 0.12 },
      { type: 'ellipse', cx: 10, cy: 4.6, rx: 0.9, ry: 1.7 },
      { type: 'circle', cx: 10, cy: 2.6, r: 0.6 },
      { type: 'path', d: 'M10.4 2.5L11.2 2.8L10.4 3Z', fill: '#a8822a' },
      { type: 'path', d: 'M9.2 6L10.8 6L11.4 7.2L8.6 7.2Z' },
      { type: 'rect', x: 7.8, y: 6.9, w: 4.4, h: 0.6, rx: 0.2, fill: '#a8822a' },
      { type: 'path', d: 'M8.6 26.6C8.7 27.9 9.5 29.1 10 30C10.5 29.1 11.3 27.9 11.4 26.6Z' },
      { type: 'path', d: 'M10 26.8V29.2M9.2 27.2C9.5 28 9.7 28.5 10 29M10.8 27.2C10.5 28 10.3 28.5 10 29', fill: 'none', stroke: '#a8822a', strokeWidth: 0.1 },
      { type: 'circle', cx: 10, cy: 17, r: 9.35, fill: '#a8822a' },
      ...Array.from({ length: 28 }, (_, k): ArtPart => {
        const [cx, cy] = polar(10, 17, 8.7, (k * Math.PI * 2) / 28);
        return { type: 'circle', cx, cy, r: 0.55 };
      }),
      { type: 'circle', cx: 10, cy: 17, r: 8, fill: '#e2c35e' },
      { type: 'circle', cx: 10, cy: 17, r: 7.6, fill: '#1f1f1f' },
      { type: 'circle', cx: 10, cy: 17, r: 7, fill: 'glass' },
      { type: 'path', d: 'M4.6 15.4A5.8 5.8 0 0 1 8.4 11.4', fill: 'none', stroke: '#ffffff', strokeWidth: 0.35, opacity: 0.7 },
      { type: 'path', d: 'M5.4 18A4.8 4.8 0 0 1 6.6 14', fill: 'none', stroke: '#ffffff', strokeWidth: 0.25, opacity: 0.6 },
      { type: 'circle', cx: 10, cy: 17, r: 5, fill: 'none', stroke: '#c9d3d8', strokeWidth: 0.12, opacity: 0.8 },
    ],
  },

  // Ornate gilt oval: an oval glass in a carved gilt frame with a beaded inner edge, a ribbon-bow crest and leafy scrolls at the base.
  'mirror-oval-gilt-ornate-18x26': {
    w: 18,
    h: 26,
    parts: [
      { type: 'ellipse', cx: 9, cy: 14.5, rx: 9, ry: 11.5 },
      { type: 'path', d: 'M8.6 2.4C7.2 -0.7 4.1 -0.7 4.3 1.6C4.5 3.4 7 3.4 8.6 2.4ZM9.4 2.4C10.8 -0.7 13.9 -0.7 13.7 1.6C13.5 3.4 11 3.4 9.4 2.4Z' },
      { type: 'path', d: 'M8.6 2.4C7.2 1.2 5.6 1.1 5.4 1.9C5.3 2.6 7 2.7 8.6 2.4ZM9.4 2.4C10.8 1.2 12.4 1.1 12.6 1.9C12.7 2.6 11 2.7 9.4 2.4Z', fill: '#a8822a' },
      { type: 'path', d: 'M8.2 2.7C7.2 3.4 6.2 3.6 5.2 3.7M9.8 2.7C10.8 3.4 11.8 3.6 12.8 3.7', fill: 'none', stroke: 'body', strokeWidth: 0.45 },
      { type: 'ellipse', cx: 9, cy: 2.4, rx: 0.75, ry: 0.65 },
      { type: 'ellipse', cx: 9, cy: 14.5, rx: 8.3, ry: 10.8, fill: 'none', stroke: '#a8822a', strokeWidth: 0.15 },
      { type: 'path', d: 'M3 21.5C3.8 23.6 5.6 24.8 7.4 25.2M4.4 21.2C5 22.8 6.2 23.6 7.6 24M15 21.5C14.2 23.6 12.4 24.8 10.6 25.2M13.6 21.2C13 22.8 11.8 23.6 10.4 24M1.6 11C1.2 13 1.2 16 1.6 18M16.4 11C16.8 13 16.8 16 16.4 18', fill: 'none', stroke: '#a8822a', strokeWidth: 0.18 },
      { type: 'ellipse', cx: 9, cy: 14.5, rx: 7.6, ry: 9.9, fill: '#a8822a' },
      ...Array.from({ length: 32 }, (_, k): ArtPart => {
        const a = (k * Math.PI * 2) / 32;
        return { type: 'circle', cx: f(9 + 7.25 * Math.sin(a)), cy: f(14.5 - 9.55 * Math.cos(a)), r: 0.28, fill: '#e2c35e' };
      }),
      { type: 'ellipse', cx: 9, cy: 14.5, rx: 6.85, ry: 9.15, fill: '#a8822a' },
      { type: 'ellipse', cx: 9, cy: 14.5, rx: 6.6, ry: 8.9, fill: 'glass' },
      { type: 'line', x1: 4, y1: 13, x2: 7, y2: 7.6, stroke: '#ffffff', strokeWidth: 0.28, opacity: 0.7 },
      { type: 'line', x1: 4.4, y1: 16.6, x2: 8.6, y2: 9, stroke: '#ffffff', strokeWidth: 0.2, opacity: 0.6 },
    ],
  },
};
