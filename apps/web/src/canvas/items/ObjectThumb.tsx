import { rect } from '@salon/geometry';
import type { ObjectItem } from '../../doc/types';
import { useObjectArt } from '../../objectArt/useObjectArt';
import { canvasTheme } from '../theme';
import { flipY } from '../viewport';
import { objectGeometry } from './itemGeometry';
import { ObjectArtParts } from './ObjectArtView';
import { glassInset, ObjectOutline, objectFill } from './ObjectView';

type ThumbItem = Pick<ObjectItem, 'id' | 'rect' | 'shape' | 'cornerRadius' | 'points' | 'rotation' | 'catalogRef' | 'colorFamily'>;

/** A small picture of an object piece as it looks on the wall: its body, a sunburst's core or a mirror's glass. No label, no glint. */
export function ObjectThumb({ w, h, item }: { w: number; h: number; item: ThumbItem }) {
  const { w: rw, h: rh } = item.rect;
  const at = { ...item, rect: rect(0, 0, rw, rh) };
  const geometry = objectGeometry(at);
  const body = objectFill(item, canvasTheme);
  const isMirror = item.catalogRef?.category === 'mirror';
  const paint = { stroke: 'var(--thumb-edge)', vectorEffect: 'non-scaling-stroke' } as const;
  const band = glassInset(rw, rh);
  const art = useObjectArt(item.catalogRef?.id);
  if (art !== null) {
    return (
      <svg aria-hidden width={w} height={h} viewBox={`0 0 ${rw} ${rh}`} className="shrink-0">
        <ObjectArtParts art={art} at={{ x: 0, y: 0, width: rw, height: rh, rotation: item.rotation }} body={body} glass={canvasTheme.glassFill} edge={{ stroke: 'var(--thumb-edge)' }} />
      </svg>
    );
  }
  return (
    <svg aria-hidden width={w} height={h} viewBox={`0 0 ${rw} ${rh}`} className="shrink-0">
      <ObjectOutline part="body" geometry={geometry} wallHeight={rh} fill={body} {...paint} />
      {geometry.shape === 'radial' && (
        <ellipse
          data-part="core"
          cx={geometry.core.cx}
          cy={flipY(geometry.core.cy, rh)}
          rx={geometry.core.rx}
          ry={geometry.core.ry}
          fill={isMirror ? canvasTheme.glassFill : body}
          {...paint}
        />
      )}
      {isMirror && geometry.shape !== 'radial' && (
        <ObjectOutline
          part="glass"
          geometry={objectGeometry({ ...at, rect: rect(band, band, rw - 2 * band, rh - 2 * band) })}
          wallHeight={rh}
          fill={canvasTheme.glassFill}
          {...paint}
        />
      )}
    </svg>
  );
}
