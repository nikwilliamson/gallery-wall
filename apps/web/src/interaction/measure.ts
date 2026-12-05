/**
 * Hover-to-measure: the distance between what is selected and the object under the pointer.
 * Pure geometry in wall units (+y up), and the choice of what is measured from and to.
 *
 * Two boxes relate in one of four ways:
 * - side by side (their vertical extents overlap): one horizontal line between the facing edges;
 * - one above the other (their horizontal extents overlap): one vertical line;
 * - diagonal (neither overlaps): the horizontal gap and the vertical gap, both drawn from the
 *   selected box's corner nearest the hovered one, out to the lines of the hovered box's
 *   facing edges, each with a thin extension back to the hovered box's nearest corner. The
 *   four together outline the empty rectangle between the two corners, so it is clear
 *   which edges are measured and the lines stay out of the two boxes;
 * - overlapping: no line, and the caller says so in words.
 * Extents that only touch (share an edge line) do not count as overlapping: two boxes
 * meeting corner to corner are diagonal with both gaps 0, and two that share an edge are
 * side by side (or stacked) at 0.
 */
import { boundsOf } from './move';
import { fixtureBody } from '../doc/fixtures';
import { selectionLeaves } from '../doc/groups';
import type { Fixture, FixtureId, ItemId, WallDoc } from '../doc/types';
import { readoutMark, type ReadoutMark, type ReadoutRules, type Subject, type Target } from './snap';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
interface Point {
  readonly x: number;
  readonly y: number;
}

export interface MeasureLine {
  /** `'x'`: a horizontal line, measuring across the wall. `'y'`: a vertical one. */
  readonly axis: 'x' | 'y';
  /** On the selected box's facing edge. */
  readonly from: Point;
  /** On the line of the hovered box's facing edge. */
  readonly to: Point;
  /** Edge to edge, in wall units. Never negative. */
  readonly distance: number;
  /**
   * Diagonal only: from the hovered box's nearest corner to `to`, which lies on the line of
   * that box's facing edge but beyond the box. Null when `to` is on the hovered box itself.
   */
  readonly extension: { readonly from: Point; readonly to: Point } | null;
}

export type Measurement = { readonly kind: 'overlapping' } | { readonly kind: 'lines'; readonly lines: readonly MeasureLine[] };

const OVERLAPPING: Measurement = { kind: 'overlapping' };

/** The middle of the stretch two extents share, on a whole unit. */
const sharedMiddle = (a0: number, a1: number, b0: number, b1: number): number => Math.floor((Math.max(a0, b0) + Math.min(a1, b1)) / 2);

/** The measurement from the box `a` (what is selected) to the box `b` (what is hovered). */
export function measureBetween(a: Box, b: Box): Measurement {
  const aRight = a.x + a.w;
  const aTop = a.y + a.h;
  const bRight = b.x + b.w;
  const bTop = b.y + b.h;
  // The gap on each axis: negative when the extents overlap.
  const bIsRight = b.x >= aRight;
  const bIsAbove = b.y >= aTop;
  const gapX = bIsRight ? b.x - aRight : a.x - bRight;
  const gapY = bIsAbove ? b.y - aTop : a.y - bTop;
  if (gapX < 0 && gapY < 0) return OVERLAPPING;

  // The facing edges.
  const fromX = bIsRight ? aRight : a.x;
  const toX = bIsRight ? b.x : bRight;
  const fromY = bIsAbove ? aTop : a.y;
  const toY = bIsAbove ? b.y : bTop;

  if (gapY < 0) {
    const y = sharedMiddle(a.y, aTop, b.y, bTop);
    return { kind: 'lines', lines: [{ axis: 'x', from: { x: fromX, y }, to: { x: toX, y }, distance: gapX, extension: null }] };
  }
  if (gapX < 0) {
    const x = sharedMiddle(a.x, aRight, b.x, bRight);
    return { kind: 'lines', lines: [{ axis: 'y', from: { x, y: fromY }, to: { x, y: toY }, distance: gapY, extension: null }] };
  }
  // Diagonal: both lines leave the selected box's nearest corner, (fromX, fromY), and the
  // extensions come back from the hovered box's nearest corner, (toX, toY).
  return {
    kind: 'lines',
    lines: [
      { axis: 'x', from: { x: fromX, y: fromY }, to: { x: toX, y: fromY }, distance: gapX, extension: { from: { x: toX, y: toY }, to: { x: toX, y: fromY } } },
      { axis: 'y', from: { x: fromX, y: fromY }, to: { x: fromX, y: toY }, distance: gapY, extension: { from: { x: toX, y: toY }, to: { x: fromX, y: toY } } },
    ],
  };
}

