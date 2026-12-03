# Salon Capture — PRD

Dec 2, 2026 · Nik Williamson · Design notes: `docs/superpowers/specs/2026-12-02-ios-capture-app-design.md`

## Summary

Salon Capture is a companion iPhone app for Salon. It uses the camera and LiDAR to measure a wall and the frames that will hang on it, then hands the result to the Salon web app, where the planning happens.

The problem: Salon is exact once it has the numbers, but getting them means a tape measure, a notepad and a lot of typing. Every wall width, switch position, frame size and mat opening is entered by hand, and one wrong number puts a nail in the wrong place.

It starts on Nik's phone and with a few testers. The goal after that is the App Store.

This PRD reverses three decisions in `docs/PRD.md`: camera-based wall measuring was a non-goal, a photo of the wall as a backdrop was out of scope, and artwork images were deferred to v1.5.

## Goals, non-goals, success criteria

The bar: a person scans a wall with a door, a switch and a vent, scans eight frames, opens the result in Salon, and plans and hangs from it without re-measuring anything by hand.

**Goals**

- **Measured, not typed.** The wall, its features and every frame come from a scan.
- **Accuracy over speed.** Walking the wall and scanning closely is acceptable. A fast, loose scan is not.
- **Honest numbers.** Every measurement can be checked and corrected, and uncertain ones are marked.
- **Nothing leaves the phone unless the person sends it.**

**Non-goals for the first version**

- Arranging or planning on the phone.
- Loose artwork that is not in a frame.
- Scanning the back of a frame for hanging hardware.
- Whole rooms, or more than one wall per scan.
- Accounts, sync or a server.
- Android, or iPhones without LiDAR.

**Success criteria**

- Frame outer size, mat and opening: within 1/8" of a tape measure.
- Positions on the wall (frames, switches, windows): within 1/4".
- A wall and eight frames, from opening the app to a wall open in Salon: under 10 minutes.
- No measurement shown without a way to see how it was derived and change it.

## Core concepts

**Two scans, one pipeline.** Both scans find a flat surface with LiDAR, flatten the camera images onto it to make one straight-on, to-scale photo, detect shapes in that photo, and show them for review. A wall scan uses the wall. A frame scan uses the floor or table the frame lies on.

**Measured and assumed.** Each frame keeps two sets of numbers: what the scan measured, and the standard size it was taken to be. The measured values are never discarded.

**Outer size is sacred.** A frame's outer edge is always the measured value, because the plan and the nail positions depend on it. Standard sizes apply to the opening and the glass.

**Confidence.** Each measurement has a confidence level from how clearly its edges were seen.

**The export file.** One `.salon` file holds the wall, the frames and their photos.

| Captured | Becomes in Salon |
| --- | --- |
| Wall width and height | The wall |
| Baseboard, crown, chair rail | Wall trim |
| Doors and windows | Door and window fixtures |
| Switches, outlets, vents, thermostats | Small fixtures |
| Frames hanging on the wall | Frames marked "Already on the wall" |
| Frames scanned on their own | Entries in "Your artwork" |
| Artwork inside a frame | A photo shown in the frame |
| The flat wall photo | An optional backdrop |

## Functional requirements

### Scan wall

- One action, "Scan wall", starts the scan.
- The app first finds the wall's edges from a few steps back, then guides a close sweep at 2 to 3 feet, showing which parts of the wall are still uncovered.
- The scan captures the wall's width and height.
- It captures doors and windows with their size and position.
- It captures switches, outlets, vents and thermostats. In the first version the person taps each one on the flat photo. Automatic detection is the ideal and follows when it is good enough.
- It captures baseboard, crown and chair-rail heights, which the person confirms or types.
- It captures every frame already hanging: position, outer size, moulding width and colour, mat, opening, and a photo of the artwork.
- The person may enter one tape measurement, such as the wall width, and the scan rescales to match. This is optional.
- Where hung frames match standard sizes, the app uses them as known lengths to check and correct the scan's scale.

### Scan frame

- "Scan frame" captures frames that are not hung, lying face up on a floor or table.
- Several frames can be captured in one pass.
- For each frame it captures outer size, moulding width and colour, mat presence, colour and widths, opening size, and a photo of the artwork.
- Depth is typed by hand.
- Each frame gets a name the person can change.

### Standard sizes

- A reading very close to a standard size is assumed to be that size, without asking.
- The starting tolerance is 1/4" per dimension, tighter for a sharp scan.
- The measured value is shown beneath the assumed one, with one tap to use it instead.
- The mat opening and the nominal glass size are assumed. The outer edge never is.
- A reading that fits a known pairing of frame and opening is preferred over a match on one dimension.
- When two standards are close, the person's inch or metric setting decides.
- The standard sizes are the same list Salon uses.

### Artwork photos

- The photo is the crop inside the frame's opening.
- A wall scan gives a small photo. A frame scan gives a detailed one. The app offers a better photo for any frame captured only from the wall.
- Reflections on glass are reduced by combining shots from different angles in the sweep.
- When glare remains, the app says so and suggests moving.
- Photos are capped at 1,500 pixels on the long side.

