# Frame Scanner: detection and measurement method

Status as of 2 December 2026 (evening). Describes the "Scan a frame" mode of the Frame Scanner beta
(`ios/FrameScanner/`), which measures one hanging picture frame at a time. The whole-wall sweep
shares the wall model and LiDAR shape finder described here but is less accurate and is not the
subject of this document.

## 1. Problem

Given an iPhone held 2½ to 4 feet from a wall, report for the frame at the centre of the view:

- its outer width and height, edge to edge at the front of the moulding;
- the width and height of its mat opening, if it has one.

The target is ⅛ inch (3.2 mm) against a tape measure, with no manual corner marking and no
reference object in the scene.

A frame is not flat. Its measurable edges sit on different planes: the front of the moulding
(typically 20 to 25 mm off the wall), the mat behind the glass (roughly 10 to 15 mm off the wall),
and the wall itself, which carries the frame's shadow. A camera sees all of these projected into
one picture, and an edge measured on the wrong plane is scaled wrongly. At a viewing distance `D`,
placing an edge on a plane that is `δ` too far away inflates its measured size by `δ / D`: 10 mm at
0.8 m is 1.25%, or ¼ inch on a 20 inch frame. Most of the method exists to manage that.

## 2. Inputs

All from one ARKit world-tracking session with scene depth:

| Input | Detail |
|---|---|
| Camera picture | 1920 × 1440, greyscale used |
| Camera pose | 4 × 4 transform per frame, from ARKit's visual-inertial tracking |
| Camera intrinsics | `fx, fy, cx, cy` per frame; `fx` moves between about 1346 and 1409 with focus |
| LiDAR depth | 256 × 192, metres along the optical axis, with a 0 to 2 confidence per pixel |
| Lens calibration | Radial distortion table read once through AVFoundation (section 6) |

A detection pass runs about four times a second. Each pass uses the camera picture taken with it.

## 3. Wall model (LiDAR)

1. **Basis.** The first usable depth reading fixes a wall coordinate system: an origin, a
   horizontal axis `u`, a vertical axis `v` and a normal `n`, from a RANSAC plane fit with the
   normal forced horizontal. The scan must start roughly square-on.
2. **Height map.** Depth pixels with confidence 2 and range under 2 m are projected into the basis
   and accumulated into a grid of 3 mm cells, each holding a weighted mean distance from the
   reference plane. Weights fall off as `1 / max(z², 0.09)`.
3. **Short memory.** Only about the last 1.5 seconds of readings are kept. ARKit's pose drifts by
   inches on a plain wall, and a longer memory smears every edge. Short windows make each pass
   internally consistent.
4. **Wall level.** A plane is fitted to the dominant low mode of the height histogram, then a
   coarse "ground" surface is estimated by a morphological opening (radius 0.75 m) and blur, so
   that gentle unevenness in the wall is not read as height. `height(i, j)` is a cell's distance
   above this surface.

LiDAR is trusted for the wall's distance and orientation. It is not trusted for edges or for the
depth of a frame: on a ¾ inch deep frame it reads the front at about ½ inch, because a moulding
10 to 20 mm wide spans only two to four depth pixels and the glass reads as lying near the wall.

## 4. Finding the frame (camera first)

The aim point is where the optical axis meets the wall. Each pass:

1. **Rectify.** The camera picture is resampled onto a plane 15 mm in front of the wall, as a
   600 × 600 grid at 2 mm per sample centred on the aim point (a 1.2 m square). In this picture
   a level frame's sides are vertical and horizontal lines.
2. **Edges.** After a 3 × 3 box blur, horizontal and vertical brightness differences are taken.
   A sample is an edge if its difference exceeds `max(4, 3 × median)`. Edges are kept separately
   by sign (dark to light, light to dark), with one sample of sideways tolerance.
3. **Candidate lines.** Columns and rows are ranked by how much edge they contain. The best 16 on
   each side of the aim point (left, right, below, above) are kept.
4. **Candidate rectangles.** Every combination of one left, right, bottom and top line is scored
   by its *support*: for each side, the share of its length that is edge of one consistent sign;
   the rectangle's support is the smallest of the four. Rectangles with support of at least 0.8,
   both sides at least 9 cm and aspect ratio at most 4 are kept. Running sums make each score
   constant-time.
5. **Outer edge versus inner edge versus shadow.** A moulding produces two nested rectangles (its
   outer edge and its inner lip) and a shadow can produce a third just outside. A rectangle is
   discarded if another kept rectangle encloses it within 30 mm on every side, unless the outer
   one's differing sides are faint (mean edge strength under 0.2 of the inner one's). This keeps
   the moulding's outer edge over its inner lip, and rejects a soft shadow outside a sharp edge.
