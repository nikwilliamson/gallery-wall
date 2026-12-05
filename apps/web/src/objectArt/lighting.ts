import type { ArtPart, ObjectArtSet } from './types';

const GLOW = '#f8edd2';
const BRASS_DARK = '#a5822c';
const BRASS_LIGHT = '#e2c26a';

/** A Mouille "breast" shade: a long ellipse at (cx, cy) whose mouth faces `deg` (0 = right, y down), with the white mouth and the little nipple. */
function mouilleShade(cx: number, cy: number, deg: number): ArtPart[] {
  const a = (deg * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const rx = 3.4;
  const ry = 2.2;
  const p = (t: number) => `${(cx + t * ux).toFixed(3)} ${(cy + t * uy).toFixed(3)}`;
  return [
    { type: 'path', d: `M${p(rx)} A${rx} ${ry} ${deg} 0 0 ${p(-rx)} A${rx} ${ry} ${deg} 0 0 ${p(rx)} Z`, fill: 'body' },
    { type: 'path', d: `M${p(rx)} A0.55 1.9 ${deg} 0 0 ${p(rx - 1.1)} A0.55 1.9 ${deg} 0 0 ${p(rx)} Z`, fill: GLOW },
    { type: 'circle', cx: cx - (rx + 0.25) * ux, cy: cy - (rx + 0.25) * uy, r: 0.42, fill: 'body' },
    { type: 'path', d: `M${p(-1.6)} L${p(1.4)}`, stroke: '#4a4a4a', strokeWidth: 0.18 },
  ];
}

/** Where an arm meets the back of a Mouille shade (the nipple), as "x y". */
function mouilleBack(cx: number, cy: number, deg: number): string {
  const a = (deg * Math.PI) / 180;
  return `${(cx - 3.65 * Math.cos(a)).toFixed(3)} ${(cy - 3.65 * Math.sin(a)).toFixed(3)}`;
}

/** Horizontal half-width of an ellipse (rx, ry) centred at cy, at height y. */
const halfWidth = (rx: number, ry: number, cy: number, y: number) => rx * Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));

