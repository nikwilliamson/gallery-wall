/**
 * The selected, pressed and segmented looks, written once. Everything that shows "this one is
 * on" takes its classes from here, so a restyle is a change to this file.
 */

/** A selected row in a list (a product's sizes and finishes). */
export const SELECTED_ROW = 'bg-primary/10 font-medium text-foreground';

/** A selected card in a list: the wall feature that is selected. Blue, like every selection. */
export const SELECTED_CARD = 'border-primary/50 bg-primary/5';

/**
 * A chosen option among bordered choices (a starting point, a layout mode): white with an
 * ink border 1.5px heavy (the half pixel is a ring, so the content does not shift). Not
 * blue: blue is for selection and focus. Unchosen options keep `border-input` on no fill.
 */
export const CHOSEN = 'border-foreground bg-popover ring-[0.5px] ring-foreground';

/**
 * A button marked `data-last="true"`: the choice that was used last (the layout mode last
 * arranged with), in the `CHOSEN` look. The ink border and ring give way to the button's
 * focus ring while it has keyboard focus: they would otherwise win over it, coming later.
 */
export const LAST_USED =
  'data-[last=true]:bg-popover data-[last=true]:not-focus-visible:border-foreground data-[last=true]:not-focus-visible:ring-[0.5px] data-[last=true]:not-focus-visible:ring-foreground';

/** A button that stays pressed while its panel is open. */
export const PRESSED = 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary';

/**
 * The on-state of a segment in a `Segmented` group: a raised white thumb on the track.
 * `aria-checked` as well as `data-state`, because a tooltip trigger overwrites the item's
 * own `data-state`.
 */
export const SEGMENT_ON =
  'data-[state=on]:bg-popover data-[state=on]:text-foreground data-[state=on]:shadow-xs aria-checked:bg-popover aria-checked:text-foreground aria-checked:shadow-xs aria-pressed:bg-popover aria-pressed:text-foreground aria-pressed:shadow-xs';

/**
 * A `Segmented` set on a white canvas chip in place of the track (the scale cue): a white
 * thumb would not show on white, so the segment that is on is the sunken one instead.
 */
export const CHIP_SEGMENTS = 'h-auto border bg-background shadow-xs';
export const CHIP_SEGMENT_ON = 'aria-checked:bg-muted aria-checked:shadow-none data-[state=on]:bg-muted data-[state=on]:shadow-none';
