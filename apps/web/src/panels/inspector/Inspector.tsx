import type { FixtureId } from '../../doc/types';
import { useDocStore } from '../../store/useDocStore';
import { useUiStore } from '../../store/useUiStore';
import { PanelHeading } from '../PanelHeading';
import { FixtureInspector } from './FixtureInspector';
import { WallSettings } from './WallSettings';

/**
 * The right pane. With a fixture selected it shows that fixture; with nothing selected (or
 * a selection that no longer exists, after an undo) it shows the wall's own settings.
 */
export function Inspector() {
  const selected = useUiStore((s) => (s.selection.length === 1 ? s.selection[0] : undefined));
  const fixture = useDocStore((s) => (selected === undefined ? undefined : s.doc.fixtures[selected as FixtureId]));

  return (
    <aside aria-label="Inspector" className="flex min-h-0 flex-col overflow-y-auto border-l bg-background">
      <PanelHeading>Inspector</PanelHeading>
      {fixture === undefined ? <WallSettings /> : <FixtureInspector fixture={fixture} />}
    </aside>
  );
}
