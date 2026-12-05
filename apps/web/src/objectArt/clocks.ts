import type { ArtPart, ObjectArtSet } from './types';

/** Maps (u, v) in a clock's hand frame to "x y": v runs out from the centre (cx, cy) along `deg` (0 = 12 o'clock, clockwise), u across it. */
function frame(cx: number, cy: number, deg: number) {
  const a = (deg * Math.PI) / 180;
  const s = Math.sin(a);
  const c = Math.cos(a);
  return (u: number, v: number) => `${(cx + v * s + u * c).toFixed(3)} ${(cy - v * c + u * s).toFixed(3)}`;
}

/** A tapered spoke from radius r0 (width w0) to radius r1 (width w1) with a round outer tip. */
function spoke(cx: number, cy: number, deg: number, r0: number, r1: number, w0: number, w1: number): string {
  const f = frame(cx, cy, deg);
  const t = w1 / 2;
  return `M${f(-w0 / 2, r0)} L${f(-t, r1)} A${t} ${t} 0 0 1 ${f(t, r1)} L${f(w0 / 2, r0)} Z`;
}

/** A clock hand as a filled path: a list of (u, v) points in the hand's frame. */
function hand(cx: number, cy: number, deg: number, pts: readonly (readonly [number, number])[], fill: ArtPart['fill']): ArtPart {
  const f = frame(cx, cy, deg);
  return { type: 'path', d: `M${pts.map(([u, v]) => f(u, v)).join(' L')} Z`, fill };
}

/** Tick marks around a dial: n marks from radius r0 to r1. */
function ticks(cx: number, cy: number, n: number, r0: number, r1: number, stroke: ArtPart['stroke'], strokeWidth: number, skip = 0): ArtPart[] {
  return Array.from({ length: n }, (_, k): ArtPart | null => {
    if (skip && k % skip === 0) return null;
    const a = (k * 2 * Math.PI) / n;
    return { type: 'line', x1: cx + r0 * Math.sin(a), y1: cy - r0 * Math.cos(a), x2: cx + r1 * Math.sin(a), y2: cy - r1 * Math.cos(a), stroke, strokeWidth };
  }).filter((p): p is ArtPart => p !== null);
}

/** Upright Roman numeral at (x, y) drawn as strokes, glyph height h. */
function roman(x: number, y: number, text: string, h: number, stroke: ArtPart['stroke'], strokeWidth: number): ArtPart[] {
  const gw = h * 0.46;
  const gap = h * 0.16;
  const widths = [...text].map((ch) => (ch === 'I' ? 0 : gw));
  const total = widths.reduce((a, b) => a + b, 0) + gap * (text.length - 1);
  let at = x - total / 2;
  const top = y - h / 2;
  const bot = y + h / 2;
  const out: ArtPart[] = [];
  [...text].forEach((ch, i) => {
    const w = widths[i]!;
    if (ch === 'I') out.push({ type: 'line', x1: at, y1: top, x2: at, y2: bot, stroke, strokeWidth });
    else if (ch === 'V') out.push({ type: 'path', d: `M${at} ${top} L${at + w / 2} ${bot} L${at + w} ${top}`, fill: 'none', stroke, strokeWidth });
    else {
      out.push({ type: 'line', x1: at, y1: top, x2: at + w, y2: bot, stroke, strokeWidth });
      out.push({ type: 'line', x1: at + w, y1: top, x2: at, y2: bot, stroke, strokeWidth });
    }
    at += w + gap;
  });
  return out;
}

const NUMERALS = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'] as const;

