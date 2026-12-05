/**
 * Groups (GROUP-1..4, LOCK-2; docs/PLAN.md rows A-13..A-15). Pure functions over the doc:
 * nothing here changes the doc it is given, and every doc these return passes `parseDoc`.
 *
 * A group is two things or more. Grouping needs two, grouping every member of a group
 * again is refused, and removing a member dissolves a group left with one (`leaveGroup` in
 * `store/actions/items.ts`). The schema does not insist on it: a one-member group in an
 * imported wall loads and is left alone, and everything here works on one.
 *
 * The model (no schema change): a `Group` lists its members, which are items and, one
 * level down at most, other groups; an item names its group in `groupId` and a nested
 * group names its parent in `parentGroupId`. A group may contain groups; those may not
 * (A-13), so the deepest wall is wall → group → group → item.
 *
 * Three ideas the rest of the app builds on:
 *  - a group's LEAVES are the items in it, at any depth (`leafItems`);
 *  - a UNIT is something that is selected and moves as one: an item, or a group with all
 *    its leaves, which keep their places relative to each other (`unitOf`);
 *  - an item is EFFECTIVELY LOCKED when it is locked itself or any group around it is
 *    (`isEffectivelyLocked`). A unit is PINNED when any of its leaves is effectively
 *    locked: a group moves rigidly or not at all, so one locked member holds the rest.
 *    A shelf is held the same way by a locked piece standing on it (`lockedChild`): a
 *    shelf moves with everything on it or not at all, and a locked piece never moves.
 *
 * Z-order: a group has no z-index of its own. Its leaves are kept next to each other in
 * `itemOrder`, so the group reads as one block in the z-order and "bring to front"
 * moves it whole. `orderTree` is that reading of `itemOrder`, and the reorder functions
 * here only ever move a block among its siblings, which keeps every block together.
 */
import { union } from '@salon/geometry';
import { newGroupId, type IdGenerator } from './ids';
import { itemName } from './items';
import type { GalleryItem, Group, GroupId, ItemId, Rect, WallDoc } from './types';

/** Group, group in a group: the deepest nesting there is (A-13). */
export const MAX_GROUP_DEPTH = 2;

// ── Lookups ───────────────────────────────────────────────────────

/** The group `id` names, or undefined. Own-property, so an id such as "constructor" finds nothing. */
export function groupOf(doc: WallDoc, id: string): Group | undefined {
  return Object.hasOwn(doc.groups, id) ? doc.groups[id as GroupId] : undefined;
}

function itemOf(doc: WallDoc, id: string): GalleryItem | undefined {
  return Object.hasOwn(doc.items, id) ? doc.items[id as ItemId] : undefined;
}

export function isGroupId(doc: WallDoc, id: string): id is GroupId {
  return groupOf(doc, id) !== undefined;
}

/** The group directly around the item or group `id`, or null at wall level (and for an unknown id). */
export function parentGroupId(doc: WallDoc, id: string): GroupId | null {
  const item = itemOf(doc, id);
  if (item !== undefined) return item.groupId !== null && groupOf(doc, item.groupId) !== undefined ? item.groupId : null;
  const parent = groupOf(doc, id)?.parentGroupId ?? null;
  return parent !== null && groupOf(doc, parent) !== undefined ? parent : null;
}

/** The groups around the item or group `id`, outermost first. Empty at wall level. */
export function groupChain(doc: WallDoc, id: string): Group[] {
  const chain: Group[] = [];
  // Bounded, so a doc with a cycle in it (never valid) cannot hang this.
  for (let at = parentGroupId(doc, id), n = 0; at !== null && n <= MAX_GROUP_DEPTH; at = parentGroupId(doc, at), n++) {
    const group = groupOf(doc, at);
    if (group === undefined) break;
    chain.unshift(group);
  }
  return chain;
}

/** The outermost group the item is in, or null for an item that is in none. */
export function outermostGroup(doc: WallDoc, itemId: string): Group | null {
  return groupChain(doc, itemId)[0] ?? null;
}

/** The ids of every item in the group, at any depth, in no particular order. */
function leafIdSet(doc: WallDoc, groupId: string, into: Set<string> = new Set(), depth = 0): Set<string> {
  const group = groupOf(doc, groupId);
  if (group === undefined || depth > MAX_GROUP_DEPTH) return into;
  for (const memberId of group.memberIds) {
    if (itemOf(doc, memberId) !== undefined) into.add(memberId);
    else leafIdSet(doc, memberId, into, depth + 1);
  }
  return into;
}

