import type { FixtureId, ItemId } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { useUiStore } from '../../store/useUiStore';
import { PanelHeading } from '../PanelHeading';
import { AutoArrangeSection } from './AutoArrangeSection';
import { FixtureInspector } from './FixtureInspector';
import { ItemInspector } from './ItemInspector';
import { SelectionSummary } from './SelectionSummary';
import { WallSettings } from './WallSettings';

/**
 * The right pane. "Arrange automatically" comes first, whatever is selected (folded to its
 * heading while one thing is). Then: with one gallery piece or fixture selected it shows that; with several, a
 * summary of the selection; with nothing selected (or a selection that no longer exists,
 * after an undo) it shows the wall's own settings.
 */
export function Inspector() {
  const selection = useUiStore((s) => s.selection);
  const docItems = useDocStore((s) => s.doc.items);
  const docFixtures = useDocStore((s) => s.doc.fixtures);
  const live = selection.filter((id) => docItems[id as ItemId] !== undefined || docFixtures[id as FixtureId] !== undefined);
  const selected = live.length === 1 ? live[0] : undefined;
  const fixture = useDocStore((s) => (selected === undefined ? undefined : s.doc.fixtures[selected as FixtureId]));
  const item = useDocStore((s) => (selected === undefined ? undefined : s.doc.items[selected as ItemId]));

  return (
    <aside aria-label="Inspector" className="flex min-h-0 flex-col overflow-y-auto border-l bg-background">
      <PanelHeading>Inspector</PanelHeading>
      {/* Always first, and outside the keyed panels below, so its settings and last result outlive a change of selection. */}
      <AutoArrangeSection collapsible={live.length === 1} />
      {live.length > 1 ? (
        <SelectionSummary ids={live} />
      ) : item !== undefined ? (
        <ItemInspector item={item} />
      ) : fixture !== undefined ? (
        <FixtureInspector fixture={fixture} />
      ) : (
        <WallSettings />
      )}
    </aside>
  );
}
