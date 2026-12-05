/**
 * Edits to doors, windows and small fixtures. Each function is one `commit`, so one undo
 * step. They do not validate; the fields that call them do.
 */
import type { DoorStyle, StairsFixture } from '@salon/geometry';
import { castDraft, type Draft } from 'immer';
import { createWallFeature, fixtureList, fixtureOrigin, withOrigin } from '../../doc/fixtures';
import { addingProblem } from '../../doc/limits';
import type { WallFeatureId } from '../../doc/presets';
import type { Fixture, FixtureId, Pt, Rect, Sx, WallDoc } from '../../doc/types';
import type { DocStore } from '../docStore';
import type { UiStore } from '../uiStore';
import { prunePositionRef } from './position';

/** The record key is the branded id; geometry's `Fixture.id` is the same string unbranded. */
const keyOf = (fixture: Fixture): FixtureId => fixture.id as FixtureId;

/** Adds the fixture. False, and nothing added, on a wall that already holds as many wall features as a wall may. */
export function addFixture(store: DocStore, fixture: Fixture): boolean {
  if (addingProblem(store.getState().doc, { fixtures: 1 }) !== null) return false;
  store.getState().commit(`Add ${fixture.label}`, (draft) => {
    draft.fixtures[keyOf(fixture)] = castDraft(fixture);
  });
  return true;
}

/**
 * Every editable field of every fixture type. Fields the fixture's type does not have are
 * ignored (a door has no `sillHeight`, a small fixture has no `casingWidth`).
 */
export interface FixtureChange {
  label?: string;
  /** Door, window: left edge of the opening. Stairs: the first riser. */
  x?: Sx;
  /** Door, window. */
  width?: Sx;
  height?: Sx;
  casingWidth?: Sx;
  /** Door only: hinged, folding or double folding. Its size and position stay as they are. */
  style?: DoorStyle;
  /** Window only. */
  sillHeight?: Sx;
  /** Small fixture only. */
  rect?: Rect;
  /** Stairs only: which way they go up. */
  rises?: StairsFixture['rises'];
  /** Stairs only: the flight's build. `stairsChange` holds a change to the limits before it gets here. */
  baseHeight?: Sx;
  riserHeight?: Sx;
  treadDepth?: Sx;
  nosing?: Sx;
  steps?: number;
  landings?: StairsFixture['landings'];
  /** Stairs only: null takes the finish away. */
  skirt?: StairsFixture['skirt'];
  rail?: StairsFixture['rail'];
}

const FIELDS = {
  door: ['label', 'x', 'width', 'height', 'casingWidth', 'style'],
  window: ['label', 'x', 'sillHeight', 'width', 'height', 'casingWidth'],
  fixture: ['label', 'rect'],
  stairs: ['label', 'x', 'rises', 'baseHeight', 'riserHeight', 'treadDepth', 'nosing', 'steps', 'landings', 'skirt', 'rail'],
} as const satisfies Record<Fixture['type'], ReadonlyArray<keyof FixtureChange>>;

export function updateFixture(store: DocStore, id: FixtureId, change: FixtureChange): void {
  const current = store.getState().doc.fixtures[id];
  if (current === undefined) return;
  const fields: ReadonlyArray<keyof FixtureChange> = FIELDS[current.type];
  const applied: FixtureChange = {};
  for (const field of fields) {
    if (change[field] !== undefined) Object.assign(applied, { [field]: change[field] });
  }
  const label = applied.label !== undefined && Object.keys(applied).length === 1 ? 'Rename' : 'Change';
  store.getState().commit(`${label} ${current.label}`, (draft) => {
    const fixture = draft.fixtures[id];
    if (fixture !== undefined) Object.assign(fixture, applied);
  });
}

/** Takes the fixture out of a draft, along with its position reference and any hang-guide reference to its casing. */
export function removeFixtureFromDraft(draft: Draft<WallDoc>, id: FixtureId): void {
  delete draft.fixtures[id];
  prunePositionRef(draft, id);
  const edges: string[] = [`${id}:casing-left`, `${id}:casing-right`];
  if (edges.includes(draft.hangGuide.reference)) draft.hangGuide.reference = 'auto';
  for (const [itemId, edge] of Object.entries(draft.hangGuide.overrides)) {
    if (edges.includes(edge)) delete draft.hangGuide.overrides[itemId as keyof typeof draft.hangGuide.overrides];
  }
}

/** Removes the fixture, and any hang-guide reference to its casing along with it. */
export function removeFixture(store: DocStore, id: FixtureId): void {
  const current = store.getState().doc.fixtures[id];
  if (current === undefined) return;
  store.getState().commit(`Remove ${current.label}`, (draft) => removeFixtureFromDraft(draft, id));
}

/**
 * Moves the fixture so the left/bottom corner of its body (the opening, not the casing) is
 * at `to`. A door stays on the floor, so only its x changes. Nothing stops a fixture being
 * put anywhere (A-7); a move that changes nothing is not an undo step.
 */
export function moveFixture(store: DocStore, id: FixtureId, to: Pt): void {
  const current = store.getState().doc.fixtures[id];
  if (current === undefined) return;
  const moved = withOrigin(current, to);
  const from = fixtureOrigin(current);
  const next = fixtureOrigin(moved);
  if (from.x === next.x && from.y === next.y) return;
  store.getState().commit(`Move ${current.label}`, (draft) => {
    draft.fixtures[id] = castDraft(moved);
  });
}

/** Why a second flight of stairs is refused; also what the library says beside the disabled entry. */
export const STAIRS_EXIST_REASON = 'This wall already has stairs.';

/**
 * Adds a library entry (door, window, preset or custom shape) at its default position and
 * selects it. Returns the new fixture's id. On a wall that is full of wall features nothing
 * is added, the selection stays, and the canvas says why: null then.
 */
export function addWallFeature(store: DocStore, ui: UiStore, feature: WallFeatureId): FixtureId | null {
  const { doc } = store.getState();
  const full = addingProblem(doc, { fixtures: 1 });
  if (full !== null) {
    ui.getState().setNotice(full);
    return null;
  }
  if (feature === 'stairs' && fixtureList(doc).some((f) => f.type === 'stairs')) {
    ui.getState().setNotice(STAIRS_EXIST_REASON);
    return null;
  }
  const fixture = createWallFeature(doc, feature);
  addFixture(store, fixture);
  ui.getState().setSelection([keyOf(fixture)]);
  return keyOf(fixture);
}
