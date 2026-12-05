/**
 * One copy of a piece's outline in its shadow: moved `dx` right and `dy` down, grown
 * outward by `grow` on every side (wall units), and filled at `opacity`.
 */
export interface ShadowLayer {
  readonly dx: number;
  readonly dy: number;
  readonly grow: number;
  readonly opacity: number;
}

/**
 * Colours and stroke sizes for the wall SVG. They are applied as presentation attributes
 * (fill=, stroke=, strokeWidth=), never CSS classes, so the same SVG serializes to PDF and
 * PNG unchanged (A-29). Lengths are in viewBox units (sixteenths of an inch on the wall),
 * except those named `…Px`: screen pixels, which the layers divide by the current scale so
 * hairlines, dashes and labels stay the same size on screen at every zoom.
 */
export interface CanvasTheme {
  /**
   * The room the wall stands in, on the canvas only: a wood floor from the wall's floor line
   * down, running `roomReach` wall-widths past the wall each way so it fills the pane at any
   * zoom, with a seam every `floorSeamSpacing` (wall units) drawn as a hairline. Full strength
   * at the wall, it fades out by `floorFadeDepth` (a fraction of the wall's height) below it.
   */
  readonly floorFill: string;
  readonly floorSeamStroke: string;
  readonly floorSeamOpacity: number;
  readonly floorSeamPx: number;
  readonly floorSeamSpacing: number;
  readonly roomReach: number;
  readonly floorFadeDepth: number;
  /** Where the wall meets the floor: a strip this deep (wall units) under it, `shadowColor` at this opacity fading to nothing. */
  readonly wallContactShadowDepth: number;
  readonly wallContactShadowOpacity: number;

  readonly wallStroke: string;
  readonly wallStrokeWidth: number;
  readonly trimFill: string;
  readonly trimStroke: string;
  readonly trimStrokeWidth: number;
  /** Wainscot panelling: a light wash over the wall colour, so the wall colour still reads. */
  readonly wainscotFill: string;
  readonly wainscotOpacity: number;
  readonly centerlineStroke: string;
  readonly centerlineStrokeWidth: number;
  readonly centerlineDash: string;
  readonly centerlineOpacity: number;
  /** Wall-space margin around the wall when no viewBox is given (print, thumbnails). */
  readonly defaultMargin: number;
  /** Screen pixels per viewBox unit assumed when the caller gives no scale. */
  readonly defaultPxPerUnit: number;

  /** Trim that counts as a keep-out gets a light diagonal hatch; trim that doesn't stays plain. */
  readonly keepOutHatchStroke: string;
  readonly keepOutHatchOpacity: number;
  readonly keepOutHatchSpacingPx: number;
  readonly keepOutHatchWidthPx: number;

  /** Fixtures are drawn subdued (FIX-3): greys, at reduced opacity. */
  readonly fixtureOpacity: number;
  readonly fixtureFill: string;
  readonly fixtureStroke: string;
  readonly fixtureStrokePx: number;
  /** Door and window casing, and the opening inside it. */
  readonly casingFill: string;
  readonly doorFill: string;
  readonly windowFill: string;
  /** Stairs: (the mass under the flight is hatched like a keep-clear area) the skirt board along it, the nosing marks and the rail. */
  readonly stairsSkirtFill: string;
  readonly stairsSkirtOpacity: number;
  readonly stairsNosingStrokePx: number;
  readonly stairsRailStroke: string;
  readonly stairsRailStrokePx: number;
  /** Folding doors: the hinge line between two panels, and the heavier line where two pairs meet. */
  readonly doorFoldStrokePx: number;
  readonly doorMeetingStrokePx: number;
  /** Faint recessed-panel outlines inside each folding panel, this far (wall units) in from its edges... */
  readonly doorPanelInset: number;
  readonly doorPanelInsetOpacity: number;
  readonly doorPanelInsetStrokePx: number;
  /** ...drawn only once the panel is at least this wide on screen, so they never turn to noise. */
  readonly doorPanelInsetMinPx: number;
  /** The clearance halo around each fixture. */
  readonly haloStroke: string;
  readonly haloOpacity: number;
  readonly haloStrokePx: number;
  readonly haloDashPx: readonly [number, number];
  readonly labelFill: string;
  readonly labelFontPx: number;
  readonly labelFontFamily: string;
  /** A fixture gets its label once its longer side is at least this big on screen. */
  readonly labelMinSizePx: number;