export const ART: ObjectArtSet = {
  // Serge Mouille 3-arm wall lamp: small black wall plate, three long curved rod arms of different reach, each ending in a black spun "breast" shade.
  'light-mouille-3arm-40x24': {
    w: 40,
    h: 24,
    parts: [
      { type: 'rect', x: 0, y: 9.4, w: 1.4, h: 5.2, rx: 0.4, fill: 'body' },
      { type: 'path', d: `M1.2 11.6 C12 11.2 26 1.6 ${mouilleBack(36.95, 3.65, 60)}`, fill: 'none', stroke: 'body', strokeWidth: 0.32 },
      { type: 'path', d: `M1.2 12.6 C8 13 14 20.6 ${mouilleBack(24.4, 21.5, 15)}`, fill: 'none', stroke: 'body', strokeWidth: 0.32 },
      { type: 'path', d: `M1.2 12.1 C4.5 11 7 4.6 ${mouilleBack(13.6, 3.0, -25)}`, fill: 'none', stroke: 'body', strokeWidth: 0.32 },
      { type: 'circle', cx: 1.5, cy: 12.1, r: 0.6, fill: 'body' },
      ...mouilleShade(36.95, 3.65, 60),
      ...mouilleShade(24.4, 21.5, 15),
      ...mouilleShade(13.6, 3.0, -25),
    ],
  },

  // Brass swing-arm wall lamp: tall slim brass backplate with a pivot knuckle, linen empire shade held out in front, cord trailing down.
  'light-swing-arm-brass': {
    w: 6,
    h: 12,
    parts: [
      { type: 'rect', x: 2.3, y: 0, w: 1.4, h: 5.4, rx: 0.5, fill: 'body' },
      { type: 'rect', x: 2.6, y: 0.4, w: 0.25, h: 4.6, rx: 0.12, fill: BRASS_LIGHT, opacity: 0.8 },
      { type: 'path', d: 'M3.4 5.3 C3.8 7.5 5.2 9.6 5.5 12', fill: 'none', stroke: '#e9e2d4', strokeWidth: 0.16 },
      { type: 'circle', cx: 3, cy: 4.4, r: 0.5, fill: BRASS_DARK },
      { type: 'line', x1: 3, y1: 4.4, x2: 3, y2: 6.2, stroke: 'body', strokeWidth: 0.3 },
      { type: 'path', d: 'M1.5 5.8 L4.5 5.8 L6 10.6 L0 10.6 Z', fill: GLOW },
      { type: 'path', d: 'M1.5 5.8 L4.5 5.8 L4.65 6.3 L1.35 6.3 Z', fill: '#e8dcbf' },
      { type: 'path', d: 'M0.15 10.1 L5.85 10.1 L6 10.6 L0 10.6 Z', fill: '#e8dcbf' },
      { type: 'rect', x: 2.45, y: 5.45, w: 1.1, h: 0.45, rx: 0.15, fill: 'body' },
      { type: 'circle', cx: 3, cy: 5.3, r: 0.28, fill: BRASS_LIGHT },
    ],
  },

  // Opal globe sconce: round brass backplate, short brass arm and fitter collar holding a milky white glass globe upright.
  'light-globe-brass-8x10': {
    w: 8,
    h: 10,
    parts: [
      { type: 'circle', cx: 4, cy: 8.3, r: 1.7, fill: 'body' },
      { type: 'circle', cx: 4, cy: 8.3, r: 1.2, fill: BRASS_DARK, opacity: 0.35 },
      { type: 'circle', cx: 4, cy: 4, r: 4, fill: '#f6f5f1' },
      { type: 'circle', cx: 4, cy: 4, r: 3.1, fill: GLOW, opacity: 0.7 },
      { type: 'path', d: 'M1.8 2.4 A2.9 2.9 0 0 1 3.4 1.2', fill: 'none', stroke: '#ffffff', strokeWidth: 0.35 },
      { type: 'path', d: 'M2.5 7.4 L5.5 7.4 L5.2 8.3 L2.8 8.3 Z', fill: 'body' },
      { type: 'rect', x: 2.4, y: 7.2, w: 3.2, h: 0.4, rx: 0.15, fill: BRASS_LIGHT },
      { type: 'circle', cx: 4, cy: 8.3, r: 0.32, fill: BRASS_DARK },
    ],
  },

  // Brass library picture light: long half-round brass hood with rolled ends, glowing underside, a curved arm down to a small frame mount.
  'light-picture-brass-14': {
    w: 14,
    h: 4,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 14, h: 2.2, rx: 0.9, fill: 'body' },
      { type: 'rect', x: 0.6, y: 1.85, w: 12.8, h: 0.45, rx: 0.2, fill: GLOW },
      { type: 'rect', x: 0.9, y: 0.35, w: 12.2, h: 0.35, rx: 0.17, fill: BRASS_LIGHT, opacity: 0.8 },
      { type: 'ellipse', cx: 0.75, cy: 1.1, rx: 0.65, ry: 1.0, fill: BRASS_DARK },
      { type: 'ellipse', cx: 13.25, cy: 1.1, rx: 0.65, ry: 1.0, fill: BRASS_DARK },
      { type: 'path', d: 'M6.6 2.2 C6.6 2.9 7.4 2.8 7.4 3.4', fill: 'none', stroke: 'body', strokeWidth: 0.35 },
      { type: 'circle', cx: 7, cy: 1.1, r: 0.45, fill: BRASS_DARK },
      { type: 'rect', x: 6.1, y: 3.2, w: 1.8, h: 0.8, rx: 0.2, fill: 'body' },
      { type: 'line', x1: 6.4, y1: 3.6, x2: 7.6, y2: 3.6, stroke: BRASS_DARK, strokeWidth: 0.12 },
    ],
  },

  // Slim black picture light: a thin matte-black tube with a warm LED strip beneath, on a short arm to a small frame clip.
  'light-picture-black-18': {
    w: 18,
    h: 3,
    parts: [
      { type: 'rect', x: 0, y: 0, w: 18, h: 1.1, rx: 0.55, fill: 'body' },
      { type: 'rect', x: 0.7, y: 0.85, w: 16.6, h: 0.3, rx: 0.15, fill: GLOW },
      { type: 'line', x1: 9, y1: 1.1, x2: 9, y2: 2.5, stroke: 'body', strokeWidth: 0.22 },
      { type: 'rect', x: 8.3, y: 2.3, w: 1.4, h: 0.7, rx: 0.15, fill: 'body' },
      { type: 'circle', cx: 9, cy: 0.5, r: 0.28, fill: '#3a3a3a' },
    ],
  },

  // Akari-style paper lantern sconce: tall oval of white washi over thin horizontal ribs, a small black cap on top and bottom.
  'light-paper-lantern-12x18': {
    w: 12,
    h: 18,
    parts: [
      { type: 'ellipse', cx: 6, cy: 9.4, rx: 6, ry: 7.8, fill: 'body' },
      { type: 'ellipse', cx: 6, cy: 9.6, rx: 4.3, ry: 6, fill: GLOW, opacity: 0.85 },
      ...Array.from({ length: 11 }, (_, k): ArtPart => {
        const y = 2.4 + k * 1.3;
        const hw = halfWidth(6, 7.8, 9.4, y) - 0.15;
        return { type: 'path', d: `M${(6 - hw).toFixed(3)} ${y.toFixed(3)} Q6 ${(y + 0.35).toFixed(3)} ${(6 + hw).toFixed(3)} ${y.toFixed(3)}`, fill: 'none', stroke: '#d9cfb8', strokeWidth: 0.08 };
      }),
      { type: 'rect', x: 4.6, y: 1.2, w: 2.8, h: 0.6, rx: 0.15, fill: '#1f1f1f' },
      { type: 'rect', x: 5.6, y: 0, w: 0.8, h: 1.3, rx: 0.15, fill: '#1f1f1f' },
      { type: 'rect', x: 4.6, y: 16.9, w: 2.8, h: 0.6, rx: 0.15, fill: '#1f1f1f' },
      { type: 'rect', x: 5.6, y: 17.4, w: 0.8, h: 0.6, rx: 0.15, fill: '#1f1f1f' },
    ],
  },

  // Rattan shade sconce: small black backplate and arm carrying a woven rattan dome, ribs radiating from the crown, glow under the rim.
  'light-rattan-shade-12x16': {
    w: 12,
    h: 16,
    parts: [
      { type: 'rect', x: 5.2, y: 0, w: 1.6, h: 3.6, rx: 0.4, fill: '#1f1f1f' },
      { type: 'ellipse', cx: 6, cy: 15.2, rx: 4.6, ry: 0.8, fill: GLOW },
      { type: 'path', d: 'M0 14.6 A6 10.6 0 0 1 12 14.6 Z', fill: 'body' },
      ...Array.from({ length: 8 }, (_, k): ArtPart => {
        const y = 5.6 + k * 1.15;
        const hw = halfWidth(6, 10.6, 14.6, y) - 0.15;
        return { type: 'line', x1: 6 - hw, y1: y, x2: 6 + hw, y2: y, stroke: '#a88f55', strokeWidth: 0.16 };
      }),
      ...Array.from({ length: 9 }, (_, k): ArtPart => {
        const x = 0.9 + k * 1.275;
        return { type: 'line', x1: 6, y1: 4.2, x2: x, y2: 14.4, stroke: '#b9a26a', strokeWidth: 0.1 };
      }),
      { type: 'rect', x: 0, y: 14.1, w: 12, h: 0.6, rx: 0.3, fill: '#b39a5f' },
      { type: 'circle', cx: 6, cy: 4.3, r: 0.55, fill: '#1f1f1f' },
    ],
  },

  // Alabaster sconce: a block of veined, softly glowing alabaster in front of a slim bronze backplate running past top and bottom.
  'light-alabaster-8x12': {
    w: 8,
    h: 12,
    parts: [
      { type: 'rect', x: 3.2, y: 0, w: 1.6, h: 12, rx: 0.4, fill: '#8a7f6c' },
      { type: 'rect', x: 0, y: 2, w: 8, h: 8, rx: 0.5, fill: 'body' },
      { type: 'rect', x: 0.7, y: 2.6, w: 6.6, h: 6.8, rx: 0.4, fill: '#efe5cf', opacity: 0.85 },
      { type: 'path', d: 'M0.4 3.8 C2 3.2 3 5 4.6 4.4 S6.8 3.4 7.6 4.2', fill: 'none', stroke: '#b8ad99', strokeWidth: 0.12 },
      { type: 'path', d: 'M0.4 6.6 C1.8 7.4 3.4 5.8 4.8 6.8 S6.8 7.6 7.6 6.9', fill: 'none', stroke: '#d6c7a6', strokeWidth: 0.1 },
      { type: 'path', d: 'M1.2 9.2 C2.6 8.4 4.4 9.4 6.8 8.6', fill: 'none', stroke: '#b8ad99', strokeWidth: 0.1 },
      { type: 'rect', x: 0, y: 1.7, w: 8, h: 0.45, rx: 0.2, fill: '#8a7f6c' },
      { type: 'rect', x: 0, y: 9.85, w: 8, h: 0.45, rx: 0.2, fill: '#8a7f6c' },
    ],
  },

  // Gooseneck barn sconce: round black backplate, a curled gooseneck arm, a wide black warehouse dish shade (white inside) facing down.
  'light-gooseneck-12x14': {
    w: 12,
    h: 14,
    parts: [
      { type: 'circle', cx: 6, cy: 3.2, r: 2.1, fill: 'body' },
      { type: 'path', d: 'M6 3.2 C6.4 -0.6 9.6 -0.6 9.7 2.6 C9.8 5 6 5.4 6 8.3', fill: 'none', stroke: 'body', strokeWidth: 0.5 },
      { type: 'path', d: 'M5.1 8 L6.9 8 L7.2 9.2 C9.5 9.8 11.6 11.6 12 13.4 L0 13.4 C0.4 11.6 2.5 9.8 4.8 9.2 Z', fill: 'body' },
      { type: 'path', d: 'M0.4 13.3 L11.6 13.3 C11.4 13.8 0.6 13.8 0.4 13.3 Z', fill: '#f6f5f1' },
      { type: 'ellipse', cx: 6, cy: 13.75, rx: 2.2, ry: 0.25, fill: GLOW },
      { type: 'path', d: 'M0 13.4 L12 13.4', stroke: 'body', strokeWidth: 0.3 },
      { type: 'circle', cx: 6, cy: 3.2, r: 0.5, fill: '#3a3a3a' },
      { type: 'path', d: 'M7.6 10.1 C9.4 10.8 10.7 11.8 11.2 12.9', fill: 'none', stroke: '#444444', strokeWidth: 0.18 },
    ],
  },

  // Caged bulb sconce: round black backplate and socket, an Edison filament bulb inside a black wire cage of curved bars.
  'light-cage-6x10': {
    w: 6,
    h: 10,
    parts: [
      { type: 'circle', cx: 3, cy: 1.8, r: 1.8, fill: 'body' },
      { type: 'rect', x: 2.2, y: 2.8, w: 1.6, h: 1.6, rx: 0.2, fill: 'body' },
      { type: 'path', d: 'M2.4 4.4 L3.6 4.4 L3.7 5.4 C5 6 5 8.9 3 8.9 C1 8.9 1 6 2.3 5.4 Z', fill: GLOW, opacity: 0.95 },
      { type: 'path', d: 'M2.6 5.6 L2.6 7 L3 6.4 L3.4 7 L3.4 5.6', fill: 'none', stroke: '#d0882e', strokeWidth: 0.08 },
      { type: 'ellipse', cx: 3, cy: 6.9, rx: 2.9, ry: 2.8, fill: 'none', stroke: 'body', strokeWidth: 0.2 },
      { type: 'ellipse', cx: 3, cy: 6.9, rx: 1.75, ry: 2.8, fill: 'none', stroke: 'body', strokeWidth: 0.14 },
      { type: 'ellipse', cx: 3, cy: 6.9, rx: 0.6, ry: 2.8, fill: 'none', stroke: 'body', strokeWidth: 0.12 },
      { type: 'line', x1: 0.15, y1: 6.9, x2: 5.85, y2: 6.9, stroke: 'body', strokeWidth: 0.14 },
      { type: 'rect', x: 1.9, y: 3.9, w: 2.2, h: 0.4, rx: 0.15, fill: 'body' },
      { type: 'circle', cx: 3, cy: 9.7, r: 0.3, fill: 'body' },
    ],
  },
};
