/**
 * The selected, pressed and segmented looks, written once. Everything that shows "this one is
 * on" takes its classes from here, so a restyle is a change to this file.
 */

/** A selected row in a list (Layers, wall features). */
export const SELECTED_ROW = 'bg-primary/10 font-medium text-foreground';

/** A button that stays pressed while its panel is open. */
export const PRESSED = 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary';

/**
 * The on-state of a segment in a `Segmented` group. `aria-checked` as well as `data-state`,
 * because a tooltip trigger overwrites the item's own `data-state`.
 */
export const SEGMENT_ON = 'data-[state=on]:bg-primary/10 data-[state=on]:text-primary aria-checked:bg-primary/10 aria-checked:text-primary';