  readonly selectionStroke: string;
  readonly selectionStrokePx: number;
  /** The key object's outline: the selection colour, heavier. */
  readonly keyObjectStrokePx: number;
  /**
   * How far out from a selected object its outline runs, to the line's centre: a clear 2px
   * gap plus half the stroke, so the outline never merges with a dark frame. The handles sit
   * on this line. A heavier key-object outline keeps the same gap (`SelectionOutlines`).
   */
  readonly selectionOffsetPx: number;
  /** A selected group's one outline, around all its pieces: the selection colour, dashed. */
  readonly groupDashPx: readonly [number, number];
  /** The boundary of the group that is entered: the selection colour, faint. */
  readonly enteredStrokeOpacity: number;
  readonly enteredDashPx: readonly [number, number];
  /** How much of a piece outside the entered group still shows. */
  readonly outsideGroupOpacity: number;
  /** A resize handle: a small square on the selection outline. */
  readonly handlePx: number;
  readonly handleFill: string;
  /** The tag naming the standard size a piece being resized is at. */
  readonly sizeTagFill: string;
  readonly sizeTagText: string;
  /** The marquee: the selection colour, as a wash and a hairline. */
  readonly marqueeFillOpacity: number;
  readonly marqueeStrokePx: number;
  /** The box around a multi-selection being dragged, and its size and position readout. */
  readonly moveBoundsDashPx: readonly [number, number];
  readonly readoutFill: string;
  readonly readoutText: string;
  readonly readoutFontPx: number;
  /** Space between the box and the readout under it. */
  readonly readoutGapPx: number;
  /** The lock badge on a locked piece: a small disc with a padlock in it. */
  readonly lockBadgePx: number;
  readonly lockBadgeFill: string;
  readonly lockBadgeStroke: string;
  readonly lockGlyphFill: string;

  /** Hairlines between an item's parts (moulding, mat, opening) and around its outside. */
  readonly itemStroke: string;
  readonly itemStrokeOpacity: number;
  readonly itemStrokePx: number;
  /**
   * The soft shadow every gallery piece casts, on the canvas and in the PNG export: stacked
   * copies of the piece's outline in this colour, one per layer (`ItemShadow`), with no
   * filter. Lengths in wall units (sixteenths), so the drop is real at every zoom.
   */
  readonly shadowColor: string;
  readonly shadowLayers: readonly ShadowLayer[];
  /**
   * A frame's opening: a pale stand-in for the artwork (PRD: no photos in v1), one of these
   * picked per piece (`artTint`) so a cluster does not read as a row of identical boxes.
   * Each keeps `itemLabelFill` at 4.5:1 or better.
   */
  readonly artTints: readonly string[];
  /** A canvas's face, and the shadow gap inside a floater frame. */
  readonly canvasFill: string;
  readonly floaterGapFill: string;
  /** Mirror glass, with a faint diagonal glint so it does not read as a blank frame. */
  readonly glassFill: string;
  readonly glintStroke: string;
  readonly glintOpacity: number;
  readonly itemLabelFill: string;
  /** A TV: a near-black screen in a slightly lighter bezel, with one faint diagonal sheen line. */
  readonly tvScreenFill: string;
  readonly tvBezelFill: string;
  readonly tvSheenStroke: string;
  readonly tvSheenOpacity: number;
  /** The label on the screen, and the outline and caption of what is marked behind the TV. */
  readonly tvLabelFill: string;
  readonly tvMarkerStroke: string;
  readonly tvMarkerOpacity: number;
  readonly tvMarkerStrokePx: number;
  readonly tvMarkerDashPx: readonly [number, number];
  readonly tvCaptionFontPx: number;
  /** A sculpture or object: one flat neutral shape, cooler than a canvas so it does not read as a frame. */
  readonly objectFill: string;
  /** A shelf: a slim board, with a small darker mark under it at each bracket. */
  readonly shelfFill: string;
  readonly shelfBracketFill: string;
  /** A bracket mark's size, in wall units: how wide, and how far it hangs below the board. */
  readonly shelfBracketWidth: number;
  readonly shelfBracketDrop: number;

  /**
   * Collision outlines (A-8): red for an overlap, amber for too close. Colour is not the
   * only cue: the red outline is solid and the amber one dashed.
   */
  readonly collisionRed: string;
  readonly collisionAmber: string;
  readonly collisionStrokePx: number;
  readonly collisionAmberDashPx: readonly [number, number];

  /** The scale cue (WALL-6): one faint neutral, well under the contrast of any piece. */
  readonly scaleCueFill: string;
  readonly scaleCueStroke: string;
  readonly scaleCueStrokePx: number;
  readonly scaleCueOpacity: number;