/** Every item in the group, at any depth, back to front (`itemOrder`). Empty for an unknown group. */
export function leafItems(doc: WallDoc, groupId: string): GalleryItem[] {
  const ids = leafIdSet(doc, groupId);
  const out: GalleryItem[] = [];
  for (const id of doc.itemOrder) {
    const item = ids.has(id) ? itemOf(doc, id) : undefined;
    if (item !== undefined) out.push(item);
  }
  return out;
}

export function leafItemIds(doc: WallDoc, groupId: string): ItemId[] {
  return leafItems(doc, groupId).map((item) => item.id);
}

/** The smallest rect holding every leaf of the group. Null for an unknown or empty group. */
export function groupBounds(doc: WallDoc, groupId: string): Rect | null {
  return union(leafItems(doc, groupId).map((item) => item.rect));
}

/** True when the group, or the group around it, is locked. */
export function isGroupLocked(doc: WallDoc, groupId: string): boolean {
  const group = groupOf(doc, groupId);
  if (group === undefined) return false;
  return group.locked || groupChain(doc, groupId).some((g) => g.locked);
}

/** The shelf the item sits on, when that shelf is locked or a locked group holds it; else null. */
export function lockingShelf(doc: WallDoc, itemId: string): GalleryItem | null {
  const parentId = itemOf(doc, itemId)?.parentId ?? null;
  const shelf = parentId === null ? undefined : itemOf(doc, parentId);
  if (shelf === undefined || shelf.type !== 'shelf') return null;
  return shelf.locked || groupChain(doc, shelf.id).some((g) => g.locked) ? shelf : null;
}

/**
 * The first locked piece standing on the shelf `shelfId`, or null. One is enough to hold
 * the shelf where it is: the shelf carries what is on it, and a locked piece is never
 * moved, so the shelf cannot go anywhere (nor change thickness, which would lift it).
 */
export function lockedChild(doc: WallDoc, shelfId: string): GalleryItem | null {
  const shelf = itemOf(doc, shelfId);
  if (shelf === undefined || shelf.type !== 'shelf') return null;
  for (const childId of shelf.childIds) {
    const child = itemOf(doc, childId);
    if (child !== undefined && child.locked) return child;
  }
  return null;
}

/**
 * LOCK-2: an item may not move when it is locked itself, when any group around it is,
 * when it sits on a shelf that may not move (a locked shelf pins what is on it, as a
 * locked group pins its members), or when it is a shelf with a locked piece on it (the
 * piece pins the shelf, as a locked member pins its group; the other pieces on that shelf
 * are not held). Every path that moves or resizes a piece asks here. False for an unknown id.
 */
export function isEffectivelyLocked(doc: WallDoc, itemId: string): boolean {
  const item = itemOf(doc, itemId);
  if (item === undefined) return false;
  return item.locked || groupChain(doc, itemId).some((g) => g.locked) || lockingShelf(doc, itemId) !== null || lockedChild(doc, itemId) !== null;
}

/**
 * The items as code that only knows `item.locked` should see them: an item that a locked
 * group holds reads as locked. For the style edits that also resize unless the piece is
 * locked (a TV's bezel). Items that need no change are passed through as they are.
 */
export function withEffectiveLocks<T extends GalleryItem>(doc: WallDoc, items: readonly T[]): T[] {
  return items.map((item) => (!item.locked && isEffectivelyLocked(doc, item.id) ? { ...item, locked: true } : item));
}

/** The locked group nearest the item that pins it, outermost first, or null when no group does. */
export function lockingGroup(doc: WallDoc, itemId: string): Group | null {
  return groupChain(doc, itemId).find((g) => g.locked) ?? null;
}

// ── Units ─────────────────────────────────────────────────────────

interface UnitBase {
  /** The bounding box of the leaves. */
  readonly rect: Rect;
  /** Back to front. One item for an item unit. */
  readonly leaves: readonly GalleryItem[];
  /** True when a leaf is effectively locked, so the unit as a whole stays where it is. */
  readonly pinned: boolean;
  /** The unit's own lock: `item.locked`, `group.locked`. */
  readonly locked: boolean;
  readonly name: string;
}