### Review

- After a wall scan, the person sees the flat photo with a box over each detected thing, and can move, resize, relabel, delete or add.
- After a frame scan, the person confirms a card for each frame.
- Any number can be typed over.
- Low-confidence measurements are marked so the person knows which to check with a tape.

### Export

- The app produces one `.salon` file and opens the share sheet: AirDrop, Files, Messages, email.
- A file may hold a wall, frames, or both.
- The wall inside it is a wall document that today's Salon can already open. Everything the scan adds sits beside it in the file.

### In the web app

- **Import.** "Import" accepts a `.salon` file from the File menu or dragged onto the page. A file with a wall opens as a new wall. Frames in the file are added to "Your artwork".
- **Your artwork.** A section listing all of the person's frames, each showing its photo, name and sizes, and whether it is on the wall yet. A frame not on the wall can be placed from here.
- **Photos in frames.** A frame with a photo shows it in its opening, on the canvas and in the exported image.
- **Wall photo.** The flat wall photo can be shown behind the plan and turned off.
- **Shopping list.** Frames in "Your artwork" are owned and stay off the shopping list.

## UX and technical approach

**Capture app**

| Concern | Choice | Why |
| --- | --- | --- |
| Platform | Native Swift, its own Xcode project | A web page cannot reach LiDAR |
| Devices | iPhone Pro and iPad Pro with LiDAR | LiDAR supplies the scale |
| Scan method | Close sweep, images flattened onto the LiDAR plane | Room-scale scanning is off by inches; frames are too shallow for depth alone |
| Scale check | Standard-size frames as rulers, plus an optional typed measurement | Scanning alone drifts; a known length corrects it |
| Processing | All on the device | Home photos stay private; no server to run |
| Handoff | A `.salon` file through the share sheet | Carries photos; no account; builds on Salon's import |
| Units | Whole sixteenths of an inch, +y up | Matches Salon exactly |

**Web app**

| Concern | Choice | Why |
| --- | --- | --- |
| Photos | Stored in IndexedDB beside the walls | Local-first, as now |
| Your artwork | A collection that outlives any one wall | Frames are things a person owns, not part of a wall |
| Older walls | New fields are optional and added by a migration | Walls saved today keep opening |

Comparable products informed the scan method. magicplan's stand-back LiDAR scan averaged about 150 mm of error in one independent test, and its own guidance for exact dimensions is to pair a laser measure. IKEA Kreativ sends photos to a server and aims for a realistic picture, not measurement. Neither approach reaches the accuracy needed to place a nail.

## Phasing

Each phase has a gate. The first one decides whether the rest is worth building.

1. **Accuracy test.** A throwaway app that finds a wall plane, flattens a close sweep onto it, and reports measurements.
   - **Gate:** on a hand-measured wall, a hung frame's size is within 1/8" and the distance between two marked points is within 1/4". If it misses, try in order: a typed measurement, a printed reference sheet on the wall, a Bluetooth laser measure.
2. **Web import.** `.salon` import, "Your artwork", photos in frames, the wall backdrop.
   - **Gate:** a hand-made `.salon` file imports and every frame appears with its photo and on-wall status.
3. **Scan frame.** The closer, simpler scan, with standard sizes, photos, review and export.
   - **Gate:** eight real frames scanned and imported, all within 1/8".
4. **Scan wall.** The wall, trim, doors and windows, tapped fixtures, hung frames.
   - **Gate:** a real wall scanned, planned in Salon and hung, with nothing more than 1/4" off. Released to testers.
5. **App Store.** Automatic fixture detection, onboarding, privacy disclosures, wider device testing.

**Later:** hanging hardware from the back of a frame, loose artwork, a quick-send link for measurements only, Bluetooth laser support.

## Decisions

- **Role:** the phone captures and the web plans. No planning on the phone.
- **Scans:** two modes, a wall and individual frames.
- **Accuracy:** it comes first. A slow, close scan is acceptable.
- **Standard sizes:** assumed when very close. The outer edge is kept as measured.
- **Artwork photos:** in.
- **Tape-measure check:** optional, never required.
- **Fixture detection:** tapped to start, automatic when ready.
- **Handoff:** a file, not a link or a pairing code.
- **Your artwork:** one section for all of the person's frames, with on-wall indicators.
- **Audience:** Nik's phone and a few testers first, then the App Store.
- **Loose artwork and hanging hardware:** later.

## Open questions

- **Can a phone reach the accuracy targets?** Unproven. Phase 1 answers it.
- **Plain white walls.** Camera tracking drifts on surfaces with no texture, which is the common case.
- **White mats on white walls, and glare on glass.** Both hide the edges the scan depends on.
- **Does "Your artwork" span every saved wall?** Assumed yes. A frame on one wall would show as placed when another wall is open.
- **How is one frame matched across scans?** A frame scanned alone and later seen hanging in a wall scan should be one entry, not two.
