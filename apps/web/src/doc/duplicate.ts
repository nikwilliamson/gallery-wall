/**
 * Copying gallery items and groups (SEL-6, GROUP-4). Pure: the doc goes in, a new doc and
 * the copies' ids come out.
 */
import { sx } from '@salon/geometry';
import { groupChain, groupOf, leafItemIds, nextGroupName, orderTree, selectionUnits, type OrderNode } from './groups';
import { newGroupId, newItemId, type IdGenerator } from './ids';
import { nextItemLabel } from './items';
import { settleShelves, shelfChildren } from './shelves';
import type { GalleryItem, Group, GroupId, ItemId, WallDoc } from './types';

export interface Duplication {
  /** The doc with the copies added. The doc passed in is not changed. */
  readonly doc: WallDoc;
  /** The copied items' ids, back to front: `copies[i]` is the copy of the i-th original in z-order. */
  readonly copies: readonly ItemId[];
  /**
   * What to select afterwards, back to front: the copy of each item that was named, and
   * the new group for each group that was (its members are in `copies`, not here).
   */
  readonly units: ReadonlyArray<ItemId | GroupId>;
}

/** How far a copy sits from its original, in wall units (+y up). */
export interface Offset {
  readonly x: number;
  readonly y: number;
}

/**
 * One copy of `item`: a new id, the next free numbered label for its type, and the same
 * size and style, moved by `offset`. A copy is a new piece that is not on the wall yet, so
 * it is unlocked and not fixed-mount whatever its original was. It goes into `groupId` and
 * onto the shelf `parentId` (the copy of the shelf its original is on, when that shelf is
 * being copied too). A copied shelf starts empty here; `copyItem` fills it.
 */
function copyOf(doc: WallDoc, item: GalleryItem, offset: Offset, id: ItemId, groupId: GroupId | null, parentId: ItemId | null): GalleryItem {
  const copy: GalleryItem = {
    ...structuredClone(item),
    id,
    label: nextItemLabel(doc, item.type),
    rect: { ...item.rect, x: sx(item.rect.x + offset.x), y: sx(item.rect.y + offset.y) },
    locked: false,
    mountFixed: false,
    groupId,
    parentId,
  };
  if (copy.type === 'shelf') copy.childIds = [];
  return copy;
}

/** `memberId` added to the group's members, directly after `afterId`. */
function withMember(doc: WallDoc, groupId: GroupId | null, memberId: ItemId | GroupId, afterId: string): WallDoc {
  const group = groupId === null ? undefined : groupOf(doc, groupId);
  if (group === undefined) return doc;
  const at = group.memberIds.findIndex((id) => id === afterId);
  const memberIds = [...group.memberIds];
  memberIds.splice(at === -1 ? memberIds.length : at + 1, 0, memberId);
  return { ...doc, groups: { ...doc.groups, [group.id]: { ...group, memberIds } } };
}

/** The copy is measured the way its original is. */
function withPositionRefOf(doc: WallDoc, originalId: string, copyId: string): WallDoc {
  const ref = doc.positionRefs !== undefined && Object.hasOwn(doc.positionRefs, originalId) ? doc.positionRefs[originalId] : undefined;
  return ref === undefined ? doc : { ...doc, positionRefs: { ...doc.positionRefs, [copyId]: { ...ref } } };
}

/**
 * Duplicates what `ids` names, each copy `offset` away from its original and measured the
 * way its original is (`positionRefs`).
 *
 * - An item: one copy, directly above it in the z-order. A copy of an item that is in a
 *   group joins the same group, so duplicating some members of a group grows the group.
 * - Out of a locked group: a locked group is held as it is, so nothing is added to it. The
 *   copy of something inside one (a member, or a nested group) goes into the nearest group
 *   round it that no lock holds, or onto the wall, directly above the locked group's block
 *   in the z-order; several such copies keep their order there. Like every copy it is unlocked.
 * - A group: a new group with a copy of every member, nested groups included, named
 *   `Group N` like any new group and sitting where its original sits (at wall level, or
 *   in the same parent). The copies are one block in the z-order, directly above the
 *   original's block. The new group is unlocked and keeps the original's layout mode.
 *
 * - A shelf: the shelf WITH everything on it. Each piece on it is copied onto the copy, at
 *   the same place along it, directly above its own original in the z-order. A piece that
 *   is named as well as its shelf is copied once, with the shelf.
 * - A piece that is on a shelf, named without its shelf: one copy, which is on the wall
 *   unless `offset` puts it on a shelf (a copy slid along the same shelf lands on it). The
 *   shelf rule (`settleShelves`) is applied to the result, as after any move.
 *
 * Ids that are neither (fixtures, stale ids) and repeats are skipped, and so is anything
 * inside a group that is being copied whole. Copies are made back to front, so their
 * labels number that way; a shelf's pieces come straight after it.
 */
