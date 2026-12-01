import { PanelHeading } from '../PanelHeading';
import { WallSettings } from './WallSettings';

/** The right pane. With nothing selected it shows the wall's own settings. */
export function Inspector() {
  return (
    <aside aria-label="Inspector" className="flex min-h-0 flex-col overflow-y-auto border-l bg-background">
      <PanelHeading>Inspector</PanelHeading>
      <WallSettings />
    </aside>
  );
}
