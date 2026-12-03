# Salon Frame Scanner (beta) — PRD

Dec 2, 2026 · Nik Williamson · Part of: `docs/PRD-capture.md` · Design notes: `docs/superpowers/specs/2026-12-02-ios-capture-app-design.md`

## Summary

The Frame Scanner beta is the first piece of Salon Capture to be built: an iPhone app that measures picture frames with the camera and LiDAR. You scan a frame where it is, lying on a floor or table or already hanging on a wall, and get its outer size, moulding, mat, opening and a photo of the artwork.

It is the smallest part of Salon Capture that is useful on its own, and it is the cheapest way to answer the question the whole project rests on: can a phone measure a frame to within 1/8"? A frame scan is taken from about 2 feet, one frame at a time, which makes it the easiest case. If it fails here, the wall scan will not work either.

The beta runs on Nik's phone and with a few testers, distributed through TestFlight. It measures frames only. Measuring the wall itself, recording where a frame hangs on it, and importing into the Salon web app come after.

## Goals, non-goals, success criteria

The bar: a tester scans eight of their own frames, and every measurement the app marks as confident is within 1/8" of their tape measure.

**Goals**

- **Measure a frame without a tape.** Outer size, moulding width, mat and opening.
- **Learn how accurate it is.** The beta records how far each scan was from the truth, so the answer is a number and not an impression.
- **Learn where it breaks.** Glare, white mats, dark frames on dark floors, ornate mouldings.
- **Scan a frame where it is.** Lying down or hanging, without taking it off the wall.
- **A scan that is quicker than measuring by hand.**

**Non-goals for the beta**

- Measuring the wall, or recording where on the wall a frame hangs. A hung frame is measured as a frame; its position is not captured.
- Importing into the Salon web app. The beta produces the file; the web side is a later PRD.
- Automatic fixture detection, trim, doors or windows.
- Loose artwork that is not in a frame.
- The back of a frame and its hanging hardware.
- Round, oval or irregular frames. Rectangles only.
- The App Store, onboarding polish, or support for iPhones without LiDAR.

**Success criteria**

- Outer size within 1/8" on at least 9 of 10 confident scans.
- Mat opening within 1/8" on at least 8 of 10 confident scans.
- The standard size is assumed correctly on at least 9 of 10 standard frames, and never assumed for a frame that is not standard.
- A frame goes from laid down to confirmed in under 30 seconds.
- The same accuracy for hung frames as for frames lying down.
- Results from at least 50 frames across at least 3 testers and 3 different phones, with at least 15 of them hanging.

## Core concepts

**One frame, one card.** Each scanned frame is a card with its photo, name and measurements. The list of cards is the app's home screen.

**Measured and assumed.** A frame keeps what the scan measured and the standard size it was taken to be. The measured values are never discarded.

**The outer edge is kept as measured.** Standard sizes apply to the opening and the glass, never the outer edge.

**Confidence.** Each measurement is marked confident or "check this", from how clearly its edges were seen.

**Checked against a tape.** A tester can enter the real, tape-measured value beside any scanned one. That pair is the beta's evidence.

**What is captured for each frame**

| Field | Source |
| --- | --- |
| Outer width and height | Scan |
| Moulding width | Scan |
| Moulding colour | Scan |
| Mat: present or not | Scan |
| Mat colour | Scan |
| Mat width, each side | Scan |
| Opening width and height | Scan |
| Standard size, if assumed | Derived |
| Artwork photo | Scan |
| Depth | Typed |
| Where it was scanned: lying down or hanging | Scan |
| Name | Typed, with a default |

## Functional requirements

### Scanning

- "Scan frame" opens the camera.
- The frame is either lying face up on a floor or table, or hanging on a wall. The app works out which from the surface it finds, and says when it has it.
- The person moves the phone across the frame at about 2 feet, from a few slightly different angles. The app shows the frame's outline as it locks on.
- A frame's face sits in front of the surface behind it, by its own depth when lying down and by its depth plus any lean when hanging. Sizes are measured at the frame's face, not at the floor or wall, because at 2 feet an inch of depth would make a frame read about 4% too large.
- A hung frame that leans forward at the top, as wire-hung frames do, is still measured correctly.
- The app tells the person when it has enough, and does not need a button press to finish.
- Several frames laid out together, or hanging near each other, can be captured in one pass, each becoming its own card.
- If the surface or the frame cannot be found, the app says why in plain words: too dark, too close, too much glare, frame not fully in view.

### Standard sizes

- A reading within 1/4" of a standard size on both dimensions is assumed to be that size, without asking.
- The measured value is shown beneath the assumed one, with one tap to use it instead.
- The opening and the nominal glass size are assumed. The outer edge is not.
- A reading that fits a known pairing of frame and opening (16 × 20 around 11 × 14) is preferred over a match on one dimension.
- When two standards are close, the person's inch or metric setting decides.
- The list of standard sizes matches Salon's.

### Artwork photo

- The photo is the crop inside the opening, straightened.
- Reflections on glass are reduced by combining shots from different angles during the scan.
- When glare remains, the app says so and suggests moving.
- Photos are capped at 1,500 pixels on the long side.

### Review

- After a scan, the person sees the frame's card and confirms it.
- The card shows the straightened photo of the whole frame with the detected edges drawn on it, so a wrong edge is obvious at a glance.
- The person can drag any edge to correct it, and the numbers update.
- Any number can be typed over.
- Measurements marked "check this" are visibly different from confident ones.
- A frame can be renamed, rescanned or deleted.

