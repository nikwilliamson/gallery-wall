import { inchesRounded } from '@salon/geometry';
import { FrameView } from '../canvas/items/FrameView';
import { canvasTheme } from '../canvas/theme';
import { formatDocSize } from '../doc/display';
import { parseSizePair, type CatalogDrawing, type CatalogFrame } from '../doc/frameCatalog';

export interface CatalogEntry {
  readonly row: CatalogFrame;
  readonly drawing: CatalogDrawing;
}

const price = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

/** A frame as the planner draws it, at `scale` screen pixels to the inch. */
function Drawing({ entry, scale }: { entry: CatalogEntry; scale: number }) {
  const { row, drawing } = entry;
  if (!drawing.ok) {
    // Nothing to draw to scale: a dashed box the size of the art it holds, where that is known.
    const size = row.art ?? parseSizePair(row.sizeLabel) ?? { w: 8, h: 10 };
    return (
      <div
        data-part="placeholder"
        className="flex items-center justify-center border border-dashed border-muted-foreground/60 p-1 text-center text-[10px] leading-tight text-muted-foreground"
        style={{ width: Math.max(size.w * scale, 56), height: Math.max(size.h * scale, 40) }}
      >
        {drawing.reason}
      </div>
    );
  }
  const { item } = drawing;
  const pxPerUnit = scale / 16;
  return (
    <svg
      role="img"
      aria-label={`${row.product}, ${row.sizeLabel}`}
      width={item.rect.w * pxPerUnit}
      height={item.rect.h * pxPerUnit}
      viewBox={`0 0 ${item.rect.w} ${item.rect.h}`}
      className="overflow-visible"
    >
      <FrameView item={item} wallHeight={item.rect.h} theme={canvasTheme} pxPerUnit={pxPerUnit} />
    </svg>
  );
}

/** One row of the retailer list: its drawing, then what the list says about it. */
export function FrameTile({ entry, scale }: { entry: CatalogEntry; scale: number }) {
  const { row, drawing } = entry;
  const flags = drawing.ok ? drawing.flags : [];
  return (
    <figure
      data-testid="frame-tile"
      data-line={row.line}
      data-drawn={drawing.ok}
      data-flagged={flags.length > 0}
      className="flex min-w-28 flex-col items-start gap-1.5"
    >
      <Drawing entry={entry} scale={scale} />
      <figcaption className="max-w-44 text-xs leading-snug">
        <div className="font-medium">{row.sizeLabel === '' ? 'No size' : row.sizeLabel}</div>
        {row.frame !== null && (
          <div className="text-muted-foreground">
            {formatDocSize(inchesRounded(row.frame.w), inchesRounded(row.frame.h), 'imperial')} outside
          </div>
        )}
        <div className="text-muted-foreground">
          {row.price === null ? 'No price' : price(row.price)}
          {row.regPrice !== null && <s className="ml-1">{price(row.regPrice)}</s>}
        </div>
        <div className="text-muted-foreground">
          CSV line {row.line}
          {' · '}
          <a className="underline" href={row.url} target="_blank" rel="noreferrer">
            Retailer page
          </a>
        </div>
        {flags.map((flag) => (
          <div key={flag} data-part="flag" className="text-amber-700">
            ⚑ {flag}
          </div>
        ))}
        {row.matText !== '' && <div className="text-muted-foreground">Mat: {row.matText}</div>}
        {row.notes !== '' && <div className="text-muted-foreground italic">{row.notes}</div>}
      </figcaption>
    </figure>
  );
}
