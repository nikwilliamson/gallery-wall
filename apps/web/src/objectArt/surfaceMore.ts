import type { ObjectArtSet } from './types';

/** A brass candlestick about 1.5in wide, centred on `cx`, with a cream taper rising to the top. */
const candlestick = (cx: number) =>
  [
    { type: 'rect', x: cx - 0.17, y: 0, w: 0.34, h: 3.6, rx: 0.12, fill: '#efe5cf' },
    { type: 'path', d: `M${cx - 0.03} 0.05 Q${cx + 0.1} 0.3 ${cx} 0.55`, fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.05 },
    {
      type: 'path',
      d: `M${cx - 0.75} 10 L${cx + 0.75} 10 L${cx + 0.7} 9.6 Q${cx + 0.6} 9.3 ${cx + 0.25} 9.15 L${cx + 0.2} 8.6 Q${cx + 0.38} 8.3 ${cx + 0.2} 8 L${cx + 0.13} 5.4 Q${cx + 0.32} 5.15 ${cx + 0.13} 4.9 L${cx + 0.13} 4.3 Q${cx + 0.45} 4.2 ${cx + 0.45} 3.75 L${cx + 0.3} 3.55 L${cx - 0.3} 3.55 L${cx - 0.45} 3.75 Q${cx - 0.45} 4.2 ${cx - 0.13} 4.3 L${cx - 0.13} 4.9 Q${cx - 0.32} 5.15 ${cx - 0.13} 5.4 L${cx - 0.2} 8 Q${cx - 0.38} 8.3 ${cx - 0.2} 8.6 L${cx - 0.25} 9.15 Q${cx - 0.6} 9.3 ${cx - 0.7} 9.6 Z`,
    },
    { type: 'line', x1: cx - 0.06, y1: 4.4, x2: cx - 0.08, y2: 8.4, stroke: '#e9cf7c', strokeWidth: 0.07, opacity: 0.8 },
    { type: 'line', x1: cx - 0.68, y1: 9.65, x2: cx + 0.68, y2: 9.65, stroke: '#9c7a26', strokeWidth: 0.06 },
  ] as const;

/** A heart-shaped pothos leaf at (x, y), size s, tilted by deg. */
const leaf = (x: number, y: number, s: number, deg: number, fill: `#${string}`) => {
  const a = (deg * Math.PI) / 180;
  const p = (u: number, v: number) => `${(x + s * (u * Math.cos(a) - v * Math.sin(a))).toFixed(3)} ${(y + s * (u * Math.sin(a) + v * Math.cos(a))).toFixed(3)}`;
  return {
    type: 'path',
    d: `M${p(0, 0.08)} C${p(-0.3, -0.12)} ${p(-0.62, 0.12)} ${p(-0.5, 0.45)} C${p(-0.38, 0.75)} ${p(-0.1, 0.9)} ${p(0, 1)} C${p(0.1, 0.9)} ${p(0.38, 0.75)} ${p(0.5, 0.45)} C${p(0.62, 0.12)} ${p(0.3, -0.12)} ${p(0, 0.08)} Z`,
    fill,
  } as const;
};

const POTHOS_LEAVES: readonly (readonly [number, number, number, number])[] = [
  [3, 0, 1.5, 0],
  [1.9, 0.6, 1.5, 30],
  [4.1, 0.6, 1.5, -30],
  [1.23, 1.8, 1.5, 55],
  [4.77, 1.8, 1.5, -55],
  [2.5, 1.7, 1.5, 12],
  [3.6, 1.6, 1.5, -15],
  [1.6, 3.2, 1.5, 35],
  [4.4, 3.2, 1.5, -35],
  [3.0, 3.4, 1.5, 0],
  [0.9, 4.6, 1.4, 25],
  [5.1, 4.6, 1.4, -25],
  [2.2, 5.2, 1.4, 15],
  [3.8, 5.2, 1.4, -15],
  [3.0, 6.6, 1.4, 0],
  [1.4, 6.8, 1.3, 20],
  [4.6, 6.8, 1.3, -20],
  [0.75, 8.6, 1.2, 8],
  [5.25, 9.0, 1.2, -8],
  [0.72, 10.6, 1.1, 4],
  [5.3, 11.1, 1.1, -4],
  [0.75, 12.3, 1.0, 0],
];