export interface MarkedMeasureLine extends MeasureLine {
  readonly mark: ReadoutMark;
}

/** What hovering `hoveredId` shows while `selection` is selected. */
export interface HoverMeasure {
  readonly hoveredId: string;
  readonly hoveredKind: Target['kind'];
  /** The box measured from: the one selected object, or the bounding box of several. */
  readonly from: Box;
  /** The box measured to: a gallery piece's rect, a wall feature's body (a door's or window's opening). */
  readonly to: Box;
  /** The lines to draw, or null when the two overlap. */
  readonly lines: readonly MarkedMeasureLine[] | null;
}

const casingOf = (f: Fixture): number => (f.type === 'door' || f.type === 'window' ? f.casingWidth : 0);

/**
 * How the measurement's lines are marked, by the rule between the two things
 * (`readoutMark`). Two boxes are as far apart as the LARGER of their two axis gaps (the
 * planner's one definition of distance, which the collision warnings use), so a diagonal
 * pair is judged on that: both lines amber when it is under the rule, and the line that
 * equals the rule in the accent colour when it is exactly on it.
 */
export function markLines(lines: readonly MeasureLine[], subject: Subject, target: Pick<Target, 'kind' | 'casing'>, rules: ReadoutRules): MarkedMeasureLine[] {
  const separation = Math.max(...lines.map((line) => line.distance));
  const mark = readoutMark(separation, subject, target, rules);
  return lines.map((line) => ({ ...line, mark: mark === 'exact' && line.distance !== separation ? 'plain' : mark }));
}

/**
 * The measurement hovering shows, or null when there is none: nothing is selected, the doc
 * has no such object, or the hovered object is selected itself (or is a piece of a selected
 * group). Measured from the selected object (several: their bounding box) to the hovered
 * one alone, even when that is a piece of a group or sits on a shelf.
 */
export function hoverMeasure(doc: WallDoc, selection: readonly string[], hoveredId: string | null): HoverMeasure | null {
  if (hoveredId === null || selection.length === 0) return null;
  const hoveredItem = Object.hasOwn(doc.items, hoveredId) ? doc.items[hoveredId as ItemId] : undefined;
  const hoveredFixture = Object.hasOwn(doc.fixtures, hoveredId) ? doc.fixtures[hoveredId as FixtureId] : undefined;
  if (hoveredItem === undefined && hoveredFixture === undefined) return null;

  const leaves = selectionLeaves(doc, selection);
  const fixtures = selection.flatMap((id) => (Object.hasOwn(doc.fixtures, id) ? [doc.fixtures[id as FixtureId]] : [])).filter((f): f is Fixture => f !== undefined);
  if (leaves.some((leaf) => leaf.id === hoveredId) || fixtures.some((f) => f.id === hoveredId)) return null;
  const from = boundsOf([...leaves.map((leaf) => leaf.rect), ...fixtures.map(fixtureBody)]);
  if (from === null) return null;

  const to = hoveredItem !== undefined ? hoveredItem.rect : hoveredFixture !== undefined ? fixtureBody(hoveredFixture) : null;
  if (to === null) return null;
  const hoveredKind = hoveredItem !== undefined ? 'piece' : 'feature';
  const measured = measureBetween(from, to);
  if (measured.kind === 'overlapping') return { hoveredId, hoveredKind, from, to, lines: null };

  // Wall features alone are a feature (one: with its casing); anything with a gallery piece in it is a piece.
  const only = fixtures.length === 1 ? fixtures[0] : undefined;
  const subject: Subject = leaves.length > 0 ? { kind: 'piece', casing: 0 } : { kind: 'feature', casing: only === undefined ? 0 : casingOf(only) };
  const target = { kind: hoveredKind, casing: hoveredFixture === undefined ? 0 : casingOf(hoveredFixture) } as const;
  return { hoveredId, hoveredKind, from, to, lines: markLines(measured.lines, subject, target, doc.constraints) };
}
