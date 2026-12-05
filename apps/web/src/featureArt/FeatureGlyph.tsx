import type { WallFeatureId } from '../doc/presets';
import { ObjectArtParts } from '../canvas/items/ObjectArtView';
import { FEATURE_ART } from './art';

/**
 * A wall feature's line drawing, in the current text colour. It is drawn by the renderer the
 * catalogue's objects use, with `body` set to `currentColor` so it follows light and dark.
 */
export function FeatureGlyph({ feature, className }: { feature: WallFeatureId; className?: string }) {
  const art = FEATURE_ART[feature];
  return (
    <svg aria-hidden width={20} height={20} viewBox={`0 0 ${art.w} ${art.h}`} className={`shrink-0 ${className ?? ''}`.trim()}>
      <ObjectArtParts art={art} at={{ x: 0, y: 0, width: art.w, height: art.h, rotation: 0 }} body="currentColor" glass="none" />
    </svg>
  );
}
