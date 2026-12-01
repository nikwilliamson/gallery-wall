import { formatShapeSize } from '../../doc/display';
import { WALL_FEATURES, type WallFeatureId } from '../../doc/presets';
import { addWallFeature } from '../../store/actions/fixtures';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';

const add = (feature: WallFeatureId): void => {
  addWallFeature(docStore, uiStore, feature);
};

/**
 * Doors, windows, the fixture presets and the two custom shapes. Clicking one adds it to
 * the wall at a sensible default position and selects it. `compact` drops the sizes and
 * wraps the entries as chips, for the wall wizard.
 */
export function WallFeatures({ compact = false }: { compact?: boolean }) {
  const unit = useDocStore((s) => s.doc.displayUnit);

  if (compact) {
    return (
      <ul aria-label="Add a wall feature" className="flex flex-wrap gap-1.5">
        {WALL_FEATURES.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              data-feature={f.id}
              onClick={() => add(f.id)}
              className="rounded-md border bg-background px-2 py-1 text-xs outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {f.name}
            </button>
          </li>
        ))}
      </ul>
    );
  }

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
