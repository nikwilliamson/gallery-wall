import data from './looks.json';

/** Layout strategy a look arranges with. `anchor`, `linear` and `ledge` have no layout mode yet. */
export type LookLayout = 'anchor' | 'grid' | 'linear' | 'salon' | 'symmetric' | 'ledge';

/** The nine looks' ids, as in `looks.json`. */
export type LookId = 'mid-century-modern' | 'minimal' | 'japandi' | 'organic-modern' | 'eclectic-salon' | 'industrial' | 'boho' | 'traditional-grandmillennial' | 'modern-farmhouse';

export interface Look {
  id: LookId;
  name: string;
  layout: LookLayout;
  /** Qualifier on the layout, e.g. Boho's "loose" salon. */
  layoutNote?: string;
  frames: string;
  mat: string;
  /** Spacing between frames, in inches. */
  gapInches: { min: number; max: number };
  /**
   * When true, frames may overlap: the ledge layout layers them front to back,
   * so `gapInches` is how far each frame is offset from the one behind it,
   * not a minimum clear space.
   */
  overlap?: boolean;
  signature: string;
}

/** The nine onboarding looks, most to least likely to be picked (a 3×3 picker). */
export const LOOKS = data.looks as Look[];

export const DEFAULT_LOOK_ID: string = data.defaultLookId;