export type Unit =
  | (UnitBase & { readonly kind: 'item'; readonly id: ItemId; readonly item: GalleryItem })
  | (UnitBase & { readonly kind: 'group'; readonly id: GroupId; readonly group: Group });

/** The item or group `id` as a unit. Null for a fixture, an unknown id, or a group with no items in it. */
export function unitOf(doc: WallDoc, id: string): Unit | null {
  const item = itemOf(doc, id);
  if (item !== undefined) {
    return { kind: 'item', id: item.id, item, rect: item.rect, leaves: [item], pinned: isEffectivelyLocked(doc, id), locked: item.locked, name: itemName(item) };
  }
  const group = groupOf(doc, id);
  if (group === undefined) return null;
  const leaves = leafItems(doc, id);
  const rect = union(leaves.map((leaf) => leaf.rect));
  if (rect === null) return null;
  return { kind: 'group', id: group.id, group, rect, leaves, pinned: leaves.some((leaf) => isEffectivelyLocked(doc, leaf.id)), locked: group.locked, name: group.name };
}

/**
 * The units a selection stands for, in selection order: each selected item and each
 * selected group. Fixtures and stale ids are skipped, and so is an item or group that
 * sits inside a group which is selected too (the outer one already carries it).
 */
export function selectionUnits(doc: WallDoc, selection: readonly string[]): Unit[] {
  const chosen = new Set(selection);
  const out: Unit[] = [];
  const seen = new Set<string>();
  for (const id of selection) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (groupChain(doc, id).some((g) => chosen.has(g.id))) continue;
    const unit = unitOf(doc, id);
    if (unit !== null) out.push(unit);
  }
  return out;
}

/** Every item the selection stands for: selected items, and the leaves of selected groups. Once each. */
export function selectionLeaves(doc: WallDoc, selection: readonly string[]): GalleryItem[] {
  return selectionUnits(doc, selection).flatMap((unit) => unit.leaves);
}

/** The direct members of a group as units, back to front. */
export function memberUnits(doc: WallDoc, groupId: string): Unit[] {
  const group = groupOf(doc, groupId);
  if (group === undefined) return [];
  return siblingsOf(orderTree(doc), groupId).flatMap((node) => {
    const unit = unitOf(doc, node.id);
    return unit === null ? [] : [unit];
  });
}

/** The units at wall level: outermost groups and the items in no group, back to front. */
export function wallUnits(doc: WallDoc): Unit[] {
  return orderTree(doc).flatMap((node) => {
    const unit = unitOf(doc, node.id);
    return unit === null ? [] : [unit];
  });
}

/**
 * What to call a set of items in an undo label: the item's name for one, the group's name
 * when they are exactly one group's leaves, `3 pieces` otherwise.
 */
export function piecesName(doc: WallDoc, itemIds: readonly string[]): string {
  const [only] = itemIds;
  if (only === undefined) return '0 pieces';
  if (itemIds.length === 1) {
    const item = itemOf(doc, only);
    return item === undefined ? '1 piece' : itemName(item);
  }
  const wanted = new Set(itemIds);
  for (const group of groupChain(doc, only)) {
    const leaves = leafIdSet(doc, group.id);
    if (leaves.size === wanted.size && [...leaves].every((id) => wanted.has(id))) return group.name;
  }
  return `${wanted.size} pieces`;
}

// ── Z-order as a tree ─────────────────────────────────────────────

export type OrderNode =
  | { readonly kind: 'item'; readonly id: ItemId }
  | { readonly kind: 'group'; readonly id: GroupId; readonly children: OrderNode[] };

/**
 * `itemOrder` read as a tree, back to front at every level. A group sits where its
 * top-most leaf is, so a doc whose group is scattered through the z-order (an import; this
 * app never makes one) still reads as one block.
 */
