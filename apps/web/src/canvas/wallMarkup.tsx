import { renderToStaticMarkup } from 'react-dom/server';
import type { ImageSize } from '../app/exportImage';
import type { WallDoc } from '../doc/types';
import { WallSvg } from './WallSvg';

/**
 * The wall as a standalone SVG document, for the PNG export (OUT-6): the same component
 * the canvas draws, in its `clean` form (the wall, trim, wall features and gallery pieces,
 * with none of the editing marks), sized in pixels. Everything in it is a presentation
 * attribute (A-29), font family included, so it draws the same with no stylesheet.
 */
export function wallSvgMarkup(doc: WallDoc, size: ImageSize): string {
  return renderToStaticMarkup(
    <WallSvg doc={doc} mode="edit" clean viewBox={size.viewBox} width={size.width} height={size.height} pxPerUnit={size.detailScale} label={doc.name} />,
  );
}
