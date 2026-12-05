import { Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { areaList } from '../../doc/areas';
import { addingProblem } from '../../doc/limits';
import { suggestAreas } from '../../doc/suggestAreas';
import type { AreaId } from '../../doc/types';
import { addAreaAndSelect, addSuggestedAreas, removeAreaAndDeselect } from '../../store/actions/areas';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { AreaGlyph } from '../../ui/AreaGlyph';
import { SECTION, SECTION_TITLE } from '../../ui/headings';
import { SELECTED_CARD } from '../../ui/states';
import { FeatureSection } from '../WallControls';

const AREAS_ID = 'setup-areas';

/**
 * Marking out the wall: a layout area, a keep-clear area (each added where a new one goes,
 * and selected, so its handles are there to place it), or the layout areas the wall's
 * openings suggest, all at once.
 */
export function AreaButtons() {
  const doc = useDocStore((s) => s.doc);
  const suggested = useMemo(() => suggestAreas(doc).length, [doc]);
  // The sentence adding one would give (`addingProblem`), shown on the disabled buttons.
  const full = addingProblem(doc, { areas: 1 });
  const nothingToSuggest = full ?? (suggested === 0 ? 'Nothing to suggest: every clear stretch of wall that is big enough already has a layout area.' : null);
  const add = (kind: 'layout' | 'clear'): void => {
    addAreaAndSelect(docStore, uiStore, kind);
  };
  return (
    // Named by the section's "Areas" heading.
    <div role="group" aria-labelledby={`${AREAS_ID}-heading`} className="flex flex-col gap-1">
      <span title={full ?? 'Mark out a part of the wall to arrange as one cluster'} className="block">
        <Button variant="outline" size="sm" className="w-full justify-start" disabled={full !== null} onClick={() => add('layout')}>
          <AreaGlyph kind="layout" data-icon="inline-start" />
          Add layout area
        </Button>
      </span>
      <span title={full ?? 'Mark out a part of the wall where nothing gets hung'} className="block">
        <Button variant="outline" size="sm" className="w-full justify-start" disabled={full !== null} onClick={() => add('clear')}>
          <AreaGlyph kind="clear" data-icon="inline-start" />
          Add keep-clear area
        </Button>
      </span>
      <span title={nothingToSuggest ?? `Add ${suggested === 1 ? 'the layout area' : `${suggested} layout areas`} the doors and windows leave room for`} className="block">
        <Button variant="outline" size="sm" className="w-full justify-start" disabled={nothingToSuggest !== null} data-blocked={nothingToSuggest ?? undefined} onClick={() => addSuggestedAreas(docStore, uiStore)}>
          <Sparkles data-icon="inline-start" />
          Suggest areas
        </Button>
      </span>
    </div>
  );
}

/** The wall's layout and keep-clear areas, one row each: glyph, name, kind and Remove. Picking one selects it on the wall. */
function AreaList() {
  const doc = useDocStore((s) => s.doc);
  const selection = useUiStore((s) => s.selection);
  const areas = areaList(doc);
  if (areas.length === 0) {
    return <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">No areas yet. Pieces are arranged across the whole wall.</p>;
  }
  return (
    <ul aria-label="Areas on this wall" className="flex flex-col gap-1.5">
      {areas.map((area) => {
        const id = area.id as AreaId;
        const selected = selection.includes(id);
        return (
          <li key={area.id} data-area={area.id} className={`flex items-center gap-2 rounded-md border pr-1 pl-2.5 ${selected ? SELECTED_CARD : ''}`}>
            <AreaGlyph kind={area.kind} className="shrink-0 text-muted-foreground" aria-hidden />
            <button
              type="button"
              aria-pressed={selected}
              title={selected ? undefined : 'Select it on the wall'}
              onClick={() => uiStore.getState().setSelection([id])}
              className="min-w-0 flex-1 truncate rounded-sm py-1.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {area.name}
            </button>
            <span data-part="kind" className="shrink-0 text-xs text-muted-foreground">
              {area.kind === 'layout' ? 'Layout area' : 'Keep-clear area'}
            </span>
            <Button variant="ghost" size="xs" aria-label={`Remove ${area.name}`} onClick={() => removeAreaAndDeselect(docStore, uiStore, id)}>
              Remove
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Step 2, wall features and areas: the features on the wall (added from the wall-features
 * library, which takes the left sidebar's place while this step is open), then the layout and
 * keep-clear areas, with the ways to add them. Areas can still be selected and changed from
 * the planner too (`AreaInspector`).
 */
export function FeaturesStep() {
  return (
    <div className="flex flex-col">
      <FeatureSection />
      <section aria-labelledby={`${AREAS_ID}-heading`} className={`${SECTION} border-t`}>
        <h3 id={`${AREAS_ID}-heading`} className={SECTION_TITLE}>
          Areas
        </h3>
        <p className="text-xs text-muted-foreground">Layout area: a part of the wall to arrange as one cluster.</p>
        <p className="text-xs text-muted-foreground">Keep-clear area: nothing gets hung here.</p>
        <AreaList />
        <AreaButtons />
      </section>
    </div>
  );
}
