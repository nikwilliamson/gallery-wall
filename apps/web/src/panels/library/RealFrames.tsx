import { productPiece } from '../../doc/library';
import { useUiStore } from '../../store/useUiStore';
import { OrientationToggle } from './GalleryPieces';
import { ProductBrowser } from './ProductBrowser';
import { useLibraryDrag } from './useLibraryDrag';

/**
 * The library's "Real frames" tab: the retailers' frames, each size a chip that is clicked or
 * dragged onto the wall exactly as a standard size is, turned by the library's orientation
 * toggle, which sits in the browser's bar. `onOtherPieces` opens the library's other tab.
 */
export function RealFrames({ onOtherPieces }: { onOtherPieces: () => void }) {
  const orientation = useUiStore((s) => s.libraryOrientation);
  const { handlersFor } = useLibraryDrag(orientation);
  return (
    <ProductBrowser
      chipProps={(entry) => handlersFor(productPiece(entry))}
      idPrefix="library"
      toolbar={<OrientationToggle />}
      onOtherPieces={onOtherPieces}
    />
  );
}
