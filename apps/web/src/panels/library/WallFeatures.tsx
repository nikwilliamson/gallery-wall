import { formatShapeSize } from '../../doc/display';
import { FeatureGlyph } from '../../featureArt/FeatureGlyph';
import { WALL_FEATURES, type WallFeatureId } from '../../doc/presets';
import { stairsOf } from '../../doc/stairsLayout';
import { canEditFixtures } from '../../interaction/selection';
import { addWallFeature, STAIRS_EXIST_REASON } from '../../store/actions/fixtures';
import { docStore, useDocStore } from '../../store/useDocStore';
import { uiStore } from '../../store/useUiStore';
import { wallEditStore } from '../../wallEdit/useWallEditStore';

/** The id of the left pane's "Wall features" heading, which names this list. */
export const WALL_FEATURES_HEADING_ID = 'wall-features-heading';

/** Adds only while the wall-features step is open. The list is not drawn outside it; this is the same rule asked again. */
const add = (feature: WallFeatureId): void => {
  if (canEditFixtures(wallEditStore.getState())) addWallFeature(docStore, uiStore, feature);
};

/**
 * Doors, windows, the fixture presets and the two custom shapes. Clicking one adds it to
 * the wall at a sensible default position and selects it. The left pane shows this list only
 * while the wall-features step is open, and it is the one place wall features are added from.
 */
export function WallFeatures() {
  const unit = useDocStore((s) => s.doc.displayUnit);
  const hasStairs = useDocStore((s) => stairsOf(s.doc) !== null);

  return (
    <ul aria-labelledby={WALL_FEATURES_HEADING_ID} className="py-1">
      {WALL_FEATURES.map((f) => {
        // One flight of stairs to a wall: the entry stays, disabled, and says why.
        const blocked = f.id === 'stairs' && hasStairs;
        return (
        <li key={f.id}>
          <button
            type="button"
            data-feature={f.id}
            disabled={blocked}
            title={blocked ? STAIRS_EXIST_REASON : `Add ${f.name.toLowerCase()} to the wall`}
            onClick={() => add(f.id)}
            className="flex w-full items-center gap-2 px-3 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
          >
            <FeatureGlyph feature={f.id} className="text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            <span data-part="size" className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {formatShapeSize(f.shape, f.width, f.height, unit)}
            </span>
          </button>
          {blocked && (
            <p data-part="reason" className="px-3 pb-1 text-xs text-muted-foreground">
              {STAIRS_EXIST_REASON}
            </p>
          )}
        </li>
        );
      })}
    </ul>
  );
}
