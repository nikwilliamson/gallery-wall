import type { ReactNode, SVGAttributes } from 'react';
import type { ArtColor, ArtPart, ObjectArt } from '../../objectArt/types';

/** Where a drawing goes, in SVG coordinates (y down): the piece's box and its quarter turn. */
export interface ArtPlace {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: 0 | 90;
}

/** The transform that lays the drawing's own box (inches) over the piece's box, turned clockwise with the piece. */
export function artTransform(art: Pick<ObjectArt, 'w' | 'h'>, at: ArtPlace): string {
  if (at.rotation === 90) return `translate(${at.x} ${at.y}) scale(${at.width / art.h} ${at.height / art.w}) translate(${art.h} 0) rotate(90)`;
  return `translate(${at.x} ${at.y}) scale(${at.width / art.w} ${at.height / art.h})`;
}

function shape(part: ArtPart, key: number, paint: SVGAttributes<SVGElement>): ReactNode {
  switch (part.type) {
    case 'path':
      return <path key={key} d={part.d} fillRule={part.evenOdd === true ? 'evenodd' : undefined} {...paint} />;
    case 'circle':
      return <circle key={key} cx={part.cx} cy={part.cy} r={part.r} {...paint} />;
    case 'ellipse':
      return <ellipse key={key} cx={part.cx} cy={part.cy} rx={part.rx} ry={part.ry} {...paint} />;
    case 'rect':
      return <rect key={key} x={part.x} y={part.y} width={part.w} height={part.h} rx={part.rx} {...paint} />;
    case 'line':
      return <line key={key} x1={part.x1} y1={part.y1} x2={part.x2} y2={part.y2} {...paint} />;
  }
}

/**
 * A catalogue piece's drawing laid over its box. The first part carries the hairline `edge`
 * when it is filled (a silhouette); a line has no fill.
 */
export function ObjectArtParts({
  art,
  at,
  body,
  glass,
  edge,
}: {
  art: ObjectArt;
  at: ArtPlace;
  /** What `body` and `glass` paint as. */
  body: string;
  glass: string;
  /** The hairline on the silhouette. */
  edge?: SVGAttributes<SVGElement>;
}) {
  const color = (c: ArtColor | undefined, fallback: string): string => (c === undefined ? fallback : c === 'body' ? body : c === 'glass' ? glass : c);
  return (
    <g data-part="art" transform={artTransform(art, at)} strokeLinecap="round" strokeLinejoin="round">
      {art.parts.map((part, i) => {
        const stroke = color(part.stroke, 'none');
        const paint: SVGAttributes<SVGElement> = {
          fill: part.type === 'line' ? 'none' : color(part.fill, body),
          opacity: part.opacity,
          ...(stroke !== 'none' ? { stroke, strokeWidth: part.strokeWidth ?? 0.15 } : i === 0 && edge !== undefined && part.type !== 'line' && part.fill !== 'none' ? { ...edge, vectorEffect: 'non-scaling-stroke' } : {}),
        };
        return shape(part, i, paint);
      })}
    </g>
  );
}

/** Every part of the drawing in one paint, moved by `dx`,`dy` (SVG units) and grown by `grow`: what casts the shadow. */
export function ObjectArtSilhouette({ art, at, dx, dy, grow, color, opacity }: { art: ObjectArt; at: ArtPlace; dx: number; dy: number; grow: number; color: string; opacity: number }) {
  const perInch = Math.min(at.width, at.height) / Math.min(art.w, art.h);
  const extra = (2 * grow) / perInch;
  return (
    <g transform={`translate(${dx} ${dy}) ${artTransform(art, at)}`} opacity={opacity} strokeLinecap="round" strokeLinejoin="round">
      {art.parts.map((part, i) => {
        const filled = part.type !== 'line' && part.fill !== 'none';
        const stroked = part.stroke !== undefined && part.stroke !== 'none';
        if (!filled && !stroked) return null;
        return shape(part, i, { fill: filled ? color : 'none', stroke: color, strokeWidth: (stroked ? (part.strokeWidth ?? 0.15) : 0) + extra });
      })}
    </g>
  );
}
