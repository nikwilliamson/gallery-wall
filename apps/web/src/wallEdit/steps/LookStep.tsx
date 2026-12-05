import { LookSection } from '../../panels/inspector/LookSection';
import { lookChangedHandler } from '../../panels/inspector/lookChanged';

// Made once: a change re-runs the fill or the arrangement on show for the whole wall, as the inspector's Look did.
const onChanged = lookChangedHandler({ kind: 'wall' });

/** Step 3, the look: style, layout, size and density, which Arrange and Fill follow. A change re-runs what is on show. */
export function LookStep() {
  return <LookSection onChanged={onChanged} />;
}