  /**
   * Areas (`AreasLayer`): construction marks, quieter than any piece. A layout area is a
   * thin dashed outline in a warm grey over a barely-there wash; a keep-clear area is the
   * keep-out hatch (the `keepOutHatch…` tokens) inside a dashed outline in the cooler grey of
   * the trim. Each carries its name on a small label tab at its top-left corner, in the look
   * of the gap readouts. Amber is kept for a warning (a layout area that overlaps another);
   * a selected area's tab takes the selection blue. Only the outline (a wider invisible
   * band, `areaHitPx`) and the tab take the pointer.
   */
  readonly areaStroke: string;
  readonly areaFill: string;
  readonly areaFillOpacity: number;
  readonly clearAreaStroke: string;
  readonly areaStrokePx: number;
  readonly areaDashPx: readonly [number, number];
  readonly areaHitPx: number;
  readonly areaTabFill: string;
  readonly areaTabFillOpacity: number;
  readonly areaTabText: string;
  readonly clearAreaTabText: string;
  readonly areaTabFontPx: number;
  readonly areaTabPadPx: number;
  readonly areaTabRadiusPx: number;
  readonly areaTabStrokePx: number;
  /** Space between the tab and the outline: past the selection outline, so a selected area's outline does not cut through its tab. */
  readonly areaTabGapPx: number;

  /** The outline of a library piece being dragged onto the wall. */
  readonly ghostStroke: string;
  readonly ghostFill: string;
  readonly ghostFillOpacity: number;
  readonly ghostStrokePx: number;
  readonly ghostDashPx: readonly [number, number];

  /**
   * Smart guides (SNAP-1): the lines a dragged piece has snapped to. Their colour also
   * marks a gap that is exactly the standard gap.
   */
  readonly guideStroke: string;
  readonly guideStrokePx: number;
  /** How far a guide runs past the pieces it joins. */
  readonly guideOvershootPx: number;
  /** Gap readouts (SNAP-2): a dimension line with end ticks and a small label. */
  readonly dimensionStroke: string;
  readonly dimensionStrokePx: number;
  readonly dimensionTickPx: number;
  readonly dimensionFontPx: number;
  readonly dimensionLabelFill: string;
  readonly dimensionLabelText: string;
  readonly dimensionLabelStroke: string;
  /** Text on a label filled with the guide colour or the amber. */
  readonly dimensionMarkedText: string;
  /** A gap narrower than this on screen gets no readout: there is nothing to see. */
  readonly dimensionMinPx: number;
}

