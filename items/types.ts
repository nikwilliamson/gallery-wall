// Frame inventory schema. All lengths are inches, all prices USD.
// A Product is one retailer listing family (same name); Variants are its finish × size SKUs.
// Fields that are identical across every variant are hoisted to the Product.

export type RetailerId = 'cb2' | 'crate-and-barrel' | 'ikea' | 'pottery-barn' | 'target' | 'west-elm';

export type Dimensions = { width: number; height: number };
export type FrameDimensions = Dimensions & { depth?: number };

export type SizeClass = 'xs' | 'sm' | 'md' | 'lg';

/** The owner's colour families (CSV "Color family"). A frame sold in several colours lists each. */
export const COLOR_FAMILIES = [
  'Black', 'Blue', 'Bronze', 'Brown', 'Clear', 'Cream', 'Dark Wood', 'Gold', 'Gray', 'Green',
  'Light Wood', 'Medium Wood', 'Multicolor', 'Natural Fiber', 'Red', 'Silver', 'Stone', 'White',
] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];

/** The onboarding looks, by name (CSV "Signature" and "Works with"). */
export const LOOKS = [
  'Boho', 'Eclectic Salon', 'Industrial', 'Japandi', 'Mid-Century Modern', 'Minimal', 'Modern Farmhouse', 'Organic Modern', 'Traditional',
] as const;
export type Look = (typeof LOOKS)[number];
export type Shape = 'rectangle' | 'square' | 'round' | 'oval';

export type Mat = {
  /** Art the mat window is sized for; a round mat has diameter instead */
  art: Dimensions | { diameter: number };
  color?: string;
};

export type Price = {
  current: number | null;
  /** Present only when the item is marked down */
  regular?: number;
  /** Listing-level range when the per-size price wasn't captured */
  range?: { min: number; max: number };
};

export type IssueType =
  | 'blocked' // page couldn't be scraped at all
  | 'price-range-only' // only a min–max across sizes was visible
  | 'price-missing'
  | 'dimensions-missing'
  | 'site-data-error' // the retailer's own numbers look wrong
  | 'orientation' // retailer lists W/H swapped, or a landscape SKU
  | 'availability' // not selectable, in-store only, etc.
  | 'duplicate-listing'
  | 'info'; // descriptive (float frame, double-sided, ...)

export type Issue = { type: IssueType; note: string };

export type Variant = {
  /** Stable key: retailer SKU when the URL carries one, otherwise slug-based */
  id: string;
  /** Line of this variant in the source CSV, the header being line 1 */
  line: number;
  sku: string | null;
  url?: string;
  finish?: string;
  /** When the source row covered several finishes without splitting them */
  finishOptions?: string[];
  colorFamilies?: ColorFamily[];
  /** Looks this frame is a defining piece of */
  signature?: Look[];
  /** Looks this frame suits; every row has at least one */
  worksWith?: Look[];
  shape: Shape;
  size: {
    /** Nominal size as the retailer labels it, e.g. "8x10", "12½x12½", "3 round" */
    label: string | null;
    class: SizeClass | null;
  };
  /** Largest art the frame holds with no mat */
  art?: Dimensions | { diameter: number };
  /** Included mat(s); several entries means interchangeable mats */
  mats?: Mat[];
  /** The CSV's "Art size with included mat(s)" as written; absent when blank */
  matText?: string;
  /** Visible window of the included mat */
  matOpening?: Dimensions;
  /** Outside dimensions */
  frame?: Partial<FrameDimensions>;
  price: Price;
  issues?: Issue[];
};

export type Product = {
  id: string;
  retailer: RetailerId;
  name: string;
  url?: string;
  finish?: string;
  colorFamilies?: ColorFamily[];
  signature?: Look[];
  worksWith?: Look[];
  variants: Variant[];
};

export type Retailer = { name: string; domain: string };

export type FrameInventory = {
  schemaVersion: 2;
  generatedAt: string;
  source: string;
  units: { length: 'in'; currency: 'USD' };
  retailers: Record<RetailerId, Retailer>;
  counts: { products: number; variants: number; byRetailer: Record<RetailerId, { products: number; variants: number }> };
  products: Product[];
};

export const WALL_OBJECT_CATEGORIES = ['mirror', 'plate', 'basket', 'wall-sculpture', 'lighting', 'clock', 'textile', 'plant', 'sign', 'found-object', 'surface-object'] as const;
export type WallObjectCategory = (typeof WALL_OBJECT_CATEGORIES)[number];
export const WALL_OBJECT_SHAPES = ['rect', 'circle', 'ellipse', 'radial', 'freeform', 'capsule', 'arch', 'triangle'] as const;
export type WallObjectShape = (typeof WALL_OBJECT_SHAPES)[number];
export const WALL_OBJECT_PLACEMENTS = ['wall', 'surface', 'rod'] as const;
export type WallObjectPlacement = (typeof WALL_OBJECT_PLACEMENTS)[number];
/** The onboarding looks by id (apps/web/src/onboarding/looks.ts LookId). */
export const WALL_OBJECT_LOOK_IDS = ['mid-century-modern', 'minimal', 'japandi', 'organic-modern', 'eclectic-salon', 'industrial', 'boho', 'traditional-grandmillennial', 'modern-farmhouse'] as const;
export type WallObjectLookId = (typeof WALL_OBJECT_LOOK_IDS)[number];
export type WallObjectPower = 'plugin' | 'hardwired' | 'plugin-or-hardwired' | 'plugin-optional';
export type WallObject = {
  id: string;
  name: string;
  category: WallObjectCategory;
  shape: WallObjectShape;
  sizeInches: { w: number; h: number; d: number };
  placement: WallObjectPlacement;
  colorFamilies: ColorFamily[]; // 1-2, main first
  signature: WallObjectLookId[]; // 0-1
  worksWith: WallObjectLookId[]; // may be empty
  innerDiameterInches?: number;
  power?: WallObjectPower;
  pair?: true;
  attachesTo?: 'frame';
  trailing?: true;
  acceptsSurfaceObjects?: true;
  acceptsHungItems?: true;
  notes?: string;
};
export type WallObjectInventory = { version: 2; units: 'inches'; notes: string; categories: WallObjectCategory[]; items: WallObject[] };
