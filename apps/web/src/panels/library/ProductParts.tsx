/**
 * What the product picker and the inspector's Product section draw the same way: the product
 * as a small framed picture, its price (with the sale forms), and a finish as a coloured disc.
 * One place, so a product reads alike wherever it is shown.
 */
import type { ComponentProps } from 'react';
import { resolveColor } from '../../doc/framing';
import { artTint } from '../../canvas/items/artTint';
import { canvasTheme } from '../../canvas/theme';
import { PieceThumb } from '../../ui/PieceThumb';

/** The picture's longer side. */
export const THUMB_LONG_PX = 30;

/**
 * A product's frame drawn small, in its frame and mat colours, `w` × `h` being its outside
 * proportions (any unit) turned the way it is shown. `artKey` picks the tint of the picture
 * (the product's key, so every place a product is drawn tints it alike).
 */
export function FrameThumb({ w, h, frameColor, matColor, artKey }: { w: number; h: number; frameColor: string; matColor: string | null; artKey: string }) {
  const scale = THUMB_LONG_PX / Math.max(w, h);
  const art = artTint(artKey, canvasTheme.artTints);
  return (
    <PieceThumb
      w={Math.max(4, Math.round(w * scale))}
      h={Math.max(4, Math.round(h * scale))}
      // No mat of its own: the picture comes right up to the frame.
      look={{ kind: 'frame', frame: resolveColor(frameColor), mat: matColor === null ? art : resolveColor(matColor), art }}
    />
  );
}

/** What a price says to a screen reader when it is from a listing shared with other finishes. */
export const SHARED_LISTING_HINT = 'From the shared listing';

/**
 * A price; on sale, what it was struck through, or a small Sale tag (`productPrices`). A
 * price taken from a listing shared with other finishes says so to assistive technology and
 * in its tooltip, and looks the same.
 */
export function Price({ now, was, sale = false, shared = false }: { now: string | null; was: string | null; sale?: boolean; shared?: boolean }) {
  return (
    <span data-part="price" title={shared ? SHARED_LISTING_HINT : undefined} className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {now === null ? (
        'No price'
      ) : (
        <>
          <span className={was === null && !sale ? undefined : 'text-foreground'}>{now}</span>
          {was !== null && (
            <>
              {' '}
              <span className="sr-only">was </span>
              <s>{was}</s>
            </>
          )}
          {sale && (
            <>
              {' '}
              <span data-part="sale" className="rounded-sm border px-1 align-[1px] text-[10px] leading-3 font-medium text-foreground">
                Sale
              </span>
            </>
          )}
          {shared && <span className="sr-only">, {SHARED_LISTING_HINT.toLowerCase()}</span>}
        </>
      )}
    </span>
  );
}

/** A finish as a disc in its frame colour: `size` is a Tailwind size class (`size-4`). */
export function FinishDisc({ color, className = 'size-4' }: { color: string; className?: string }) {
  return <span aria-hidden className={`block shrink-0 rounded-full ${className}`} style={{ background: resolveColor(color), boxShadow: 'inset 0 0 0 1px var(--thumb-edge)' }} />;
}

/**
 * One finish of a product as a pressable swatch: its disc in a ring that shows when it is the
 * one chosen (`aria-checked`), with a dot on its corner while it is already on the wall. The
 * caller gives the radio semantics, the name and what pressing does.
 */
export function FinishSwatch({ disc, onWall = false, ...button }: ComponentProps<'button'> & { disc: string; onWall?: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      className="relative flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] border-transparent outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-foreground"
      {...button}
    >
      <FinishDisc color={disc} />
      {onWall && <span aria-hidden data-part="on-wall" className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground ring-2 ring-background" />}
    </button>
  );
}
