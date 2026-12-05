/**
 * One small line drawing per wall feature, in the ObjectArt part format the catalogue's objects use
 * (`objectArt/types.ts`), so the same renderer draws them. Every drawing is a front elevation in a
 * 24 by 24 box with the feature centred and its proportions kept, all in one hairline weight
 * (`LINE`) and one level of detail, so the set reads as a family at 20px. Outlines are unfilled
 * `body` strokes; only small solid details (handles, toggles) are filled.
 *
 * The drawings are deliberately inset in the box. This departs from the catalogue art's rule that a
 * drawing touches all four sides: these are icons, not pieces that collide, so the box is only the
 * frame, and an inset keeps the 1.4-wide outer strokes from being clipped at the edge.
 * Strokes are kept at least 3 units apart (centre to centre): closer than about 2 and they fuse
 * at 20px, where one unit is about 0.83px.
 */
import { doorStyle } from '@salon/geometry';
import { isFixturePresetId, type FixturePresetId, type WallFeatureId } from '../doc/presets';
import type { Fixture } from '../doc/types';
import type { ArtPart, ObjectArt } from '../objectArt/types';

/** The weight of every line, in the 24-unit box: a little over a pixel at 20px. */
const LINE = 1.4;

const outline = { fill: 'none', stroke: 'body', strokeWidth: LINE } as const;

const rect = (x: number, y: number, w: number, h: number, rx?: number): ArtPart => ({ type: 'rect', x, y, w, h, ...(rx === undefined ? {} : { rx }), ...outline });
const solidRect = (x: number, y: number, w: number, h: number, rx?: number): ArtPart => ({ type: 'rect', x, y, w, h, ...(rx === undefined ? {} : { rx }), fill: 'body' });
const circle = (cx: number, cy: number, r: number): ArtPart => ({ type: 'circle', cx, cy, r, ...outline });
const dot = (cx: number, cy: number, r = 0.9): ArtPart => ({ type: 'circle', cx, cy, r, fill: 'body' });
const line = (x1: number, y1: number, x2: number, y2: number): ArtPart => ({ type: 'line', x1, y1, x2, y2, stroke: 'body', strokeWidth: LINE });
const path = (d: string): ArtPart => ({ type: 'path', d, ...outline });

const art = (...parts: ArtPart[]): ObjectArt => ({ w: 24, h: 24, parts });

/** A one-gang plate with a slot and a rocker toggle at x, the lower half of the slot filled. */
const toggle = (x: number): ArtPart[] => [rect(x, 7.5, 3, 9, 1), solidRect(x, 12, 3, 4.5, 1)];

/** Horizontal louvres from x1 to x2 at each y. */
const louvres = (x1: number, x2: number, ys: readonly number[]): ArtPart[] => ys.map((y) => line(x1, y, x2, y));

export const FEATURE_ART = {
  door: art(rect(6, 2, 12, 20), dot(14.5, 12, 1)),
  'folding-door': art(rect(6, 2, 12, 20), line(12, 2, 12, 22), dot(9, 12), dot(15, 12)),
  'double-folding-door': art(rect(2.5, 2, 19, 20), line(7.25, 2, 7.25, 22), line(12, 2, 12, 22), line(16.75, 2, 16.75, 22)),
  window: art(rect(4, 2, 16, 16), line(12, 2, 12, 18), line(4, 10, 20, 10), line(2, 21.5, 22, 21.5)),
  stairs: art(path('M2 22 V18 H7 V14 H12 V10 H17 V6 H22 V22 Z'), line(7, 18, 7, 22), line(12, 14, 12, 22), line(17, 10, 17, 22)),
  'switch-single': art(rect(7, 3, 10, 18, 1.5), ...toggle(10.5)),
  'switch-double': art(rect(3, 3, 18, 18, 1.5), ...toggle(6), ...toggle(15)),
  outlet: art(rect(6, 2, 12, 20, 1.5), circle(12, 8, 2.4), circle(12, 16, 2.4)),
  thermostat: art(rect(4, 4, 16, 16, 2), circle(12, 12, 5), dot(12, 12, 1.5)),
  'vent-supply': art(rect(2, 6, 20, 12, 1), ...louvres(5, 19, [10, 14])),
  'vent-return': art(rect(3, 3, 18, 18, 1), ...louvres(6, 18, [7.5, 12, 16.5])),
  sconce: art(rect(8.5, 2.5, 7, 4, 1), line(12, 6.5, 12, 10), path('M8.5 10 H15.5 L18 20.5 H6 Z')),
  'smoke-detector': art(circle(12, 12, 9), circle(12, 12, 5.5), dot(12, 12, 1.2)),
  'doorbell-chime': art(rect(2, 5, 20, 14, 2), path('M7.5 15.5 C7.5 8 16.5 8 16.5 15.5 Z')),
  'custom-rect': art(rect(5, 5, 14, 14), solidRect(3.5, 3.5, 3, 3), solidRect(17.5, 3.5, 3, 3), solidRect(3.5, 17.5, 3, 3), solidRect(17.5, 17.5, 3, 3)),
  'custom-circle': art(circle(12, 12, 7.5), dot(12, 4.5, 1.5), dot(19.5, 12, 1.5), dot(12, 19.5, 1.5), dot(4.5, 12, 1.5)),
} as const satisfies Record<WallFeatureId, ObjectArt>;

/** The library entry a fixture on the wall was added from: a door by its style, a small fixture by its preset, a custom one by its shape. */
export function featureIdOf(f: Fixture): WallFeatureId {
  switch (f.type) {
    case 'door': {
      const style = doorStyle(f);
      return style === 'hinged' ? 'door' : style === 'folding' ? 'folding-door' : 'double-folding-door';
    }
    case 'window':
      return 'window';
    case 'stairs':
      return 'stairs';
    case 'fixture':
      return isFixturePresetId(f.preset) ? (f.preset satisfies FixturePresetId) : f.shape === 'circle' ? 'custom-circle' : 'custom-rect';
  }
}
