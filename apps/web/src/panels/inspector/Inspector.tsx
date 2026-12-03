import { areaOf } from '../../doc/areas';
import { groupOf } from '../../doc/groups';
import type { FixtureId, ItemId } from '../../doc/types';
import { liveSelection } from '../../interaction/selection';
import { useDocStore } from '../../store/useDocStore';
import { useUiStore } from '../../store/useUiStore';
import { PanelHeading } from '../../ui/headings';
import { AreaInspector } from './AreaInspector';
import { AutoArrangeSection } from './AutoArrangeSection';
import { FixtureInspector } from './FixtureInspector';
import { GroupInspector } from './GroupInspector';
import { ItemInspector } from './ItemInspector';
import { SelectionSummary } from './SelectionSummary';
import { WallSummary } from './WallSummary';

/**
 * The right pane. "Arrange automatically" comes first, whatever is selected (folded to its
 * heading while one thing is). Then: with one gallery piece, group, fixture or area selected it
 * shows that; with several, a summary of the selection; with nothing selected (or a
 * selection that no longer exists, after an undo) it shows a short read-only summary of the
 * wall, with the way to the Edit wall panel, where the wall's settings are.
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

  return (
    <aside aria-label="Inspector" className="flex min-h-0 flex-col overflow-y-auto border-l bg-background">
      <PanelHeading>Inspector</PanelHeading>
      {/* Always first, and outside the keyed panels below, so its settings and last result outlive a change of selection. */}
      <AutoArrangeSection collapsible={live.length === 1} />
      {live.length > 1 ? (
        <SelectionSummary ids={live} />
      ) : item !== undefined ? (
        <ItemInspector item={item} />
      ) : group !== undefined ? (
        <GroupInspector group={group} />
      ) : fixture !== undefined ? (
        <FixtureInspector fixture={fixture} />
      ) : area !== undefined ? (
        <AreaInspector area={area} />
      ) : (
        <WallSummary />
      )}
    </aside>
  );
}