export const canvasTheme: CanvasTheme = {
  // A pale oak, so the floor sets the wall down without outweighing it.
  floorFill: '#d8c4a3',
  floorSeamStroke: '#b9a17c',
  floorSeamOpacity: 0.45,
  floorSeamPx: 1,
  // 24" in sixteenths.
  floorSeamSpacing: 384,
  roomReach: 40,
  floorFadeDepth: 0.55,
  // 3/8".
  wallContactShadowDepth: 6,
  wallContactShadowOpacity: 0.14,

  wallStroke: '#b9b4a8',
  wallStrokeWidth: 2,
  trimFill: '#ffffff',
  trimStroke: '#8b9098',
  trimStrokeWidth: 2,
  wainscotFill: '#ffffff',
  wainscotOpacity: 0.55,
  centerlineStroke: '#3d4148',
  centerlineStrokeWidth: 2,
  centerlineDash: '16 12',
  centerlineOpacity: 0.35,
  defaultMargin: 32,
  defaultPxPerUnit: 0.25,

  keepOutHatchStroke: '#6b7079',
  // Construction marks stay lighter than any piece.
  keepOutHatchOpacity: 0.2,
  keepOutHatchSpacingPx: 5,
  keepOutHatchWidthPx: 1,

  fixtureOpacity: 0.8,
  fixtureFill: '#dddbd5',
  fixtureStroke: '#8b9098',
  fixtureStrokePx: 1,
  casingFill: '#fbfaf8',
  doorFill: '#e6e2d9',
  windowFill: '#dfe5e8',
  stairsSkirtFill: '#cfc9bb',
  stairsSkirtOpacity: 0.7,
  stairsNosingStrokePx: 2,
  stairsRailStroke: '#6b7079',
  stairsRailStrokePx: 2,
  doorFoldStrokePx: 1,
  doorMeetingStrokePx: 2,
  doorPanelInset: 56,
  doorPanelInsetOpacity: 0.55,
  doorPanelInsetStrokePx: 1,
  doorPanelInsetMinPx: 24,
  haloStroke: '#3d4148',
  haloOpacity: 0.16,
  haloStrokePx: 1,
  haloDashPx: [3, 3],
  // Fixtures are drawn at 80%: this is still 4.5:1 against the wall and every fixture fill after that.
  labelFill: '#3d4148',
  labelFontPx: 11,
  labelFontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  labelMinSizePx: 14,

  selectionStroke: '#2447d6',
  selectionStrokePx: 1.5,
  keyObjectStrokePx: 2.5,
  // 2px clear, plus half of the 1.5px stroke.
  selectionOffsetPx: 2.75,
  groupDashPx: [6, 3],
  enteredStrokeOpacity: 0.45,
  enteredDashPx: [2, 3],
  outsideGroupOpacity: 0.5,
  handlePx: 8,
  handleFill: '#ffffff',
  sizeTagFill: '#ffffff',
  sizeTagText: '#1c3ab0',
  marqueeFillOpacity: 0.08,
  marqueeStrokePx: 1,
  moveBoundsDashPx: [4, 3],
  readoutFill: '#2447d6',
  readoutText: '#ffffff',
  readoutFontPx: 11,
  readoutGapPx: 8,
  lockBadgePx: 16,
  lockBadgeFill: '#ffffff',
  lockBadgeStroke: '#8b9098',
  lockGlyphFill: '#3d4148',

  itemStroke: '#1f2126',
  itemStrokeOpacity: 0.45,
  itemStrokePx: 0.75,
  shadowColor: '#000000',
  // Tight and darker near the piece, wide and faint further out: together a soft falloff.
  shadowLayers: [
    { dx: 0.5, dy: 1.5, grow: 0.5, opacity: 0.18 },
    { dx: 1, dy: 3.5, grow: 1.75, opacity: 0.055 },
    { dx: 1.5, dy: 6, grow: 3.25, opacity: 0.042 },
    { dx: 2, dy: 9.5, grow: 5.5, opacity: 0.03 },
  ],
  artTints: ['#d5dde6', '#e6dcc8', '#d7dfd0', '#e8d6cf'],
  canvasFill: '#e4e0d7',
  floaterGapFill: '#2a2a2a',
  glassFill: '#dfe6ea',
  glintStroke: '#ffffff',
  glintOpacity: 0.7,
  itemLabelFill: '#3d4148',
  tvScreenFill: '#17181b',
  tvBezelFill: '#3d4047',
  tvSheenStroke: '#ffffff',
  tvSheenOpacity: 0.07,
  tvLabelFill: '#c9ccd2',
  tvMarkerStroke: '#c9ccd2',
  tvMarkerOpacity: 0.75,
  tvMarkerStrokePx: 1,
  tvMarkerDashPx: [3, 2],
  tvCaptionFontPx: 9,
  objectFill: '#c8cdc9',
  shelfFill: '#b8a78d',
  shelfBracketFill: '#6e6354',
  shelfBracketWidth: 10,
  shelfBracketDrop: 28,

  collisionRed: '#dc2626',
  // Dark enough to stand 3:1 against a pale wall, which the lighter amber did not.
  collisionAmber: '#b45309',
  collisionStrokePx: 2,
  collisionAmberDashPx: [6, 3],

  scaleCueFill: '#8b9098',
  scaleCueStroke: '#3d4148',
  scaleCueStrokePx: 1,
  scaleCueOpacity: 0.38,

  // A warm grey for a layout area, the trim's cooler grey for a keep-clear one.
  areaStroke: '#8a8377',
  areaFill: '#8a8377',
  areaFillOpacity: 0.03,
  clearAreaStroke: '#7c8490',
  areaStrokePx: 1,
  areaDashPx: [5, 4],
  areaHitPx: 10,
  areaTabFill: '#ffffff',
  areaTabFillOpacity: 0.92,
  // Both 4.5:1 or better on the tab.
  areaTabText: '#5f5a51',
  clearAreaTabText: '#5b6069',
  areaTabFontPx: 10,
  areaTabPadPx: 5,
  areaTabRadiusPx: 3,
  areaTabStrokePx: 0.75,
  // Clear of a selected area's resize handles too: the selection outline runs 2.75px out and
  // the 8px handle there reaches 6.75px above the corner.
  areaTabGapPx: 7,

  ghostStroke: '#2447d6',
  ghostFill: '#2447d6',
  ghostFillOpacity: 0.08,
  ghostStrokePx: 1.5,
  ghostDashPx: [5, 4],

  guideStroke: '#db2777',
  guideStrokePx: 1,
  guideOvershootPx: 8,
  dimensionStroke: '#4b505a',
  dimensionStrokePx: 1,
  dimensionTickPx: 7,
  dimensionFontPx: 10,
  dimensionLabelFill: '#ffffff',
  dimensionLabelText: '#1f2126',
  dimensionLabelStroke: '#8b9098',
  dimensionMarkedText: '#ffffff',
  dimensionMinPx: 4,
};
