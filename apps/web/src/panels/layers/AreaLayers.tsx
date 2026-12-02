import { areaList, overlappingAreas } from '../../doc/areas';
import { areaClickSelection } from '../../interaction/selection';
import { useDocStore } from '../../store/useDocStore';
import { uiStore, useUiStore } from '../../store/useUiStore';
import { AreaGlyph } from '../../ui/AreaGlyph';
import { SELECTED_ROW } from '../../ui/states';

/**
 * The layout and keep-clear areas on the wall, in `areaOrder`. Clicking a row selects that
 * area, alone: an area is never selected with anything else (Shift- or Cmd/Ctrl-click on
 * the selected row takes it out). A glyph in the thumbnail slot tells a layout area (dashed)
 * from a keep-clear one (hatched), as the canvas draws them, and a
 * layout area that overlaps another carries the amber ring the gallery rows use for
 * "too close", with words for a screen reader.
 */
export function AreaLayers() {
  const doc = useDocStore((s) => s.doc);
  const selection = useUiStore((s) => s.selection);
  const areas = areaList(doc);
  const overlapping = new Set<string>(overlappingAreas(doc));

  if (areas.length === 0) return null;
  return (
    <ul aria-label="Areas on this wall" className="my-1">
      {areas.map((area) => {
        const selected = selection.includes(area.id);
        const clear = area.kind === 'clear';
        const overlaps = overlapping.has(area.id);
        return (
          <li key={area.id} data-area-kind={area.kind}>
            <button
              type="button"
              data-layer-for={area.id}
              data-layer-kind="area"
              aria-pressed={selected}
              title={clear ? 'Keep-clear area: Arrange automatically keeps pieces out of it' : 'Layout area: drag its outline on the wall to move it'}
              onClick={(e) => {
                const ui = uiStore.getState();
                // An area is never in a group: picking one leaves whatever group was entered.
                ui.setEnteredGroup(null);
                ui.setSelection(areaClickSelection(ui.selection, area.id, e.shiftKey || e.metaKey || e.ctrlKey));
              }}
              className={`flex h-7 w-full items-center gap-2 pr-3 pl-3 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                selected ? SELECTED_ROW : ''
              }`}
            >
              <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
                <AreaGlyph kind={area.kind} />
              </span>
              <span className="min-w-0 flex-1 truncate">{area.name}</span>
              <span className="sr-only">{clear ? ', keep-clear area' : ', layout area'}</span>
              {overlaps && (
                <span
                  role="img"
                  aria-label="overlaps another layout area"
                  data-overlaps="true"
                  title="Overlaps another layout area"
                  className="size-2 shrink-0 rounded-full border-2 border-too-close"
                />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Kept beside the list so the panel can show its heading without a second subscription. */
export function useHasAreas(): boolean {
  return useDocStore((s) => s.doc.areaOrder.length > 0);
}