### Checking against a tape

- Each measurement has a place to enter the tape-measured value.
- The card shows the difference.
- A summary screen shows, across all checked frames, how many were within 1/16", 1/8", 1/4" and worse, for outer size and for opening.

### Export

- "Export" produces one `.salon` file through the share sheet: AirDrop, Files, Messages, email.
- The file holds every frame, its measured and assumed sizes, its confidence, its photo, and any tape-measured values entered.
- The file follows the format in the design notes, so the web app can import it later without the beta's files becoming obsolete.
- A second option exports the measurements as a spreadsheet (CSV), so the beta is useful before the web import exists.

### Feedback from testers

- A tester sends their export file to Nik. That is the whole feedback mechanism: no analytics, no server.
- The export says clearly that it contains photos of their artwork.
- A scan can be flagged "this went wrong" with a short note, and the flag travels in the export.

## UX and technical approach

```
┌─────────────────────────────┐   ┌─────────────────────────────┐
│ Frames (4)       [Export]   │   │ ‹ Walnut 16 × 20            │
│ ┌────┐ Walnut 16 × 20       │   │  ┌───────────────────────┐  │
│ │┌──┐│ mat 2½" · 11 × 14    │   │  │ ┌───────────────────┐ │  │
│ │└──┘│ ✓ confident          │   │  │ │                   │ │  │
│ └────┘                      │   │  │ │      artwork      │ │  │
│ ┌───┐  Black 8 × 10, no mat │   │  │ └───────────────────┘ │  │
│ │   │  ⚠ check opening      │   │  └───────────────────────┘  │
│ └───┘                       │   │  Outer   17 5/8 × 21 9/16   │
│                             │   │  Glass   16 × 20            │
│                             │   │    measured 15 15/16 × 20   │
│                             │   │  Opening 11 × 14            │
│      [ Scan frame ]         │   │  Tape    [ enter to check ] │
└─────────────────────────────┘   └─────────────────────────────┘
```

| Concern | Choice | Why |
| --- | --- | --- |
| Platform | Native Swift, its own Xcode project | A web page cannot reach LiDAR |
| Devices | iPhone Pro and iPad Pro with LiDAR. First test device: iPhone 17 Pro on iOS 27.2.1, built with Xcode 27.2 | LiDAR supplies the scale |
| Scan method | Find the surface with LiDAR, locate the frame's face in front of it from several camera angles, flatten the images onto that face, detect nested rectangles | A frame is too thin for depth alone to outline; the camera has the resolution; scale must come from the frame's face, not the surface behind |
| Processing | All on the device | Photos of people's homes stay private; no server |
| Storage | On the phone | No account |
| Units | Whole sixteenths of an inch | Matches Salon exactly |
| Distribution | TestFlight | A few testers, no App Store review of the product yet |
| Feedback | Testers send their export file | Nothing to build or host |

The app structure, the detection method, how confidence is computed and the minimum iOS version are left to the builder.

## Phasing

1. **Measure one frame.** Scan a single frame and show its outer size and opening, with tape check. No photo, no standard sizes, no export.
   - **Gate:** on Nik's phone, 10 frames of different sizes and finishes, 5 lying down and 5 hanging, outer size within 1/8" on 9 of them. If it misses, stop and rethink before building anything else.
2. **The full card.** Moulding, mat, standard sizes, artwork photo, glare handling, review with draggable edges.
   - **Gate:** the same 10 frames, opening within 1/8" on 8, standard size right on every standard frame.
3. **Many frames and export.** Several frames per pass, the list, the summary screen, `.salon` and CSV export.
   - **Gate:** 8 frames scanned and exported in under 5 minutes.
4. **Testers.** TestFlight build to a few people.
   - **Gate:** the success criteria above, from at least 50 frames.

## Decisions

- **Scope:** frames only, lying down or hanging. Measuring the wall, a frame's position on it, and the web import are later.
- **Audience:** Nik's phone and a few testers.
- **Standard sizes:** assumed when very close. The outer edge is kept as measured.
- **Artwork photos:** in.
- **Tape check:** in the beta as the way accuracy is measured. It is optional per frame.
- **Export:** the `.salon` file, plus a spreadsheet so the beta stands alone.
- **Feedback:** testers send their export. No analytics.
- **Shapes:** rectangles only.

## Open questions

- **Can a phone reach 1/8"?** Unproven. Phase 1 answers it.
- **Finding the frame's face.** Glass reflects LiDAR poorly, so depth readings on the glazing are unreliable. The face may have to be located from the moulding alone, or from how edges shift between camera angles.
- **Hung frames cannot be flipped or moved.** Depth still has to be typed, and a frame hung high or behind furniture may not be reachable at 2 feet.
- **Frames on a busy floor.** Wood grain, tile lines and rug patterns all contain straight edges that are not the frame. A plain sheet under the frame may be needed.
- **Glare on glass, and white mats in white frames.** Both hide the edges the scan depends on.
- **Deep or ornate mouldings.** The outer edge seen from above is not always the widest point.
- **Frames with no artwork in them.** An empty frame shows its backing board, or the floor through it.
- **How much does it vary by phone?** LiDAR hardware differs across iPhone generations.
