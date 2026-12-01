/**
 * What the pointer state machine needs to know about the wall, taken from the doc when a
 * press starts: every piece's bounding box, whether it is locked and how it may move. Pure.
 */
import { wallBounds } from '@salon/geometry';
import type { Box } from '../canvas/viewport';
import { fixtureBody, fixtureList, POSITION_QUANTUM } from '../doc/fixtures';
import { itemList } from '../doc/items';
import type { WallDoc } from '../doc/types';
import { canEditFixtures, PLANNING, type WallSetupState } from './selection';
import { snapSourceOf, type SnapSource } from './snap';

export type PieceKind = 'item' | 'fixture';

export interface ScenePiece {
  readonly id: string;
  readonly kind: PieceKind;
  /** Wall coordinates: an item's rect, or a fixture's body (the opening, without casing). */
  readonly rect: Box;
  /**
   * A locked piece can be selected but not moved: a locked item (SEL-1), and every fixture
   * outside wall setup (`canEditFixtures`).
   */
  readonly locked: boolean;
  /** `'x'`: a door, which slides along the floor and never moves up or down. */
  readonly axes: 'x' | 'xy';
}

export interface Scene {
  /** Gallery items back to front, then fixtures. */
  readonly pieces: readonly ScenePiece[];
  readonly wall: Box;
  /** Moved positions land on multiples of this (2 = 1/8"). */
  readonly quantum: number;
  /** What a move snaps to besides the pieces. Left out: moves on this scene do not snap. */
  readonly snap?: SnapSource;
}

export const EMPTY_SCENE: Scene = { pieces: [], wall: { x: 0, y: 0, w: 0, h: 0 }, quantum: POSITION_QUANTUM };

/**
 * The scene for a press. `setup` says whether wall setup is open: outside it every fixture
 * is locked, which is what keeps a drag from moving one. Left out, it is planning, so a
 * caller that forgets can never unlock anything.
 */
export function sceneOf(doc: WallDoc, setup: WallSetupState = PLANNING): Scene {
  const fixturesLocked = !canEditFixtures(setup);
  const items = itemList(doc).map(
    (item): ScenePiece => ({ id: item.id, kind: 'item', rect: item.rect, locked: item.locked, axes: 'xy' }),
  );
  const fixtures = fixtureList(doc).map(
    (f): ScenePiece => ({ id: f.id, kind: 'fixture', rect: fixtureBody(f), locked: fixturesLocked, axes: f.type === 'door' ? 'x' : 'xy' }),
  );
  return { pieces: [...items, ...fixtures], wall: wallBounds(doc.wall), quantum: POSITION_QUANTUM, snap: snapSourceOf(doc) };
}