6. **LiDAR confirmation.** Remaining rectangles are tried smallest first. For each side, the median
   LiDAR height in a band 0 to 30 mm inside the edge is compared with a band 12 to 40 mm outside.
   A side "steps up" if the inside is at least 3 mm higher and the outside is within 5 mm of wall
   level. The first rectangle with three or more such sides is accepted. This rejects rectangles
   drawn by the artwork or the mat opening, whose surroundings are not wall.
7. **Depth of the front.** The frame's front height `f` is taken as the 90th percentile of LiDAR
   heights in the inside bands minus the median outside, clamped to 4 to 60 mm. The rectangle is
   then moved from the 15 mm plane to the plane at height `f` by scaling about the point on the
   wall below the camera by `(H − f) / (H − 0.015)`, where `H` is the camera's height off the wall.

If the camera finds nothing, the older LiDAR-only finder is the fallback: the height map is cut at
six heights (3 to 27 mm), connected raised regions are fitted with rectangles, and one is accepted
if its rim is raised and it has bare wall on every side.

## 5. Refining the edges

The accepted rectangle is good to a few millimetres. Each side is then refined in the full
resolution picture:

1. Points are placed along the side on the plane at height `f` and projected into the picture.
2. At each point the strongest brightness edge within ±6 mm across the side is located.
3. A straight line is fitted through those edge points, allowed to tilt by about 2 degrees.
4. A side is accepted only if it moved by less than 8 mm; otherwise the unrefined position stands.

The outer size for the pass is the distance between opposite refined sides.

## 6. Camera model

A point `(x, y, z)` in camera coordinates is placed in the picture at

```
r  = sqrt((fx·x/z)² + (fy·y/z)²)
m  = g · (1 + L(r, fx))
px = cx + fx·(x/z)·m
py = cy + fy·(y/z)·m
```

- **`L(r, fx)`** is the lens's radial stretch from the phone's own calibration
  (`AVCameraCalibrationData.inverseLensDistortionLookupTable`, 42 values from the picture's centre
  to its corner). It rises from 0 at the centre to about +2.1% at half radius. ARKit's pictures
  are not corrected for it, and its intrinsics do not include it. The table changes with focus,
  so two tables (read at `fx` = 1349 and 1409) are interpolated by the frame's reported `fx`.
  A frame filling a third of the picture has its outer edges stretched about 1.4% and its mat
  opening about 0.3%, which is why outer sizes read worse than openings before this was added.
- **`g` = 1.015** is an empirical scale factor fitted on three taped frames. It is still applied
  per pass and to the mat opening. For the outer size it is undone and replaced by the depth
  allowance in section 8.1, because the error it was absorbing shrinks with distance, which a
  fixed percentage cannot do.

## 7. Mat opening

A flat picture of the accepted rectangle is built at the front plane. Apple's rectangle detector
(`VNDetectRectanglesRequest`) proposes quadrilaterals inside it; the one best centred and
proportioned as an opening is chosen, its sides are refined as in section 5, and its size is
computed on the mat's plane. The mat's height is taken from LiDAR readings inside the frame, or
0.6 `f` when those are unavailable.

## 8. Combining passes

- Each pass's rectangle is matched to a tracked frame by position and size (within 3 cm or 4%).
  Pose slip between passes is estimated as the median displacement of matched rectangles and
  applied to everything tracked.
- Once three passes exist, the reported outer and opening sizes are the medians over passes.
- A scan runs in three steps, at about 2½, 3¼ and 4 feet. A step starts counting once the phone
  has stayed inside its distance band for one second, takes twelve measurements, is measured
  independently, and is recorded as its own scan. The opening shown is the middle value of the
  three steps. The outer size comes from the rail fit below, with the steps' middle value as the
  fallback.

### 8.1 Outer size: the rail fit

