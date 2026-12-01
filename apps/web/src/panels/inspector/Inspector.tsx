import type { FixtureId, ItemId } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { useUiStore } from '../../store/useUiStore';
import { PanelHeading } from '../PanelHeading';
import { FixtureInspector } from './FixtureInspector';
import { ItemInspector } from './ItemInspector';
import { WallSettings } from './WallSettings';

/**
 * The right pane. With a gallery piece or a fixture selected it shows that; with nothing
 * selected (or a selection that no longer exists, after an undo) it shows the wall's own settings.
 */
export function Inspector() {
  const selected = useUiStore((s) => (s.selection.length === 1 ? s.selection[0] : undefined));
  const fixture = useDocStore((s) => (selected === undefined ? undefined : s.doc.fixtures[selected as FixtureId]));
  const item = useDocStore((s) => (selected === undefined ? undefined : s.doc.items[selected as ItemId]));

  return (
    <aside aria-label="Inspector" className="flex min-h-0 flex-col overflow-y-auto border-l bg-background">
      <PanelHeading>Inspector</PanelHeading>
      {item !== undefined ? (
        <ItemInspector item={item} />
      ) : fixture !== undefined ? (
        <FixtureInspector fixture={fixture} />
      ) : (
        <WallSettings />
      )}
    </aside>
  );
}