export function duplicateItems(doc: WallDoc, ids: readonly string[], offset: Offset, idGen?: IdGenerator): Duplication {
  const chosen = selectionUnits(doc, ids);
  // What a copied shelf brings with it is not copied a second time under its own name.
  const carried = new Set<string>(chosen.flatMap((unit) => unit.leaves.flatMap((leaf) => shelfChildren(doc, leaf.id).map((child) => child.id))));
  const picked = new Set<string>(chosen.map((unit) => unit.id).filter((id) => !carried.has(id)));
  let next: WallDoc = doc;
  const copies: ItemId[] = [];
  const units: Array<ItemId | GroupId> = [];

  /** Copies one item into `groupId`, placed in the z-order directly after `afterItem`. Returns the copy's id. */
  const copyItem = (originalId: ItemId, groupId: GroupId | null, afterItem: ItemId, parentId: ItemId | null = null): ItemId | null => {
    const original = next.items[originalId];
    if (original === undefined) return null;
    const copy = copyOf(next, original, offset, newItemId(idGen), groupId, parentId);
    const at = next.itemOrder.indexOf(afterItem);
    const order = [...next.itemOrder];
    order.splice(at === -1 ? order.length : at + 1, 0, copy.id);
    next = withPositionRefOf({ ...next, items: { ...next.items, [copy.id]: copy }, itemOrder: order }, originalId, copy.id);
    copies.push(copy.id);
    if (original.type !== 'shelf') return copy.id;
    // The shelf's pieces, left to right, each onto the copy. They are in no group (A-12).
    const childIds: ItemId[] = [];
    for (const childId of original.childIds) {
      const childCopy = copyItem(childId, null, childId, copy.id);
      if (childCopy !== null) childIds.push(childCopy);
    }
    const shelf = next.items[copy.id];
    if (shelf?.type === 'shelf') next = { ...next, items: { ...next.items, [copy.id]: { ...shelf, childIds } } };
    return copy.id;
  };

  /**
   * Copies the group at `node` into `parentId`. `after` is the item the block goes above;
   * each copy then goes above the one before it, so the block keeps the original's order.
   * Returns the new group's id and the last item of its block.
   */
  const copyGroup = (node: Extract<OrderNode, { kind: 'group' }>, parentId: GroupId | null, after: ItemId): { id: GroupId; last: ItemId } | null => {
    const original = groupOf(next, node.id);
    if (original === undefined) return null;
    const id = newGroupId(idGen);
    const group: Group = { ...original, id, name: nextGroupName(next), memberIds: [], parentGroupId: parentId, locked: false };
    next = { ...next, groups: { ...next.groups, [id]: group } };
    let last = after;
    for (const child of node.children) {
      if (child.kind === 'item') {
        const copyId = copyItem(child.id, id, last);
        if (copyId === null) continue;
        last = copyId;
        next = withMember(next, id, copyId, '');
      } else {
        const inner = copyGroup(child, id, last);
        if (inner === null) continue;
        last = inner.last;
        next = withMember(next, id, inner.id, '');
      }
    }
    return { id, last };
  };

  /** The last thing put directly after each locked group this run copied out of: the next copy follows it. */
  const tails = new Map<string, { item: ItemId; member: ItemId | GroupId }>();

  /**
   * Where the copy of the item or group `id` goes: the group it joins (null for the wall),
   * the member it follows there, the item it goes above in the z-order (`fallback` unless
   * it leaves a locked group), and where to note it for the next copy out of that group.
   */
  const homeOf = (id: ItemId | GroupId, fallback: ItemId): { parentId: GroupId | null; afterMember: string; afterItem: ItemId; exit: string | null } => {
    const chain = groupChain(doc, id);
    const held = chain.findIndex((group) => group.locked);
    const locked = held === -1 ? undefined : chain[held];
    if (locked === undefined) return { parentId: chain[chain.length - 1]?.id ?? null, afterMember: id, afterItem: fallback, exit: null };
    const tail = tails.get(locked.id);
    const leaves = leafItemIds(next, locked.id);
    return {
      parentId: chain[held - 1]?.id ?? null,
      afterMember: tail?.member ?? locked.id,
      afterItem: tail?.item ?? leaves[leaves.length - 1] ?? fallback,
      exit: locked.id,
    };
  };

  /** The last item of a node's block, in the doc as it is now. */
  const topOf = (node: OrderNode): ItemId | null => {
    if (node.kind === 'item') return node.id;
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      const top = child === undefined ? null : topOf(child);
      if (top !== null) return top;
    }
    return null;
  };

  const visit = (nodes: readonly OrderNode[]): void => {
    for (const node of nodes) {
      if (!picked.has(node.id)) {
        if (node.kind === 'group') visit(node.children);
        continue;
      }
      if (node.kind === 'item') {
        const home = homeOf(node.id, node.id);
        const copyId = copyItem(node.id, home.parentId, home.afterItem);
        if (copyId === null) continue;
        next = withMember(next, home.parentId, copyId, home.afterMember);
        if (home.exit !== null) tails.set(home.exit, { item: copyId, member: copyId });
        units.push(copyId);
        continue;
      }
      const top = topOf(node);
      if (top === null) continue;
      const home = homeOf(node.id, top);
      const copy = copyGroup(node, home.parentId, home.afterItem);
      if (copy === null) continue;
      next = withPositionRefOf(withMember(next, home.parentId, copy.id, home.afterMember), node.id, copy.id);
      if (home.exit !== null) tails.set(home.exit, { item: copy.last, member: copy.id });
      units.push(copy.id);
    }
  };
  // The tree is read once, from the doc as it was: copies made along the way are not copied again.
  visit(orderTree(doc));

  // An item that is somehow missing from the z-order is still copied, at the front.
  for (const id of picked) {
    const item = doc.items[id as ItemId];
    if (item === undefined || doc.itemOrder.includes(item.id)) continue;
    const home = homeOf(item.id, item.id);
    const copyId = copyItem(item.id, home.parentId, item.id);
    if (copyId === null) continue;
    next = withMember(next, home.parentId, copyId, home.afterMember);
    if (home.exit !== null) tails.set(home.exit, { item: copyId, member: copyId });
    units.push(copyId);
  }
  // A copy that lands on a shelf belongs to it; nothing else changes, since nothing else moved.
  return { doc: copies.length === 0 ? next : settleShelves(next), copies, units };
}