The per-pass finder chooses among parallel lines at each side (the outer edge, the moulding's
inner lip, the frame's side, its shadow) and does not always choose the same one. Repeat scans of
one frame differed by up to 0.77 inch. The rail fit removes that choice from any single picture.

1. **Cuts.** At every pass, brightness is sampled along one line across the frame horizontally and
   one vertically, on the wall's plane, at 0.3 mm spacing, averaged over 40 rows along the edge.
2. **Edges.** Each cut is smoothed and differentiated. Local maxima of the gradient's magnitude
   within 135 mm of each end, above 2.5 times the median, are edges, located to sub-sample
   precision.
3. **Pairs.** Every left edge is paired with every right edge. A pair votes for its apparent width
   with weight equal to the weaker edge's strength. Polarity is ignored, because light from one
   side makes the two sides of a frame opposite in sign.
4. **Stacking over views.** An edge pair at height `d` off the wall, seen from height `H`, appears
   on the wall plane with width `W' = w·H / (H − d)`. Each cut's votes are resampled to true
   width `w` using `d = f + 17 mm`, where `f` is LiDAR's front height, and averaged over all cuts
   from all three steps. Pairs on the frame's front line up and reinforce; pairs at other depths
   smear.
5. **Choice.** Among peaks no more than 0.8 inch above the per-pass estimate, the widest with at
   least 0.2 of the strongest peak's score is the outer size.

The 17 mm allowance was fitted on four frames. It stands for LiDAR reading the front about 8 mm
too near the wall plus what behaves like a constant bias of roughly 10 mm in camera-to-wall
distance; the second part is inferred from the fit, not measured directly.

## 9. Measured performance

One phone (iPhone 17 Pro), one wall, four frames, tape measured to the nearest ⅛ or 1/16 inch,
each scanned twice with the three-step procedure. "Per-pass" is what the phone showed at the
time. "Rail fit" is from replaying those recordings; it had not yet run on the phone when this
was written.

| Frame | Tape outer | Per-pass, round 1 / round 2 | Rail fit, round 1 / round 2 |
|---|---|---|---|
| White, matted | 20.125 × 16.125 | 20.23 × 16.24 / 20.24 × 15.58 | 20.13 × 16.20 / 20.13 × 16.21 |
| Silver, no mat | 16.125 × 20.125 | 16.13 × 20.09 / 16.36 × 20.22 | 15.85 × 20.02 / 15.94 × 19.97 |
| Black, matted | 18.375 × 14.375 | 18.49 × 14.42 / 18.16 × 14.46 | 18.25 × 14.35 / 18.26 × 14.37 |
| Fourth, matted | 23 × 28 | 22.64 × 28.10 / 23.41 × 28.60 | 22.99 × 27.98 / 23.12 × 28.13 |

- **Repeatability.** With the rail fit the two rounds agree within 0.15 inch on every number.
- **Accuracy.** 13 of 16 outer numbers are within about ⅛ inch. The silver frame's width reads
  0.19 to 0.28 short in both rounds, and its height 0.16 short in round 2; the cause is not
  established (a bevel inside its outer edge is suspected).
- **Openings** (per-pass, on the phone): white 9.51 × 7.50 and 9.51 × 7.54 against 9.5 × 7.5;
  black 9.52 × 7.49 and 9.57 × 7.57 against 9.5 × 7.5; fourth 14.99 × 18.99 and 15.07 × 19.04
  against 15 × 19; silver's inner edge 14.67 × 18.68 and 14.77 × 18.79 against 14.56 × 18.56.

## 10. Known limitations

1. **Validation.** The depth allowance, the scale factor and the rail fit's thresholds were tuned
   on these four frames. No frame outside that set has been measured. The lens table is from one
   phone.
2. **On-phone confirmation.** The rail fit has been verified by replay only.
3. **Silver frame width.** Consistently about ¼ inch short.
4. **Opening selection.** The moulding's inner lip is sometimes returned as the opening, and an
   unmatted frame's inner edge reads 0.1 to 0.2 over.
5. **Distance.** At 4 feet the per-pass finder often finds nothing on the white and black frames;
   beyond about 4½ feet LiDAR cannot confirm a frame at all.
6. **Lighting and glare.** Edge finding has no glare rejection.
7. **Level frames only.** The finder and the cuts assume sides are horizontal and vertical.
8. **Per-pair depth.** Fitting each edge pair's own depth from how its width changes with distance
   was tried as a way to reject shadows. The estimates were too noisy (±4 to 8 mm) and it is not
   used.
9. **Moulding versus mat.** The scan measures the outer size and the opening, not where moulding
   ends and mat begins. The person says whether there is a mat and may type the moulding width.

## 11. Export to Salon

"Export, Send frames to Salon" writes one JSON file, read by `apps/web/src/doc/scanImport.ts`:

```json
{ "format": "salon-scan", "version": 1, "createdAt": "…",
  "frames": [ { "label": "Black", "kind": "frame", "outer": { "w": 18.26, "h": 14.37 },
                "opening": { "w": 9.52, "h": 7.49 }, "depth": 0.5,
                "matted": true, "moulding": 0.375, "scannedAt": "…" } ] }
```

Sizes are inches. `opening`, `depth`, `matted` and `moulding` are optional; `kind` is `frame` or
`tv`. `depth` is LiDAR's reading, about a third low. Scans switched off with "Send to Salon" are
left out. In Salon, File, Import JSON… adds the frames to the open wall as owned pieces in one
undo step, rounded to the nearest sixteenth. Where `matted` is absent, a strip of 1¾ inch or less
between outer edge and opening is read as moulding with no mat; under a mat with no `moulding`,
1 inch is assumed.
