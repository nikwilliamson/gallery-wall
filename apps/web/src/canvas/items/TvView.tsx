import { TV_UTILITY_NAMES } from '../../doc/tv';
import type { TvItem } from '../../doc/types';
import { rectToSvg, type Box } from '../viewport';
import { fitLabel, tvGeometry } from './itemGeometry';
import { hairline, ItemLabel, type ItemViewProps } from './shared';

/** The sheen: one line across the screen's top-left corner, between these fractions of its shorter side. */
const SHEEN = { from: 0.12, to: 0.5 } as const;
/** A screen smaller than this on screen gets no sheen. */
const SHEEN_MIN_PX = 40;
/** The height of the line a caption outside its marker sits on, as a multiple of its font size. */
const CAPTION_LINE = 1.6;

/**
 * A TV, seen straight on: a near-black screen in a slightly lighter bezel, with its label
 * in a light colour. What is marked behind it (an outlet or a cable box) is a small dashed
 * outline at its place, captioned where there is room: inside the outline if it fits, or
 * just under or over it. A tilt mount looks the same from the front.
 */
export function TvView({ item, ...view }: ItemViewProps & { item: TvItem }) {
  const { wallHeight, theme, pxPerUnit } = view;
  const { outer, screen, utility, labelBox, captionBox } = tvGeometry(item);
  const at = rectToSvg(screen, wallHeight);
  const short = Math.min(at.width, at.height);
  const light = { fill: theme.tvLabelFill };

  return (
    <>
      <rect data-part="bezel" {...rectToSvg(outer, wallHeight)} fill={theme.tvBezelFill} {...hairline(view)} />
      <rect data-part="screen" {...at} fill={theme.tvScreenFill} />
      {short * pxPerUnit >= SHEEN_MIN_PX && (
        <line
          data-part="sheen"
          x1={at.x + short * SHEEN.from}
          y1={at.y + short * SHEEN.to}
          x2={at.x + short * SHEEN.to}
          y2={at.y + short * SHEEN.from}
          stroke={theme.tvSheenStroke}
          strokeOpacity={theme.tvSheenOpacity}
          strokeWidth={2 / pxPerUnit}
          strokeLinecap="round"
          pointerEvents="none"
        />
      )}
      {item.utility !== null && utility !== null && (
        <>
          <rect
            data-part="tv-utility"
            data-utility={item.utility.kind}
            {...rectToSvg(utility, wallHeight)}
            fill="none"
            stroke={theme.tvMarkerStroke}
            strokeOpacity={theme.tvMarkerOpacity}
            strokeWidth={theme.tvMarkerStrokePx / pxPerUnit}
            strokeDasharray={theme.tvMarkerDashPx.map((n) => n / pxPerUnit).join(' ')}
            pointerEvents="none"
          />
          <Caption text={TV_UTILITY_NAMES[item.utility.kind]} marker={utility} band={captionBox} {...view} />
        </>
      )}
      <ItemLabel label={item.label} box={labelBox} {...light} {...view} />
    </>
  );
}

/** The marker's caption: whole or not at all, since half a word says nothing at this size. */
function Caption({ text, marker, band, ...view }: ItemViewProps & { text: string; marker: Box; band: Box | null }) {
  const { theme, pxPerUnit } = view;
  const fontPx = theme.tvCaptionFontPx;
  const shared = { label: text, part: 'tv-utility-caption', fill: theme.tvLabelFill, fontPx, ...view };
  const fits = (box: Box): boolean => fitLabel(text, box.w * pxPerUnit, box.h * pxPerUnit, fontPx) === text;
  if (fits(marker)) return <ItemLabel box={marker} {...shared} />;
  if (band === null) return null;
  // One line of text against the marker, on the side the band is, centred on the marker within the band.
  const h = (fontPx * CAPTION_LINE) / pxPerUnit;
  const below = band.y < marker.y;
  const half = Math.min(marker.x + marker.w / 2 - band.x, band.x + band.w - (marker.x + marker.w / 2));
  const line: Box = { x: marker.x + marker.w / 2 - half, y: below ? marker.y - h : marker.y + marker.h, w: 2 * half, h };
  if (h > band.h || half <= 0 || !fits(line)) return null;
  return <ItemLabel box={line} {...shared} />;
}
