/**
 * The answers Fill the wall asks for, as the wizard and the inspector both offer them: one list
 * each, so the two always say the same thing.
 */
import type { FillLook, SizePreference } from '@salon/layout';
import type { FillDensity } from '../doc/toFillRequest';
import type { WallLayout } from '../doc/types';
import { LOOKS as ONBOARDING_LOOKS } from '../onboarding/looks';

export const SIZES: ReadonlyArray<{ value: SizePreference; text: string; about: string }> = [
  { value: 'smaller', text: 'Mostly smaller', about: 'Lots of frames, none tiny.' },
  { value: 'medium', text: 'Mostly medium', about: 'More frames, each a modest size.' },
  { value: 'larger', text: 'Mostly larger', about: 'Fewer frames, with a few big statement pieces.' },
];
/** The layouts, most regular first, each with the line shown under the track while it is chosen. */
export const LAYOUTS: ReadonlyArray<{ value: FillLook; text: string; about: string }> = [
  { value: 'grid', text: 'Grid', about: 'Tidy rows that line up across the wall, with sizes that repeat.' },
  { value: 'mixed', text: 'Mixed', about: 'Rows of different heights. Sizes change along each row, so columns do not line up.' },
  { value: 'organic', text: 'Organic', about: 'A salon hang. No rows across the wall: a few large frames with smaller ones gathered around them.' },
];
/**
 * The wall's five layouts, as the Look section offers them: Fill's three, then Row and Symmetric, which Arrange runs as
 * they are and Fill hangs as its nearest.
 */
export const WALL_LAYOUTS: ReadonlyArray<{ value: WallLayout; text: string; about: string }> = [
  ...LAYOUTS,
  { value: 'row', text: 'Row', about: 'One line across the wall. Fill hangs Row as one Mixed row, and Symmetric as Grid.' },
  { value: 'symmetric', text: 'Symmetric', about: 'Matching pairs mirrored either side of a center line. Fill hangs Row as one Mixed row, and Symmetric as Grid.' },
];
/** The choice that sets no style: the picker starts here, and every answer is the person's own. */
export const NO_STYLE = 'none';
/** The nine looks as cards (name, and the look's own line of what it is), then "No style". */
export const STYLES: ReadonlyArray<{ value: string; text: string; about: string }> = [
  ...ONBOARDING_LOOKS.map((look) => ({ value: look.id, text: look.name, about: look.signature })),
  { value: NO_STYLE, text: 'No style', about: 'Choose every answer yourself.' },
];
/** The least the frames hang apart, most open first (the help line adds the distance). There is no number of frames to give: the fill adds as many as fit. */
export const DENSITIES: ReadonlyArray<{ value: FillDensity; text: string; about: string }> = [
  { value: 'airy', text: 'Airy', about: 'Calm, with wall showing round every frame.' },
  { value: 'balanced', text: 'Balanced', about: 'Room to breathe between the frames.' },
  { value: 'packed', text: 'Packed', about: 'A tight hang that covers the most wall.' },
];