export function orderTree(doc: WallDoc): OrderNode[] {
  const top: OrderNode[] = [];
  const nodes = new Map<string, { kind: 'group'; id: GroupId; children: OrderNode[] }>();
  const childrenOf = (group: Group | undefined): OrderNode[] => {
    if (group === undefined) return top;
    let node = nodes.get(group.id);
    if (node === undefined) {
      node = { kind: 'group', id: group.id, children: [] };
      nodes.set(group.id, node);
      const chain = groupChain(doc, group.id);
      childrenOf(chain[chain.length - 1]).push(node);
    }
    return node.children;
  };
  // Front to back, so a group is met first at its top-most leaf; turned round at the end.
  for (let i = doc.itemOrder.length - 1; i >= 0; i--) {
    const id = doc.itemOrder[i];
    if (id === undefined || itemOf(doc, id) === undefined) continue;
    const chain = groupChain(doc, id);
    childrenOf(chain[chain.length - 1]).push({ kind: 'item', id });
  }
  const turn = (list: OrderNode[]): OrderNode[] => {
    list.reverse();
    for (const node of list) if (node.kind === 'group') turn(node.children);
    return list;
  };
  return turn(top);
}

/** The tree written back out as an `itemOrder`. */
export function flattenOrder(nodes: readonly OrderNode[]): ItemId[] {
  return nodes.flatMap((node) => (node.kind === 'item' ? [node.id] : flattenOrder(node.children)));
}

/** The nodes directly inside `parentId`, or the top level for null. Empty when the tree has no such group. */
export function siblingsOf(tree: readonly OrderNode[], parentId: string | null): readonly OrderNode[] {
  if (parentId === null) return tree;
  for (const node of tree) {
    if (node.kind !== 'group') continue;
    if (node.id === parentId) return node.children;
    const deeper = siblingsOf(node.children, parentId);
    if (deeper.length > 0) return deeper;
  }
  return [];
}

function mapSiblingLists(nodes: readonly OrderNode[], edit: (list: OrderNode[]) => OrderNode[]): OrderNode[] {
  return edit(nodes.map((node) => (node.kind === 'item' ? node : { ...node, children: mapSiblingLists(node.children, edit) })));
}

/**
 * The z-order with the units named by `ids` (items or groups) moved to the front or the
 * back of the list each one is in: the wall for a unit at wall level, its group for a
 * member. Each keeps its order among the others moved with it, and a group moves as one
 * block. An item id that names a member moves only within its group.
 */
export function reorderUnits(doc: WallDoc, ids: readonly string[], to: 'front' | 'back'): ItemId[] {
  const moving = new Set(ids);
  return flattenOrder(
    mapSiblingLists(orderTree(doc), (list) => {
      const picked = list.filter((node) => moving.has(node.id));
      if (picked.length === 0) return list;
      const rest = list.filter((node) => !moving.has(node.id));
      return to === 'front' ? [...rest, ...picked] : [...picked, ...rest];
    }),
  );
}

/**
 * The z-order with the unit `id` moved to `toRow` among its siblings, counted
 * front first, so row 0 is the front. Held inside the list. A unit never
 * leaves the group it is in this way.
 */
export function moveUnitToRow(doc: WallDoc, id: string, toRow: number): ItemId[] {
  return flattenOrder(
    mapSiblingLists(orderTree(doc), (list) => {
      const node = list.find((other) => other.id === id);
      if (node === undefined) return list;
      const rest = list.filter((other) => other !== node);
      const last = list.length - 1;
      const row = Math.max(0, Math.min(last, Math.trunc(toRow)));
      const at = last - row;
      return [...rest.slice(0, at), node, ...rest.slice(at)];
    }),
  );
}

/**
 * Why the item or group `id` cannot be brought to the front (`to` 'front') or sent to the
 * back ('back'), or null when it can. It judges by the same reorder the commands run: a
 * piece already at that end of its siblings would not change the order. A piece on a shelf
 * has no place of its own in the z-order, since its place is its position on the shelf.
 */
export function orderBlockedReason(doc: WallDoc, id: string, to: 'front' | 'back'): string | null {
  const item = itemOf(doc, id);
  if (item !== undefined && item.parentId !== null) return 'A piece on a shelf stays where the shelf puts it.';
  const next = reorderUnits(doc, [id], to);
  const same = next.length === doc.itemOrder.length && next.every((other, i) => other === doc.itemOrder[i]);
  return same ? (to === 'front' ? 'Already in front.' : 'Already at the back.') : null;
}

// ── Group and ungroup ─────────────────────────────────────────────

/** The name a new group gets: `Group 1`, with the lowest number no group is using. */
export function nextGroupName(doc: WallDoc): string {
  const used = new Set(Object.values(doc.groups).map((group) => group.name));
  let n = 1;
  while (used.has(`Group ${n}`)) n++;
  return `Group ${n}`;
}

