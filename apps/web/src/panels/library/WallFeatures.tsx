import { formatShapeSize } from '../../doc/display';
import { WALL_FEATURES, type WallFeatureId } from '../../doc/presets';
import { canEditFixtures } from '../../interaction/selection';
import { addWallFeature } from '../../store/actions/fixtures';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { wallEditStore } from '../../wallEdit/useWallEditStore';

/** Adds only in Edit wall. The list is not drawn outside it; this is the same rule asked again. */
const add = (feature: WallFeatureId): void => {
  if (canEditFixtures(wallEditStore.getState())) addWallFeature(docStore, uiStore, feature);
};

/**
 * Doors, windows, the fixture presets and the two custom shapes. Clicking one adds it to
 * the wall at a sensible default position and selects it. The library shows this list only
 * in Edit wall, and it is the one place wall features are added from.
 */
export function WallFeatures() {
  const unit = useDocStore((s) => s.doc.displayUnit);

  return (
    <ul aria-label="Wall features" className="py-1">
      {WALL_FEATURES.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            data-feature={f.id}
            title={`Add ${f.name.toLowerCase()} to the wall`}
            onClick={() => add(f.id)}
            className="flex w-full items-baseline justify-between gap-2 px-3 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <span className="min-w-0 truncate">{f.name}</span>
            <span data-part="size" className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {formatShapeSize(f.shape, f.width, f.height, unit)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
