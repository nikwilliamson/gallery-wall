import { inflate } from '@salon/geometry';
import type { ReactNode, SVGAttributes } from 'react';
import { familyFill } from '../../doc/colorFamilies';
import type { ObjectItem } from '../../doc/types';
import { useObjectArt } from '../../objectArt/useObjectArt';
import type { CanvasTheme } from '../theme';
import { flipY, rectToSvg } from '../viewport';
import { objectGeometry, type ObjectGeometry } from './itemGeometry';
import { ObjectArtParts } from './ObjectArtView';
import { Glint, hairline, ItemLabel, type ItemViewProps } from './shared';

/**
 * One object outline in SVG: a rectangle, a rounded rectangle, a circle, an ellipse, a
 * polygon or a sunburst's rays. `data-part` says which part of the piece it is.
 */
export function ObjectOutline({
  geometry,
  wallHeight,
  part,
  ...paint
}: { geometry: ObjectGeometry; wallHeight: number; part: string } & SVGAttributes<SVGElement>) {
  const points = (list: readonly { x: number; y: number }[]) => list.map((p) => `${p.x},${flipY(p.y, wallHeight)}`).join(' ');
  switch (geometry.shape) {
    case 'rect':
      return <rect data-part={part} {...rectToSvg(geometry.box, wallHeight)} {...paint} />;
    case 'roundedRect':
      return <rect data-part={part} {...rectToSvg(geometry.box, wallHeight)} rx={geometry.radius} ry={geometry.radius} {...paint} />;
    case 'circle':
      return <circle data-part={part} cx={geometry.cx} cy={flipY(geometry.cy, wallHeight)} r={geometry.r} {...paint} />;
    case 'ellipse':
      return <ellipse data-part={part} cx={geometry.cx} cy={flipY(geometry.cy, wallHeight)} rx={geometry.rx} ry={geometry.ry} {...paint} />;
    case 'polygon':
    case 'radial':
      return <polygon data-part={part} points={points(geometry.points)} strokeLinejoin="round" {...paint} />;
  }
}

/** The body fill: today's neutral grey for a generic object, the colour family's flat colour for a catalogue piece. */
export function objectFill(item: Pick<ObjectItem, 'colorFamily'>, theme: Pick<CanvasTheme, 'objectFill'>): string {
  return item.colorFamily === null ? theme.objectFill : familyFill(item.colorFamily);
}

/** How far a catalogue mirror's glass is inset from its outline, in wall units (Sx). */
export function glassInset(w: number, h: number): number {
  const shorter = Math.min(w, h);
  return Math.floor(Math.min(Math.max(8, Math.round(shorter * 0.08)), shorter / 3));
}

/**
 * A sculpture or object (ITEM-7): one flat shape with its label in the middle, neutral grey
 * for a generic object and in its colour family for a catalogue piece. The shape is drawn
 * inside the piece's bounding box, which is what collides (A-23). A catalogue mirror has
 * pale glass inset in its outline (a sunburst's glass is its centre disc) and a glint.
 * Once the catalogue drawings have loaded, a catalogue piece is its own drawing instead
 * (`objectArt`), over an unseen outline that still takes the pointer; it has no label.
 */
export function ObjectView({ item, ...view }: ItemViewProps & { item: ObjectItem }) {
  const { wallHeight, theme, pxPerUnit } = view;
  const geometry = objectGeometry(item);
  const line = hairline(view);
  const body = objectFill(item, theme);
  const isMirror = item.catalogRef?.category === 'mirror';
  const art = useObjectArt(item.catalogRef?.id);
  if (art !== null) {
    return (
      <>
        <ObjectOutline part="body" geometry={geometry} wallHeight={wallHeight} fill="transparent" />
        <ObjectArtParts art={art} at={{ ...rectToSvg(item.rect, wallHeight), rotation: item.rotation }} body={body} glass={theme.glassFill} edge={line} />
      </>
    );
  }

  let glass: { x: number; y: number; w: number; h: number } | null = null;
  let glassPart: ReactNode = null;
  if (geometry.shape === 'radial') {
    const { core } = geometry;
    glass = { x: core.cx - core.rx, y: core.cy - core.ry, w: 2 * core.rx, h: 2 * core.ry };
  } else if (isMirror) {
    const band = glassInset(item.rect.w, item.rect.h);
    const inner = inflate(item.rect, -band);
    glass = inner;
    glassPart = <ObjectOutline part="glass" geometry={objectGeometry({ ...item, rect: inner })} wallHeight={wallHeight} fill={theme.glassFill} {...line} />;
  }
  const showGlint = isMirror && glass !== null && Math.min(glass.w, glass.h) * pxPerUnit >= 24;

  return (
    <>
      <ObjectOutline part="body" geometry={geometry} wallHeight={wallHeight} fill={body} {...line} />
      {geometry.shape === 'radial' && (
        <ellipse data-part="core" cx={geometry.core.cx} cy={flipY(geometry.core.cy, wallHeight)} rx={geometry.core.rx} ry={geometry.core.ry} fill={isMirror ? theme.glassFill : body} {...line} />
      )}
      {glassPart}
      {showGlint && glass !== null && <Glint at={rectToSvg(glass, wallHeight)} theme={theme} pxPerUnit={pxPerUnit} />}
      <ItemLabel label={item.label} box={geometry.labelBox} {...view} />
    </>
  );
}