export const ART: ObjectArtSet = {
  // Classic Chinese ginger jar: round-shouldered blue body, domed lid with a knob, white prunus blossoms and bands.
  'surface-ginger-jar-8x12': {
    w: 8,
    h: 12,
    parts: [
      { type: 'path', d: 'M2.6 3.1 C0.2 3.6 -0.1 6.8 0.4 8.4 C0.9 10.2 1.9 11.3 2.6 11.6 L2.6 12 L5.4 12 L5.4 11.6 C6.1 11.3 7.1 10.2 7.6 8.4 C8.1 6.8 7.8 3.6 5.4 3.1 Z' },
      { type: 'path', d: 'M2.2 3.2 C2.2 1.6 3 1.1 4 1.1 C5 1.1 5.8 1.6 5.8 3.2 Z' },
      { type: 'ellipse', cx: 4, cy: 0.62, rx: 0.65, ry: 0.62 },
      { type: 'rect', x: 2.1, y: 2.95, w: 3.8, h: 0.35, rx: 0.1, fill: '#f6f5f1' },
      { type: 'path', d: 'M1.2 4.4 Q4 3.6 6.8 4.4', fill: 'none', stroke: '#f6f5f1', strokeWidth: 0.18 },
      { type: 'path', d: 'M1.4 10.4 Q4 11.1 6.6 10.4', fill: 'none', stroke: '#f6f5f1', strokeWidth: 0.18 },
      { type: 'path', d: 'M1.5 9.3 C2.4 8.2 3.2 7.8 3.4 6.4 M3.1 7.3 C4 6.9 4.9 7.2 5.9 6.2 M4.7 6.9 C5 7.9 5.6 8.6 6.4 8.8', fill: 'none', stroke: '#d9e4f2', strokeWidth: 0.12 },
      ...([
        [3.4, 6.2],
        [5.9, 6.1],
        [6.4, 8.8],
        [2.3, 8.3],
        [4.3, 9.3],
        [1.6, 6.1],
        [4.7, 5.1],
      ] as const).flatMap(([x, y]) => [
        ...Array.from({ length: 5 }, (_, k) => {
          const a = (k * 2 * Math.PI) / 5;
          return { type: 'circle', cx: x + 0.24 * Math.sin(a), cy: y - 0.24 * Math.cos(a), r: 0.2, fill: '#f6f5f1' } as const;
        }),
        { type: 'circle', cx: x, cy: y, r: 0.09, fill: '#3f6ea8' } as const,
      ]),
      { type: 'circle', cx: 3.4, cy: 2.2, r: 0.3, fill: '#f6f5f1' },
      { type: 'circle', cx: 4.7, cy: 2.0, r: 0.3, fill: '#f6f5f1' },
      { type: 'circle', cx: 4, cy: 0.62, r: 0.22, fill: '#f6f5f1' },
    ],
  },

  // Small black glazed bowl, wide rim and low foot, its cracks mended in meandering gold seams.
  'surface-kintsugi-bowl-6x3': {
    w: 6,
    h: 3,
    parts: [
      { type: 'path', d: 'M0 0.25 L6 0.25 C5.9 1.8 4.9 2.55 3.9 2.65 L4 3 L2 3 L2.1 2.65 C1.1 2.55 0.1 1.8 0 0.25 Z' },
      { type: 'ellipse', cx: 3, cy: 0.25, rx: 3, ry: 0.25, fill: '#2e2e2e' },
      { type: 'ellipse', cx: 3, cy: 0.27, rx: 2.75, ry: 0.15, fill: '#141414' },
      { type: 'path', d: 'M1.3 0.45 L1.6 1.1 L1.4 1.6 L1.9 2.3', fill: 'none', stroke: '#c9a03a', strokeWidth: 0.09 },
      { type: 'path', d: 'M4.1 0.45 L3.8 1.0 L4.3 1.5 L4.0 2.1 M4.3 1.5 L4.9 1.7', fill: 'none', stroke: '#c9a03a', strokeWidth: 0.09 },
      { type: 'path', d: 'M2.7 1.9 L3.2 2.2 L3.6 2.1', fill: 'none', stroke: '#c9a03a', strokeWidth: 0.07 },
      { type: 'path', d: 'M0.6 0.9 Q1 1.9 2 2.3', fill: 'none', stroke: '#ffffff', strokeWidth: 0.07, opacity: 0.3 },
    ],
  },

  // Wide, shallow turned wooden bowl on a small foot ring, with lathe rings and grain.
  'surface-wood-bowl-10x4': {
    w: 10,
    h: 4,
    parts: [
      { type: 'path', d: 'M0 0.35 L10 0.35 C9.8 2.3 8.4 3.4 6.6 3.6 L6.7 4 L3.3 4 L3.4 3.6 C1.6 3.4 0.2 2.3 0 0.35 Z' },
      { type: 'ellipse', cx: 5, cy: 0.35, rx: 5, ry: 0.35, fill: '#b98552' },
      { type: 'ellipse', cx: 5, cy: 0.38, rx: 4.6, ry: 0.22, fill: '#7d5530' },
      { type: 'path', d: 'M0.45 1.3 Q5 1.9 9.55 1.3', fill: 'none', stroke: '#7d5530', strokeWidth: 0.08 },
      { type: 'path', d: 'M1.3 2.4 Q5 3.0 8.7 2.4', fill: 'none', stroke: '#7d5530', strokeWidth: 0.07, opacity: 0.8 },
      { type: 'path', d: 'M1.6 0.9 C3 1.5 4 0.9 5.5 1.5 C6.6 1.9 7.6 1.3 8.6 1.6', fill: 'none', stroke: '#8a5f36', strokeWidth: 0.05, opacity: 0.7 },
      { type: 'path', d: 'M2.4 2.0 C3.8 2.5 5 2.1 6.2 2.6 C7 2.9 7.6 2.4 7.9 2.5', fill: 'none', stroke: '#8a5f36', strokeWidth: 0.05, opacity: 0.7 },
      { type: 'rect', x: 3.3, y: 3.6, w: 3.4, h: 0.12, fill: '#6b4627' },
    ],
  },

  // Pair of traditional turned brass candlesticks (knopped stems, bobeche cups, domed feet) holding cream tapers.
  'surface-candlesticks-brass': {
    w: 3,
    h: 10,
    parts: [...candlestick(0.75), ...candlestick(2.25)],
  },

  // Minimal black iron taper holder: a flat round base disc, slim stem and a small cup with a white taper.
  'surface-candleholder-black-3x8': {
    w: 3,
    h: 8,
    parts: [
      { type: 'path', d: 'M0 8 L3 8 L3 7.7 Q3 7.55 2.8 7.55 L1.6 7.55 L1.6 4.4 Q2.05 4.4 2.05 3.95 L2.05 3.55 L0.95 3.55 L0.95 3.95 Q0.95 4.4 1.4 4.4 L1.4 7.55 L0.2 7.55 Q0 7.55 0 7.7 Z' },
      { type: 'rect', x: 1.22, y: 0.35, w: 0.56, h: 3.25, rx: 0.1, fill: '#f6f5f1' },
      { type: 'path', d: 'M1.5 0 Q1.62 0.18 1.5 0.38', fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.05 },
      { type: 'line', x1: 1.47, y1: 4.6, x2: 1.47, y2: 7.4, stroke: '#5a5a5a', strokeWidth: 0.05 },
      { type: 'line', x1: 0.25, y1: 7.7, x2: 2.75, y2: 7.7, stroke: '#4a4a4a', strokeWidth: 0.05 },
    ],
  },

  // Pothos in a white cylinder pot: a mound of heart-shaped leaves with vines trailing down both sides of the pot.
  'surface-pothos-pot-6x14': {
    w: 6,
    h: 14,
    parts: [
      { type: 'path', d: 'M1 8.2 L5 8.2 L4.72 14 L1.28 14 Z', fill: '#f6f5f1' },
      { type: 'rect', x: 0.9, y: 8.2, w: 4.2, h: 0.5, rx: 0.08, fill: '#e6e4de' },
      { type: 'path', d: 'M2.4 8.3 C2.2 7 1.8 5.6 1.6 4 M3 8.3 L3 5 M3.6 8.3 C3.8 7 4.2 5.6 4.4 4', fill: 'none', stroke: '#3d6b3d', strokeWidth: 0.1 },
      { type: 'path', d: 'M1.3 8.2 C0.6 9.2 0.7 11.4 0.75 12.4 M4.7 8.2 C5.4 9.2 5.3 10.6 5.3 11.2', fill: 'none', stroke: '#3d6b3d', strokeWidth: 0.08 },
      ...POTHOS_LEAVES.map(([x, y, s, deg], k) => leaf(x, y, s, deg, k % 3 === 0 ? '#6fa86a' : k % 3 === 1 ? '#5a8f5a' : '#4a7a4a')),
      ...POTHOS_LEAVES.slice(0, 17).map(([x, y, s, deg]) => {
        const a = (deg * Math.PI) / 180;
        return { type: 'line', x1: x, y1: y, x2: x - 0.75 * s * Math.sin(a), y2: y + 0.75 * s * Math.cos(a), stroke: '#c9dfa8', strokeWidth: 0.05, opacity: 0.7 } as const;
      }),
    ],
  },

  // Antique white ironstone pitcher: full rounded belly, flared lip with a pinched spout, big loop handle, low foot.
  'surface-ironstone-pitcher-7x9': {
    w: 7,
    h: 9,
    parts: [
      { type: 'path', d: 'M5.3 1.6 C6.6 1.6 7 2.6 7 3.6 C7 5.0 6.2 6.0 5.2 6.6 L5.1 5.9 C5.9 5.4 6.3 4.6 6.3 3.6 C6.3 2.7 5.9 2.3 5.3 2.3 Z' },
      { type: 'path', d: 'M0 0.2 C0.9 0.5 1.6 0.6 2.2 0.6 L5.6 0.4 L5.4 1.0 C5.2 1.6 5.2 2.2 5.5 2.9 C6.1 4.2 6.1 6.4 5.0 7.9 L5.3 8.4 L5.3 9 L1.5 9 L1.5 8.4 L1.8 7.9 C0.7 6.4 0.7 4.2 1.3 2.9 C1.6 2.2 1.5 1.5 1.2 1.1 C0.8 0.7 0.3 0.6 0 0.2 Z' },
      { type: 'path', d: 'M2.2 0.6 L5.6 0.4 L5.5 0.75 L2.1 0.95 Z', fill: '#e2ded4' },
      { type: 'line', x1: 1.6, y1: 2.5, x2: 5.4, y2: 2.5, stroke: '#dcd8cd', strokeWidth: 0.1 },
      { type: 'line', x1: 1.6, y1: 8.35, x2: 5.2, y2: 8.35, stroke: '#dcd8cd', strokeWidth: 0.1 },
      { type: 'path', d: 'M2.1 3.6 C1.8 4.8 1.9 6.1 2.4 7.1', fill: 'none', stroke: '#ffffff', strokeWidth: 0.18, opacity: 0.9 },
      { type: 'path', d: 'M5.2 3.4 C5.6 4.6 5.5 6.3 4.8 7.4', fill: 'none', stroke: '#d6d1c4', strokeWidth: 0.14, opacity: 0.8 },
    ],
  },

  // Black metal candle lantern: ring handle, pyramid cap, square glazed frame with a pillar candle, stepped base.
  'surface-lantern-8x14': {
    w: 8,
    h: 14,
    parts: [
      { type: 'path', d: 'M0.7 3.3 L7.3 3.3 L7.3 12.9 L0.7 12.9 Z' },
      { type: 'circle', cx: 4, cy: 0.8, r: 0.65, fill: 'none', stroke: 'body', strokeWidth: 0.3 },
      { type: 'path', d: 'M3.5 1.4 L4.5 1.4 L4.6 1.8 L7.0 3.0 L7.4 3.0 L7.4 3.5 L0.6 3.5 L0.6 3.0 L1.0 3.0 L3.4 1.8 Z' },
      { type: 'rect', x: 1.2, y: 3.8, w: 5.6, h: 8.6, fill: '#e3ebec' },
      { type: 'rect', x: 3.0, y: 8.6, w: 2.0, h: 3.8, rx: 0.1, fill: '#f6f0dc' },
      { type: 'path', d: 'M4 7.5 C4.4 8 4.3 8.4 4 8.5 C3.7 8.4 3.6 8 4 7.5 Z', fill: '#f2c14e' },
      { type: 'circle', cx: 4, cy: 8.2, r: 1.2, fill: '#fbe7a8', opacity: 0.35 },
      { type: 'line', x1: 4, y1: 3.8, x2: 4, y2: 7.2, stroke: 'body', strokeWidth: 0.12 },
      { type: 'line', x1: 1.2, y1: 6.2, x2: 6.8, y2: 6.2, stroke: 'body', strokeWidth: 0.12 },
      { type: 'path', d: 'M0 13.2 L0.4 12.7 L7.6 12.7 L8 13.2 L8 14 L0 14 Z' },
      { type: 'path', d: 'M1.6 4.4 L2.6 5.4 M1.6 5.1 L2.0 5.5', fill: 'none', stroke: '#ffffff', strokeWidth: 0.08, opacity: 0.7 },
    ],
  },

  // Bell-shaped glass cloche with a round knob finial, resting on a turned wooden base plate.
  'surface-cloche-6x10': {
    w: 6,
    h: 10,
    parts: [
      { type: 'path', d: 'M0.35 9.4 L0.35 4.2 C0.35 2.2 1.6 1.2 3 1.2 C4.4 1.2 5.65 2.2 5.65 4.2 L5.65 9.4 Z', fill: '#dfeaee', opacity: 0.55 },
      { type: 'path', d: 'M0.35 9.4 L0.35 4.2 C0.35 2.2 1.6 1.2 3 1.2 C4.4 1.2 5.65 2.2 5.65 4.2 L5.65 9.4', fill: 'none', stroke: '#9fb4bb', strokeWidth: 0.1 },
      { type: 'rect', x: 2.75, y: 0.75, w: 0.5, h: 0.6, fill: '#c8d9de', stroke: '#9fb4bb', strokeWidth: 0.06 },
      { type: 'circle', cx: 3, cy: 0.5, r: 0.48, fill: '#d6e4e8', stroke: '#9fb4bb', strokeWidth: 0.06 },
      { type: 'rect', x: 0.2, y: 9.15, w: 5.6, h: 0.3, rx: 0.05, fill: '#cfdde1', stroke: '#9fb4bb', strokeWidth: 0.05 },
      { type: 'path', d: 'M0 9.45 L6 9.45 L5.8 10 L0.2 10 Z', fill: '#8a5f36' },
      { type: 'path', d: 'M1.1 3.8 C1.1 2.9 1.5 2.3 2.1 2.0', fill: 'none', stroke: '#ffffff', strokeWidth: 0.14, opacity: 0.8 },
      { type: 'line', x1: 1.1, y1: 4.4, x2: 1.1, y2: 7.8, stroke: '#ffffff', strokeWidth: 0.14, opacity: 0.6 },
    ],
  },

  // Vintage desk globe: blue oceans with tan continents, half-meridian arc, turned wooden stem and round base.
  'surface-globe-12x16': {
    w: 12,
    h: 16,
    parts: [
      { type: 'circle', cx: 5.6, cy: 6.4, r: 5.6 },
      { type: 'path', d: 'M2.6 3.0 C3.4 2.3 4.6 2.4 5.0 3.2 C5.2 4.0 4.2 4.6 4.4 5.6 C4.6 6.6 3.8 7.0 3.4 6.2 C2.8 5.2 2.0 4.4 2.0 3.8 Z', fill: '#d8c38a' },
      { type: 'path', d: 'M4.0 7.6 C4.8 7.4 5.4 8.2 5.2 9.2 C5.0 10.2 4.4 11.0 4.0 10.6 C3.6 9.8 3.6 8.4 4.0 7.6 Z', fill: '#d8c38a' },
      { type: 'path', d: 'M6.2 2.6 C7.2 2.2 9.0 2.4 9.6 3.4 C10.0 4.2 9.2 4.6 8.6 4.8 C8.0 5.0 8.2 5.8 7.6 5.6 C7.0 5.4 6.8 4.6 6.4 4.4 C5.8 4.0 5.6 3.0 6.2 2.6 Z', fill: '#d8c38a' },
      { type: 'path', d: 'M6.6 6.0 C7.4 5.8 8.2 6.4 8.2 7.4 C8.2 8.6 7.4 9.6 7.0 9.4 C6.6 9.0 6.8 8.0 6.4 7.4 C6.2 6.8 6.2 6.2 6.6 6.0 Z', fill: '#d8c38a' },
      { type: 'path', d: 'M9.0 8.6 C9.6 8.4 10.0 8.8 9.8 9.3 C9.5 9.7 8.9 9.6 9.0 8.6 Z', fill: '#d8c38a' },
      { type: 'path', d: 'M0.02 6.4 Q5.6 7.6 11.18 6.4', fill: 'none', stroke: '#2e5687', strokeWidth: 0.06 },
      { type: 'path', d: 'M5.6 0.8 Q7.9 6.4 5.6 12', fill: 'none', stroke: '#2e5687', strokeWidth: 0.06 },
      { type: 'path', d: 'M5.6 0.8 Q3.3 6.4 5.6 12', fill: 'none', stroke: '#2e5687', strokeWidth: 0.06 },
      { type: 'path', d: 'M5.6 0.2 A6.2 6.2 0 0 1 5.6 12.6', fill: 'none', stroke: '#8c5a2e', strokeWidth: 0.4 },
      { type: 'circle', cx: 5.6, cy: 0.42, r: 0.25, fill: '#c9a03a' },
      { type: 'path', d: 'M5.2 12.5 L6.0 12.5 L6.1 13.1 Q6.5 13.4 6.1 13.7 L6.2 14.4 L5.0 14.4 L5.1 13.7 Q4.7 13.4 5.1 13.1 Z', fill: '#7a5232' },
      { type: 'path', d: 'M1.8 16 L9.4 16 L9.4 15.4 Q9.2 14.4 5.6 14.3 Q2.0 14.4 1.8 15.4 Z', fill: '#7a5232' },
      { type: 'line', x1: 1.9, y1: 15.4, x2: 9.3, y2: 15.4, stroke: '#5c3d2a', strokeWidth: 0.08 },
    ],
  },

  // Vintage rangefinder camera: black leatherette body, chrome top plate with knobs and viewfinder windows, big lens.
  'surface-vintage-camera-5x4': {
    w: 5,
    h: 4,
    parts: [
      { type: 'path', d: 'M0 1.3 Q0 0.75 0.4 0.75 L4.6 0.75 Q5 0.75 5 1.3 L5 3.7 Q5 4 4.7 4 L0.3 4 Q0 4 0 3.7 Z', fill: '#b7babf' },
      { type: 'rect', x: 0, y: 1.6, w: 5, h: 2.05, fill: '#1f1f1f' },
      { type: 'rect', x: 0.5, y: 0.3, w: 0.7, h: 0.45, rx: 0.06, fill: '#a3a6ab' },
      { type: 'rect', x: 3.7, y: 0.4, w: 0.8, h: 0.35, rx: 0.06, fill: '#a3a6ab' },
      { type: 'rect', x: 3.95, y: 0, w: 0.3, h: 0.4, rx: 0.06, fill: '#c9ccd1' },
      { type: 'rect', x: 0.45, y: 1.0, w: 0.55, h: 0.4, rx: 0.04, fill: '#3a4048' },
      { type: 'rect', x: 1.75, y: 1.0, w: 0.6, h: 0.4, rx: 0.04, fill: '#3a4048' },
      { type: 'rect', x: 3.6, y: 1.0, w: 0.75, h: 0.4, rx: 0.04, fill: '#c9d1d8' },
      { type: 'circle', cx: 2.5, cy: 2.6, r: 1.25, fill: '#b7babf' },
      { type: 'circle', cx: 2.5, cy: 2.6, r: 1.0, fill: '#2a2a2a' },
      { type: 'circle', cx: 2.5, cy: 2.6, r: 0.7, fill: '#3a4a5c' },
      { type: 'circle', cx: 2.5, cy: 2.6, r: 0.4, fill: '#1a2430' },
      { type: 'circle', cx: 2.3, cy: 2.4, r: 0.14, fill: '#ffffff', opacity: 0.6 },
    ],
  },

  // Silver-plate loving cup trophy: a deep bowl with two looping side handles, a slim stem and a stepped foot.
  'surface-trophy-cup-6x10': {
    w: 6,
    h: 10,
    parts: [
      { type: 'path', d: 'M1.0 0.4 L5.0 0.4 C5.0 3.4 4.4 5.0 3.3 5.5 L3.25 6.6 Q3.7 6.8 3.25 7.0 L3.3 7.9 L4.0 8.3 L4.0 8.9 L4.6 9.2 L4.6 10 L1.4 10 L1.4 9.2 L2.0 8.9 L2.0 8.3 L2.7 7.9 L2.75 7.0 Q2.3 6.8 2.75 6.6 L2.7 5.5 C1.6 5.0 1.0 3.4 1.0 0.4 Z' },
      { type: 'path', d: 'M1.05 1.0 C-0.2 1.0 -0.2 3.6 1.7 4.6', fill: 'none', stroke: 'body', strokeWidth: 0.35 },
      { type: 'path', d: 'M4.95 1.0 C6.2 1.0 6.2 3.6 4.3 4.6', fill: 'none', stroke: 'body', strokeWidth: 0.35 },
      { type: 'rect', x: 0.85, y: 0, w: 4.3, h: 0.45, rx: 0.15 },
      { type: 'line', x1: 1.1, y1: 1.1, x2: 4.9, y2: 1.1, stroke: '#8d9096', strokeWidth: 0.07 },
      { type: 'path', d: 'M1.7 1.5 C1.7 3.2 2.1 4.3 2.7 4.8', fill: 'none', stroke: '#ffffff', strokeWidth: 0.2, opacity: 0.8 },
      { type: 'rect', x: 2.3, y: 2.3, w: 1.4, h: 1.0, rx: 0.1, fill: 'none', stroke: '#8d9096', strokeWidth: 0.06 },
      { type: 'line', x1: 1.4, y1: 9.2, x2: 4.6, y2: 9.2, stroke: '#8d9096', strokeWidth: 0.06 },
      { type: 'line', x1: 2.0, y1: 8.3, x2: 4.0, y2: 8.3, stroke: '#8d9096', strokeWidth: 0.06 },
    ],
  },

  // Mid-century mushroom table lamp: a wide white glass dome shade, glowing warm, on a stubby flared base.
  'surface-mushroom-lamp-10x13': {
    w: 10,
    h: 13,
    parts: [
      { type: 'path', d: 'M0 6.6 C0 2.2 2.4 0 5 0 C7.6 0 10 2.2 10 6.6 C10 7 9.8 7.1 9.4 7.1 L0.6 7.1 C0.2 7.1 0 7 0 6.6 Z', fill: '#fbf3dc' },
      { type: 'path', d: 'M3.4 7.1 L6.6 7.1 C6.2 8.4 6.0 10 6.2 11.2 C6.4 12 7.4 12.4 8.2 12.6 L8.2 13 L1.8 13 L1.8 12.6 C2.6 12.4 3.6 12 3.8 11.2 C4 10 3.8 8.4 3.4 7.1 Z' },
      { type: 'path', d: 'M0.4 6.5 Q5 7.2 9.6 6.5', fill: 'none', stroke: '#e8d9ad', strokeWidth: 0.12 },
      { type: 'path', d: 'M1.6 4.6 C1.8 2.9 2.8 1.5 4.0 1.0', fill: 'none', stroke: '#ffffff', strokeWidth: 0.3, opacity: 0.9 },
      { type: 'ellipse', cx: 5, cy: 7.15, rx: 1.8, ry: 0.18, fill: '#fde9a6' },
      { type: 'path', d: 'M4.3 8.4 C4.4 9.5 4.4 10.4 4.3 11.2', fill: 'none', stroke: '#ffffff', strokeWidth: 0.18, opacity: 0.8 },
      { type: 'line', x1: 1.8, y1: 12.7, x2: 8.2, y2: 12.7, stroke: '#d8d5cc', strokeWidth: 0.08 },
    ],
  },

  // Chinese red lacquer box with a black-edged lift-off lid and a small gold medallion on the front.
  'surface-lacquer-box-6x3': {
    w: 6,
    h: 3,
    parts: [
      { type: 'rect', x: 0.15, y: 0.9, w: 5.7, h: 2.1, rx: 0.08 },
      { type: 'rect', x: 0, y: 0, w: 6, h: 1.0, rx: 0.12 },
      { type: 'rect', x: 0, y: 0.78, w: 6, h: 0.22, fill: '#1f1f1f' },
      { type: 'rect', x: 0.15, y: 2.78, w: 5.7, h: 0.22, fill: '#1f1f1f' },
      { type: 'line', x1: 0.3, y1: 0.18, x2: 5.7, y2: 0.18, stroke: '#1f1f1f', strokeWidth: 0.08 },
      { type: 'circle', cx: 3, cy: 1.85, r: 0.38, fill: '#c9a03a' },
      { type: 'circle', cx: 3, cy: 1.85, r: 0.2, fill: 'body' },
      { type: 'path', d: 'M0.6 1.4 L1.6 1.4 M4.4 1.4 L5.4 1.4 M0.6 2.35 L1.6 2.35 M4.4 2.35 L5.4 2.35', fill: 'none', stroke: '#c9a03a', strokeWidth: 0.06, opacity: 0.8 },
      { type: 'line', x1: 0.5, y1: 0.45, x2: 2.2, y2: 0.45, stroke: '#ffffff', strokeWidth: 0.08, opacity: 0.35 },
    ],
  },
};
