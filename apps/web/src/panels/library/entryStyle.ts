/**
 * What every entry in the library that hands out a piece has in common, whether a size tile,
 * a named piece's row or a product's size chip: it can be pressed and dragged, and shows
 * keyboard focus inside its own edge.
 * `touch-pan-y`: a vertical swipe still scrolls the library; a sideways one (towards the wall) drags.
 */
export const ENTRY = 'touch-pan-y select-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset';
