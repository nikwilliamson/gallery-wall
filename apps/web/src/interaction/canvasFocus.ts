/**
 * Keyboard selection on the canvas: which piece Tab and Shift+Tab land on next, what it is
 * called, and what is said when it is selected. Pure functions over the doc, so the Canvas
 * only wires keys to them.
 */
import { fixtureRect } from '@salon/geometry';
import { areaList, overlappingAreas } from '../doc/areas';
import { selectCollisions, severityByItem, type Severity } from '../doc/collisions';
import { fixtureList } from '../doc/fixtures';
import { groupOf, isEffectivelyLocked, isGroupLocked, leafItemIds, memberUnits, parentGroupId, wallUnits } from '../doc/groups';
import { itemName, ITEM_TYPE_NAMES } from '../doc/items';
import type { WallDoc } from '../doc/types';
import { canEditFixtures, liveEnteredGroup, type WallEditAccess } from './selection';

/** The id of the canvas's focusable surface: where focus goes when a panel closes and the control that opened it is gone. */
export const CANVAS_SURFACE_ID = 'wall-canvas';

/** The end of a piece's accessible name when it collides: "Frame 3 overlaps something". Told apart by words as well as colour. */
export const DOT_SPOKEN = { red: 'overlaps something', amber: 'too close to something' } as const;

interface Placed {
  readonly id: string;
  /** Bounding-box centre; y points up, as on the wall. */
  readonly cx: number;
  readonly cy: number;
}

/** Top row first, then left to right, by bounding-box centre. */
function readingOrder(placed: readonly Placed[]): string[] {
  return [...placed].sort((a, b) => b.cy - a.cy || a.cx - b.cx).map((p) => p.id);
}

const centreOf = (id: string, r: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }): Placed => ({
  id,
  cx: r.x + r.w / 2,
  cy: r.y + r.h / 2,
});

/**
 * The ids Tab walks through, in order. With a group entered, its members alone, in reading
 * order: past either end Tab leaves the group (`leaveGroupStep`). Otherwise the wall's pieces
 * and groups, then the areas, in reading order; then the wall features, only while they can
 * be edited (outside the wall-features step they are part of the wall, not something to pick).
 */
export function canvasTabOrder(doc: WallDoc, access: WallEditAccess, enteredGroupId: string | null): string[] {
  const entered = liveEnteredGroup(doc, enteredGroupId);
  if (entered !== null) return readingOrder(memberUnits(doc, entered).map((u) => centreOf(u.id, u.rect)));
  const order = [
    ...readingOrder(wallUnits(doc).map((u) => centreOf(u.id, u.rect))),
    ...readingOrder(areaList(doc).map((a) => centreOf(a.id, a.rect))),
  ];
  if (canEditFixtures(access)) order.push(...readingOrder(fixtureList(doc).map((f) => centreOf(f.id, fixtureRect(f)))));
  return order;
}

/**
 * The id Tab (or, with `backwards`, Shift+Tab) selects from the current selection. From nothing
 * selected Tab takes the first and Shift+Tab takes nothing. Null past either end: the caller
 * then leaves the group, or focus leaves the canvas.
 */
export function nextInTabOrder(order: readonly string[], selection: readonly string[], backwards: boolean): string | null {
  const current = selection.length === 0 ? -1 : order.lastIndexOf(selection[selection.length - 1] as string);
  if (current === -1) return backwards ? null : (order[0] ?? null);
  return order[current + (backwards ? -1 : 1)] ?? null;
}

/** The worst collision among a group's pieces. */
function worstOf(doc: WallDoc, groupId: string, severity: ReadonlyMap<string, Severity>): Severity | undefined {
  let worst: Severity | undefined;
  for (const id of leafItemIds(doc, groupId)) {
    const mark = severity.get(id);
    if (mark === 'red') return 'red';
    if (mark !== undefined) worst = mark;
  }
  return worst;
}

/** The name a thing goes by: the piece's name, with its type when the name does not say so; a group's name; an area's name and kind; a wall feature's label. */
export function accessibleName(doc: WallDoc, id: string): string {
  const item = doc.items[id as keyof typeof doc.items];
  if (item !== undefined) {
    const name = itemName(item);
    return item.label !== '' && !item.label.startsWith(ITEM_TYPE_NAMES[item.type]) ? `${name}, ${ITEM_TYPE_NAMES[item.type]}` : name;
  }
  const group = groupOf(doc, id);
  if (group !== undefined) return group.name;
  const area = doc.areas[id as keyof typeof doc.areas];
  if (area !== undefined) return `${area.name}, ${area.kind === 'clear' ? 'keep-clear area' : 'layout area'}`;
  return doc.fixtures[id as keyof typeof doc.fixtures]?.label ?? '';
}

/** What is said when the selection changes: the name, then "locked" and any collision words. "3 selected" for several. */
export function selectionAnnouncement(doc: WallDoc, selection: readonly string[], access: WallEditAccess): string {
  if (selection.length === 0) return '';
  if (selection.length > 1) return `${selection.length} selected`;
  const id = selection[0] as string;
  const words = [accessibleName(doc, id)];
  const severity = severityByItem(selectCollisions(doc));
  if (doc.items[id as keyof typeof doc.items] !== undefined) {
    if (isEffectivelyLocked(doc, id)) words.push('locked');
    const mark = severity.get(id);
    if (mark !== undefined) words.push(DOT_SPOKEN[mark]);
  } else if (groupOf(doc, id) !== undefined) {
    if (isGroupLocked(doc, id)) words.push('locked');
    const mark = worstOf(doc, id, severity);
    if (mark !== undefined) words.push(DOT_SPOKEN[mark]);
  } else if (doc.areas[id as keyof typeof doc.areas] !== undefined) {
    if (overlappingAreas(doc).includes(id as never)) words.push('overlaps another layout area');
  } else if (!canEditFixtures(access)) {
    words.push('locked');
  }
  return words.join(', ');
}

/**
 * Where Tab goes from the last member of the entered group: out of the group, to the thing
 * after it at the level around it; Shift+Tab from the first member goes to the thing before
 * the group. From the end of a group inside another, it goes on out a level at a time. Null
 * when there is nothing beyond, so focus leaves the canvas.
 */
export function leaveGroupStep(doc: WallDoc, access: WallEditAccess, entered: string, backwards: boolean): { id: string; enteredGroupId: string | null } | null {
  const parent = parentGroupId(doc, entered);
  const order = canvasTabOrder(doc, access, parent);
  const id = nextInTabOrder(order, [entered], backwards);
  if (id === null) return parent === null ? null : leaveGroupStep(doc, access, parent, backwards);
  return { id, enteredGroupId: parent };
}

/** The first member of a group in reading order: where Enter on a selected group lands. Null for a group with nothing in it. */
export function firstMember(doc: WallDoc, access: WallEditAccess, groupId: string): string | null {
  return memberUnits(doc, groupId).length === 0 ? null : (canvasTabOrder(doc, access, groupId)[0] ?? null);
}