export type GroupRefusal =
  /** Fewer than two pieces or groups to put together. */
  | 'too-few'
  /** The pieces are in different groups, or some are in a group and some are not. */
  | 'different-parents'
  /** The new group would be a third level of nesting (A-13). */
  | 'too-deep'
  /** One of the pieces sits on a shelf: it belongs to the shelf, and cannot be in a group as well (A-12). */
  | 'shelf-child'
  /** The pieces are every member of the group they are in: the new group would be that group's only member. */
  | 'whole-group';

/** Each refusal as a sentence for the user. */
export const GROUP_REFUSALS: Record<GroupRefusal, string> = {
  'too-few': 'Select two or more pieces to group them.',
  'different-parents': 'These pieces are in different groups. Ungroup them first, or select the whole groups.',
  'too-deep': 'Groups nest one level deep: a group inside a group can’t hold another group.',
  'shelf-child': 'A piece on a shelf can’t be grouped. Group the shelf and its pieces go with it, or take the piece off the shelf first.',
  'whole-group': 'These are all the pieces in this group, so they are a group already. Select some of them to group those.',
};

export type GroupResult =
  | { readonly ok: true; readonly doc: WallDoc; readonly groupId: GroupId }
  | { readonly ok: false; readonly reason: GroupRefusal; readonly message: string };

const refuse = (reason: GroupRefusal): GroupResult => ({ ok: false, reason, message: GROUP_REFUSALS[reason] });

/** True when the group has a group among its members. */
function containsGroups(doc: WallDoc, group: Group): boolean {
  return group.memberIds.some((id) => groupOf(doc, id) !== undefined);
}

/**
 * Puts the gallery items and whole groups named by `ids` into a new group (GROUP-1).
 * Fixtures and unknown ids are ignored: a wall feature is never in a group. A piece that
 * sits on a shelf is refused when it is named without its shelf: group the shelf, and what
 * is on it follows. Named together with its shelf, the piece is simply left to the shelf.
 *
 * The units must all be in the same place: at wall level, or members of one group, in
 * which case the new group is nested there. Nesting stops at two levels (A-13), so this
 * refuses when the new group would sit inside a group that is itself inside one, or
 * would hold a group while inside one, or would hold a group that already holds a group.
 *
 * The new group is named `Group N`, unlocked, with no layout mode. Its leaves are made
 * neighbours in the z-order, at the place of the top-most one, keeping their order.
 */
export function groupItems(doc: WallDoc, ids: readonly string[], idGen?: IdGenerator): GroupResult {
  const named = selectionUnits(doc, ids);
  // A piece named along with the shelf it is on (a marquee, select all) goes with the
  // shelf, as it does for duplicate, align and layout: it is not a member of its own.
  const namedLeaves = new Set<string>(named.flatMap((unit) => unit.leaves.map((leaf) => leaf.id)));
  const units = named.filter((unit) => unit.kind !== 'item' || unit.item.parentId === null || !namedLeaves.has(unit.item.parentId));
  if (units.some((unit) => unit.kind === 'item' && unit.item.parentId !== null)) return refuse('shelf-child');
  if (units.length < 2) return refuse('too-few');
  const parents = new Set(units.map((unit) => parentGroupId(doc, unit.id)));
  if (parents.size !== 1) return refuse('different-parents');
  const [parentId = null] = parents;
  const parent = parentId === null ? undefined : groupOf(doc, parentId);

  const holdsGroup = units.some((unit) => unit.kind === 'group');
  if (parent !== undefined && (parent.parentGroupId !== null || holdsGroup)) return refuse('too-deep');
  if (units.some((unit) => unit.kind === 'group' && containsGroups(doc, unit.group))) return refuse('too-deep');
  // A group is two things or more: every member of `parent` in one new group would leave `parent` holding just that group.
  if (parent !== undefined && parent.memberIds.every((memberId) => units.some((unit) => unit.id === memberId))) return refuse('whole-group');

  const id = newGroupId(idGen);
  const picked = new Set<string>(units.map((unit) => unit.id));
  // Members back to front, as the z-order has them.
  const order = siblingsOf(orderTree(doc), parentId)
    .map((node) => node.id)
    .filter((memberId) => picked.has(memberId));
  const group: Group = { id, name: nextGroupName(doc), memberIds: order, parentGroupId: parentId, locked: false, layoutMode: null, layoutSeed: 0 };

  const items = { ...doc.items };
  const groups: Record<GroupId, Group> = { ...doc.groups, [id]: group };
  for (const unit of units) {
    if (unit.kind === 'item') items[unit.id] = { ...unit.item, groupId: id };
    else groups[unit.id] = { ...unit.group, parentGroupId: id };
  }
  if (parent !== undefined) {
    // The new group takes the place of the first of its members in the parent's list.
    const first = parent.memberIds.findIndex((memberId) => picked.has(memberId));
    const rest = parent.memberIds.filter((memberId) => !picked.has(memberId));
    const at = parent.memberIds.slice(0, Math.max(0, first)).filter((memberId) => !picked.has(memberId)).length;
    groups[parent.id] = { ...parent, memberIds: [...rest.slice(0, at), id, ...rest.slice(at)] };
  }

  const leaves = new Set<string>(units.flatMap((unit) => unit.leaves.map((leaf) => leaf.id)));
  const block = doc.itemOrder.filter((itemId) => leaves.has(itemId));
  const top = block[block.length - 1];
  const itemOrder = doc.itemOrder.flatMap((itemId) => (itemId === top ? block : leaves.has(itemId) ? [] : [itemId]));

  return { ok: true, doc: { ...doc, items, groups, itemOrder }, groupId: id };
}

