import { memo, useId } from 'react';
import type { Rect } from '../../doc/types';
import type { CanvasTheme } from '../theme';
import { flipY } from '../viewport';

/** Seams are drawn only this many wall-widths out from the wall. */
const SEAM_REACH = 3;

/**
 * The room the wall stands in (canvas only, never the PNG export): a pale wood floor from
 * the wall's floor line down, running far past the wall each way so it spans the pane at any
 * zoom, with a hairline seam every `floorSeamSpacing`. The floor is full strength at the wall
 * and fades out below it (`floorFadeDepth`), so it sets the wall on the ground without
 * outweighing it; a soft contact shadow runs along the foot of the wall. It takes no pointer
 * events, so a press on the floor is a press on the empty canvas, as before.
 */
export const RoomLayer = memo(function RoomLayer({ bounds, theme, pxPerUnit }: { bounds: Rect; theme: CanvasTheme; pxPerUnit: number }) {
  // Ids for this SVG's own gradients: a page may hold more than one wall.
  const id = useId().replace(/[^\w-]/g, '');
  const fadeId = `salon-floor-fade-${id}`;
  const seamFadeId = `salon-seam-fade-${id}`;
  const contactId = `salon-wall-contact-${id}`;

  // A wall-width, or its height if that is larger, so a tall narrow wall gets as much floor as a wide one.
  const unit = Math.max(bounds.w, bounds.h);
  const reach = theme.roomReach * unit;
  const floorY = flipY(bounds.y, bounds.h);
  const depth = theme.floorFadeDepth * bounds.h;

  // Seams run as deep as the floor shows, and only so far out from the wall: past that the floor is plain, and the path stays short.
  const seamReach = SEAM_REACH * unit;
  const spacing = theme.floorSeamSpacing;
  const first = Math.ceil((bounds.x - seamReach) / spacing);
  const last = Math.floor((bounds.x + bounds.w + seamReach) / spacing);
  let seams = '';
  for (let i = first; i <= last; i++) seams += `M${i * spacing} ${floorY}V${floorY + depth}`;

  const fade = (gradientId: string, color: string, opacity: number, to: number) => (
    <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={0} y1={floorY} x2={0} y2={floorY + to}>
      <stop offset={0} stopColor={color} stopOpacity={opacity} />
      <stop offset={1} stopColor={color} stopOpacity={0} />
    </linearGradient>
  );

  return (
    <g data-layer="room" pointerEvents="none">
      <defs>
        {fade(fadeId, theme.floorFill, 1, depth)}
        {fade(seamFadeId, theme.floorSeamStroke, theme.floorSeamOpacity, depth)}
        {fade(contactId, theme.shadowColor, theme.wallContactShadowOpacity, theme.wallContactShadowDepth)}
      </defs>
      <rect data-part="floor" x={bounds.x - reach} y={floorY} width={bounds.w + 2 * reach} height={depth} fill={`url(#${fadeId})`} />
      <path data-part="seams" d={seams} fill="none" stroke={`url(#${seamFadeId})`} strokeWidth={theme.floorSeamPx / pxPerUnit} />
      <rect data-part="contact-shadow" x={bounds.x} y={floorY} width={bounds.w} height={theme.wallContactShadowDepth} fill={`url(#${contactId})`} />
    </g>
  );
});