export const ART: ObjectArtSet = {
  // George Nelson Ball Clock: a small brass hub, twelve thin rods, a coloured wooden ball on each.
  'clock-nelson-ball': {
    w: 13.25,
    h: 13.25,
    parts: [
      ...Array.from({ length: 12 }, (_, k) => {
        const a = (k * Math.PI) / 6;
        return { type: 'line', x1: 6.625, y1: 6.625, x2: 6.625 + 5.705 * Math.sin(a), y2: 6.625 - 5.705 * Math.cos(a), stroke: '#b08d3c', strokeWidth: 0.14 } as const;
      }),
      ...Array.from({ length: 12 }, (_, k) => {
        const a = (k * Math.PI) / 6;
        const fills = ['#c8553d', '#e0a83a', '#3f6ea8', '#5a8f5a', '#d9773a', '#2f2f2f'] as const;
        return { type: 'circle', cx: 6.625 + 5.705 * Math.sin(a), cy: 6.625 - 5.705 * Math.cos(a), r: 0.92, fill: fills[k % 6]! } as const;
      }),
      { type: 'circle', cx: 6.625, cy: 6.625, r: 1.7, fill: '#c9a03a' },
      { type: 'circle', cx: 6.625, cy: 6.625, r: 1.25, fill: '#f6f5f1' },
      { type: 'line', x1: 6.625, y1: 6.625, x2: 6.625, y2: 2.6, stroke: '#1f1f1f', strokeWidth: 0.28 },
      { type: 'line', x1: 6.625, y1: 6.625, x2: 9.3, y2: 7.9, stroke: '#1f1f1f', strokeWidth: 0.34 },
      { type: 'circle', cx: 6.625, cy: 6.625, r: 0.3, fill: '#1f1f1f' },
    ],
  },
  // George Nelson Sunburst Clock: twelve walnut spokes, longer at the quarters, each swelling toward its tip, round a small brass centre with black hands.
  'clock-nelson-sunburst': {
    w: 18.5,
    h: 18.5,
    parts: [
      ...Array.from({ length: 12 }, (_, k): ArtPart => ({ type: 'path', d: spoke(9.25, 9.25, k * 30, 1.5, k % 3 ? 7.4 : 8.75, 0.3, k % 3 ? 0.8 : 1.0), fill: 'body' })),
      ...Array.from({ length: 12 }, (_, k): ArtPart => ({ type: 'path', d: spoke(9.25, 9.25, k * 30, 3.2, k % 3 ? 7 : 8.3, 0.08, k % 3 ? 0.22 : 0.28), fill: '#c08a52', opacity: 0.8 })),
      { type: 'circle', cx: 9.25, cy: 9.25, r: 2.5, fill: '#c9a03a' },
      { type: 'circle', cx: 9.25, cy: 9.25, r: 1.9, fill: '#dcb85a' },
      hand(9.25, 9.25, 305, [[-0.2, -0.6], [-0.35, 3.4], [0, 4.4], [0.35, 3.4], [0.2, -0.6]], '#1f1f1f'),
      hand(9.25, 9.25, 60, [[-0.16, -0.8], [-0.28, 5.4], [0, 6.6], [0.28, 5.4], [0.16, -0.8]], '#1f1f1f'),
      { type: 'circle', cx: 9.25, cy: 9.25, r: 0.35, fill: '#1f1f1f' },
    ],
  },

  // Teak starburst clock: two dozen slim teak rays alternating long and short, the long ones brass-tipped, round a teak dial with brass batons and hands.
  'clock-starburst-teak-24': {
    w: 24,
    h: 24,
    parts: [
      ...Array.from({ length: 24 }, (_, k): ArtPart => ({ type: 'path', d: spoke(12, 12, k * 15, 4, k % 2 ? 9.6 : 11.3, 0.7, 0.3), fill: 'body' })),
      ...Array.from({ length: 12 }, (_, k): ArtPart => {
        const a = (k * Math.PI) / 6;
        return { type: 'circle', cx: 12 + 11.6 * Math.sin(a), cy: 12 - 11.6 * Math.cos(a), r: 0.4, fill: '#c9a03a' };
      }),
      { type: 'circle', cx: 12, cy: 12, r: 5.2, fill: '#7a5232' },
      { type: 'circle', cx: 12, cy: 12, r: 4.6, fill: '#b98550' },
      ...ticks(12, 12, 12, 3.4, 4.2, '#c9a03a', 0.3),
      hand(12, 12, 305, [[-0.15, -0.5], [-0.15, 2.4], [0, 2.9], [0.15, 2.4], [0.15, -0.5]], '#c9a03a'),
      hand(12, 12, 60, [[-0.12, -0.6], [-0.12, 3.5], [0, 4], [0.12, 3.5], [0.12, -0.6]], '#c9a03a'),
      { type: 'circle', cx: 12, cy: 12, r: 0.35, fill: '#8c6a24' },
    ],
  },

  // Minimal wall clock: plain white face in a thin black rim, slim baton ticks, two thin black hands.
  'clock-minimal-12': {
    w: 12,
    h: 12,
    parts: [
      { type: 'circle', cx: 6, cy: 6, r: 6, fill: 'body' },
      { type: 'circle', cx: 6, cy: 6, r: 5.82, fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.36 },
      ...ticks(6, 6, 12, 4.7, 5.3, '#1f1f1f', 0.12, 3),
      ...ticks(6, 6, 4, 4.4, 5.3, '#1f1f1f', 0.2),
      hand(6, 6, 305, [[-0.1, -0.5], [-0.1, 3], [0.1, 3], [0.1, -0.5]], '#1f1f1f'),
      hand(6, 6, 60, [[-0.07, -0.6], [-0.07, 4.5], [0.07, 4.5], [0.07, -0.6]], '#1f1f1f'),
      { type: 'line', x1: 6, y1: 6, x2: 6 + 4.6 * Math.sin(3.6), y2: 6 - 4.6 * Math.cos(3.6), stroke: '#b8423a', strokeWidth: 0.05 },
      { type: 'circle', cx: 6, cy: 6, r: 0.2, fill: '#1f1f1f' },
    ],
  },

  // Station / factory clock: thick black metal case, white dial with a full minute track and bold hour bars, broad black hands, red seconds hand.
  'clock-station-18': {
    w: 18,
    h: 18,
    parts: [
      { type: 'circle', cx: 9, cy: 9, r: 9, fill: 'body' },
      { type: 'circle', cx: 9, cy: 9, r: 8.4, fill: '#3a3a3a' },
      { type: 'circle', cx: 9, cy: 9, r: 7.9, fill: '#f6f5f1' },
      ...ticks(9, 9, 60, 6.9, 7.4, '#1f1f1f', 0.1, 5),
      ...ticks(9, 9, 12, 5.7, 7.4, '#1f1f1f', 0.42),
      hand(9, 9, 305, [[-0.32, -1.2], [-0.32, 4.4], [0, 4.8], [0.32, 4.4], [0.32, -1.2]], '#1f1f1f'),
      hand(9, 9, 60, [[-0.24, -1.4], [-0.24, 6.6], [0, 7], [0.24, 6.6], [0.24, -1.4]], '#1f1f1f'),
      { type: 'line', x1: 9 - 1.8 * Math.sin(3.6), y1: 9 + 1.8 * Math.cos(3.6), x2: 9 + 6.4 * Math.sin(3.6), y2: 9 - 6.4 * Math.cos(3.6), stroke: '#b8423a', strokeWidth: 0.1 },
      { type: 'circle', cx: 9 + 4.9 * Math.sin(3.6), cy: 9 - 4.9 * Math.cos(3.6), r: 0.4, fill: '#b8423a' },
      { type: 'circle', cx: 9, cy: 9, r: 0.4, fill: '#b8423a' },
      { type: 'path', d: 'M4.2 4.2 A6.8 6.8 0 0 1 8 2.2', fill: 'none', stroke: '#ffffff', strokeWidth: 0.25, opacity: 0.7 },
    ],
  },

  // Oversized farmhouse clock: wide black metal rim round an off-white face, big black Roman numerals and ornate black spade hands.
  'clock-farmhouse-30': {
    w: 30,
    h: 30,
    parts: [
      { type: 'circle', cx: 15, cy: 15, r: 15, fill: 'body' },
      { type: 'circle', cx: 15, cy: 15, r: 13.7, fill: '#efe9dc' },
      { type: 'circle', cx: 15, cy: 15, r: 13, fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.12 },
      { type: 'circle', cx: 15, cy: 15, r: 8.3, fill: 'none', stroke: '#1f1f1f', strokeWidth: 0.08, opacity: 0.6 },
      ...NUMERALS.flatMap((n, k) => {
        const a = (k * Math.PI) / 6;
        return roman(15 + 10.6 * Math.sin(a), 15 - 10.6 * Math.cos(a), n, 2.5, '#1f1f1f', 0.34);
      }),
      ...ticks(15, 15, 60, 12.5, 13, '#1f1f1f', 0.1, 5),
      hand(15, 15, 305, [[-0.22, -1.5], [-0.22, 4.6], [-0.9, 5.2], [-0.5, 6.1], [0, 7], [0.5, 6.1], [0.9, 5.2], [0.22, 4.6], [0.22, -1.5]], '#1f1f1f'),
      hand(15, 15, 60, [[-0.16, -2], [-0.16, 6.8], [-0.7, 7.3], [-0.35, 8.1], [0, 9], [0.35, 8.1], [0.7, 7.3], [0.16, 6.8], [0.16, -2]], '#1f1f1f'),
      { type: 'circle', cx: 15, cy: 15, r: 0.7, fill: '#1f1f1f' },
    ],
  },
};
