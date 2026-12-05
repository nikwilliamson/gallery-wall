import { areaOf } from '../../doc/areas';
import { groupOf, selectionLeaves } from '../../doc/groups';
import { ITEM_TYPE_NAMES } from '../../doc/items';
import type { FixtureId, ItemId, WallDoc } from '../../doc/types';
import { WALL_OBJECT_CATEGORY_NOUN } from '../../doc/wallObjects';
import { liveSelection, selectionCount } from '../../interaction/selection';
import { useDocStore } from '../../store/useDocStore';
import { useUiStore } from '../../store/useUiStore';
import { PanelHeading } from '../../ui/headings';
import { AreaInspector } from './AreaInspector';
import { AutoArrangeSection } from './AutoArrangeSection';
import { FixtureInspector, kindOf } from './FixtureInspector';
import { GroupInspector } from './GroupInspector';
import { ItemInspector } from './ItemInspector';
import { SelectionSummary } from './SelectionSummary';
import { WallView } from './WallView';

/** The panel's heading for one selected thing: the type name its own inspector shows. */
function headingFor(doc: WallDoc, id: string): string {
  const item = doc.items[id as ItemId];
  if (item !== undefined) {
    return item.type === 'object' && item.catalogRef !== null ? WALL_OBJECT_CATEGORY_NOUN[item.catalogRef.category] : ITEM_TYPE_NAMES[item.type];
  }
  if (groupOf(doc, id) !== undefined) return 'Group';
  const area = areaOf(doc, id);
  if (area !== undefined) return area.kind === 'clear' ? 'Keep-clear area' : 'Layout area';
  const fixture = doc.fixtures[id as FixtureId];
  return fixture === undefined ? 'Wall' : kindOf(fixture);
}

/**
 * The right pane: exactly one of three views, by what is selected (a selection that no longer exists, after an
 * undo, counts as none).
 * - Nothing: the wall view, its name and actions, a read-only summary of the room, then Arrange and Fill.
 * - One thing: that thing's details and nothing else, whether a gallery piece, group, area or wall feature.
 * - Several: Arrange on Selected pieces (when pieces are among them), then the summary of the selection with its bulk
 *   fields. The panel's heading says which: `Wall`, the type's name, or `n selected` (the summary is headed `Selection`).
 */
export function Inspector() {
  const selection = useUiStore((s) => s.selection);
  const doc = useDocStore((s) => s.doc);
  const live = liveSelection(doc, selection);
  const selected = live.length === 1 ? live[0] : undefined;
  const fixture = selected === undefined ? undefined : doc.fixtures[selected as FixtureId];
  const item = selected === undefined ? undefined : doc.items[selected as ItemId];
  const group = selected === undefined ? undefined : groupOf(doc, selected);
  const area = selected === undefined ? undefined : areaOf(doc, selected);
  const heading = live.length === 0 ? 'Wall' : live.length > 1 ? `${selectionCount(doc, live)} selected` : headingFor(doc, live[0] as string);

  return (
    <aside aria-label="Inspector" className="flex min-h-0 flex-col overflow-y-auto border-l bg-background">
      <PanelHeading>{heading}</PanelHeading>
      {live.length > 1 ? (
        <>
          {/* Arrange works on pieces: a selection of wall features or areas alone has none to arrange. */}
          {selectionLeaves(doc, live).length > 0 && <AutoArrangeSection initialScope="selection" />}
          <SelectionSummary ids={live} />
        </>
      ) : item !== undefined ? (
        <ItemInspector item={item} />
      ) : group !== undefined ? (
        <GroupInspector group={group} />
      ) : fixture !== undefined ? (
        <FixtureInspector fixture={fixture} />
      ) : area !== undefined ? (
        <AreaInspector area={area} />
      ) : (
        <WallView />
      )}
    </aside>
  );
}