export interface Ungrouping {
  readonly doc: WallDoc;
  /** The former members, now one level up: what to select afterwards. */
  readonly released: Array<ItemId | GroupId>;
  /** The groups that were dissolved. */
  readonly dissolved: GroupId[];
}

/** `positionRefs` without `id`, and gone altogether once it is empty. */
export function withoutPositionRef(doc: WallDoc, id: string): WallDoc {
  if (doc.positionRefs === undefined || !Object.hasOwn(doc.positionRefs, id)) return doc;
  const rest = Object.fromEntries(Object.entries(doc.positionRefs).filter(([key]) => key !== id));
  const next: WallDoc = { ...doc, positionRefs: rest };
  if (Object.keys(rest).length === 0) delete next.positionRefs;
  return next;
}

/**
 * Dissolves the groups named by `groupIds`, one level each: a group's members go up to
 * the group it was in, or to the wall. Nothing moves, on the wall or in the z-order. A
 * nested group that was a member stays a group. Ids that are not groups are ignored.
 */
export function ungroup(doc: WallDoc, groupIds: readonly string[]): Ungrouping {
  let next = doc;
  const released: Array<ItemId | GroupId> = [];
  const dissolved: GroupId[] = [];
  for (const groupId of groupIds) {
    const group = groupOf(next, groupId);
    if (group === undefined) continue;
    const parent = group.parentGroupId === null ? undefined : groupOf(next, group.parentGroupId);
    const parentId = parent?.id ?? null;
    const items = { ...next.items };
    const groups: Record<GroupId, Group> = { ...next.groups };
    delete groups[group.id];
    for (const memberId of group.memberIds) {
      const item = itemOf(next, memberId);
      const member = groupOf(next, memberId);
      if (item !== undefined) items[item.id] = { ...item, groupId: parentId };
      else if (member !== undefined) groups[member.id] = { ...member, parentGroupId: parentId };
      else continue;
      released.push(memberId);
    }
    if (parent !== undefined) {
      groups[parent.id] = { ...parent, memberIds: parent.memberIds.flatMap((memberId) => (memberId === group.id ? group.memberIds : [memberId])) };
    }
    next = withoutPositionRef({ ...next, items, groups }, group.id);
    dissolved.push(group.id);
  }
  // A group dissolved after it was released by its parent is no longer something to select.
  const gone = new Set<string>(dissolved);
  return { doc: next, released: released.filter((id) => !gone.has(id)), dissolved };
}

/** The group with another name. An empty name, or the name it has, changes nothing. */
export function renamedGroup(doc: WallDoc, groupId: string, name: string): WallDoc {
  const group = groupOf(doc, groupId);
  const trimmed = name.trim();
  if (group === undefined || trimmed === '' || trimmed === group.name) return doc;
  return { ...doc, groups: { ...doc.groups, [group.id]: { ...group, name: trimmed } } };
}
