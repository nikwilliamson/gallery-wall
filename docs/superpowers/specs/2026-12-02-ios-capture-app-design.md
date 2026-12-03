# Salon Capture: a companion iOS app

Design, 2 December 2026. Status: approved in conversation; the product requirements are in `docs/PRD-capture.md`. Nothing is built.

Items marked **(decided)** came from Nik in conversation. Items marked **(proposal)** are calls made while writing this up and are open to correction.

## 1. Intent

Salon plans a gallery wall to scale, but everything it knows has to be measured with a tape and typed in: the wall, its doors and switches, and every frame. That is the slowest and most error-prone part of using it.

Salon Capture is an iPhone app that does the measuring. The person scans a wall and their frames with the camera and LiDAR, checks the result, and sends it to the Salon web app, where planning happens as it does today.

## 2. Goals, non-goals, anti-goals

**Goals**

- **Scan a wall (decided).** One action, "Scan wall", captures the wall's size, its doors, windows, switches, outlets and vents, and any frames already hanging, each with outer size, mat and opening.
- **Scan frames on their own (decided).** Frames that are not hung can be scanned individually.
- **Accuracy first (decided).** A slower scan is acceptable if it is more accurate. Walking the wall and scanning everything closely is fine.
- **Assume standard sizes (decided).** A reading very close to a standard frame size is taken to be that size.
- **Export to the web app (decided).** The scan leaves the phone as something the Salon web app can import.
- **Capture the artwork (decided).** Each frame carries a photo of what is in it.
- **Start small, end in the App Store (decided).** First Nik's own phone and a few testers, with the App Store as the eventual goal.

**Non-goals for a first version**

- **Planning on the phone.** No arranging, no layout engine. The phone captures; the web plans.
- **Loose, unframed artwork (decided).** A print in a tube has an image and a size but no frame. Left out for now.
- **Hanging hardware.** Scanning the back of a frame for the wire or sawtooth position. Valuable for the nail guide, and deferred.
- **Whole rooms.** One wall at a time, matching Salon.
- **Accounts, sync or a server.**
- **Android, or iPhones without LiDAR.**

**Anti-goals: these would make it a failure even if it works**

- **Numbers that look precise and are not.** A wrong measurement shown confidently is worse than a tape measure. Every number must be reviewable, and uncertain ones must say so.
- **Photos of someone's home leaving the device without them choosing to send them.**
- **A scan that takes longer than measuring by hand.**

## 3. Constraints

- **Native Swift.** A web page cannot reach LiDAR. The app is a separate Xcode project, not part of the pnpm workspace.
- **LiDAR devices only.** iPhone Pro and iPad Pro models.
- **Salon stores lengths as whole sixteenths of an inch**, with rectangles given by their left and bottom corner and +y pointing up (`apps/web/src/doc/types.ts`). The export must use the same units and orientation.
- **Salon is local-first with no account** (`README.md`). The handoff must not require one.
- **The PRD lists "AR or camera-based wall measuring" as a v1 non-goal** (`docs/PRD.md`, line 26). Building this means amending the PRD.

## 4. Approaches

### 4.1 How to capture accurately

Research on comparable products (sources in section 9) found that neither gets measurement-grade results from scanning alone.

| Approach | How it works | Accuracy found | Verdict |
|---|---|---|---|
| **Stand-back room scan** (magicplan, Apple RoomPlan) | Stand in one spot, sweep the room, LiDAR finds walls and openings | About 150 mm average error in one independent test; 3 cm to several inches in developer reports | Too coarse for hanging frames |
| **Cloud photo reconstruction** (IKEA Kreativ) | Panoramic photos sent to a server that builds a 3D replica | No published figures; built for a realistic picture, not measurement | Needs a server and sends home photos off the device |
| **Close sweep with a known-length anchor** | Walk the wall at 2 to 3 feet; flatten the camera image onto the LiDAR wall plane; correct scale against one real measurement | Unproven; see section 7 | **Chosen** |

The close sweep is chosen because it matches the accuracy goal, keeps everything on the device, and borrows the one thing magicplan does to reach exact dimensions: anchoring the scan to a real measurement.

### 4.2 How to get the scan to the web app

| Approach | For | Against |
|---|---|---|
| **A. A file** shared by AirDrop, Files, Messages or email | Carries photos; no server; builds on Salon's existing JSON import | Two manual steps |
| **B. A link** with the scan packed into the URL | Smoothest; AirDrop to a Mac opens Salon directly | Cannot carry photos |
| **C. A pairing code** through a relay service | Most polished; any pair of devices | Needs a server; home scans pass through it |

**A is chosen (decided).** Photos are a large part of the value, and a file keeps them under the person's control. B could be added later as a quick send for measurements only.

## 5. The design

### 5.1 The scan pipeline (proposal)

Both scan modes use the same four steps on different surfaces.

1. **Find the plane.** LiDAR and ARKit locate the surface: the wall, or the floor or table a frame is lying on.
2. **Flatten.** Camera frames from the sweep are projected onto that plane and merged into one straight-on image where each pixel is a known length.
3. **Detect.** Shapes are found in the flat image.
4. **Review.** The person sees each detected thing as a box over the photo and can move, resize, relabel, delete or add.

The flat image is used because a frame sits about an inch off the wall, too shallow for LiDAR depth to outline. The camera has the resolution; LiDAR supplies the scale.

### 5.2 Scan wall

**What the person does**

1. Taps "Scan wall" and stands back briefly so the app finds the wall's four edges.
2. Walks along the wall at 2 to 3 feet, sweeping it in bands, with on-screen coverage showing what is still missing.
3. Optionally enters one known measurement, by default the wall's width, taken with a tape. The scan rescales to match. Nik is indifferent to this step, so it is offered and never required; the accuracy test in section 7 decides whether the targets can be met without it. **(proposal)**
4. Reviews the result and taps Done.

**What is captured**

| Thing | How | Maps to in Salon |
|---|---|---|
| Wall width and height | Plane edges, corrected by the anchor | `wall.width`, `heightLeft`, `heightRight` |
| Doors and windows | RoomPlan detection, refined against the flat image | `DoorFixture`, `WindowFixture` |
| Switches, outlets, vents, thermostats | Tapped on the flat image in a first version; found automatically when a detector is ready. Automatic is the ideal and not required to start **(decided)** | `SmallFixture` with the matching `preset` |
| Baseboard, crown, chair rail | Horizontal bands in the flat image; confirm or type the height **(proposal)** | `wall.trim` |
| Hung frames | Nested rectangles: outer edge, mat edge, opening | `FrameItem` with `mountFixed: true`, `owned: true` |
| Wall photo | The flat image itself | New, see section 6 |

**Review screen**

```
┌───────────────────────────────────────────┐
│  Wall  142 1/2" × 96"            [Done]   │
│ ┌───────────────────────────────────────┐ │
│ │   ┌────┐  ┌──────┐         ┌───────┐  │ │
│ │   │┌──┐│  │┌────┐│         │window │  │ │
│ │   │└──┘│  │└────┘│         └───────┘  │ │
│ │   └────┘  └──────┘                    │ │
│ │                          ▫ switch     │ │
│ └───────────────────────────────────────┘ │
│  Frame 2: 16×20, mat 2", opening 11×14    │
└───────────────────────────────────────────┘
```

### 5.3 Scan frame

**What the person does**

1. Lays a frame face up on the floor or a table, or several at once.
2. Taps "Scan frame" and moves the phone over them at about 2 feet.
3. Confirms a card for each frame.

**What is captured for each frame**

- Outer width and height, as measured.
- Moulding width and colour.
- Mat: present or not, colour, and its width on each side.
- Opening size.
- A photo of the artwork.
- A name, editable.
- Depth is typed by hand. A frame is too thin for LiDAR to measure well.

**Frame list**

```
┌─────────────────────────────┐
│ ‹ Frames (4)         [Add]  │
│ ┌────┐ Walnut 16×20         │
│ │┌──┐│ mat 2½" · opens 11×14│
│ │└──┘│ ✓ confirmed          │
│ └────┘                      │
│ ┌───┐  Black 8×10, no mat   │
│ │   │  ⚠ check opening      │
│ └───┘                       │
└─────────────────────────────┘
```

### 5.4 Standard sizes

**Assume, do not ask (decided).** When a reading is very close to a standard size, the app takes it to be that size.

How that works **(proposal)**:

- **Tolerance.** Start at 1/4 inch on each dimension, tighter when the scan was sharp. Outside it, the frame keeps its measured size and is marked custom.
- **The raw measurement is always kept** and shown under the assumed size. One tap switches back.
- **A mismatch with Salon to resolve.** A real "16×20" frame holds 16×20 glass, and its outer edge is larger by the moulding. Salon's size table (`FRAME_SIZES` in `apps/web/src/doc/framing.ts`) treats 16×20 as the outer size, and `sizePresetFor` matches a frame's outer rectangle against it. A scan measures the true outer edge, so the two disagree for most frames.
- **What snaps (decided).** The mat opening, and the frame's nominal glass size where it can be inferred. The visible reading runs slightly small for both, because the frame's lip covers the edge of the glass and openings are cut a little under the art size; the comparison allows for that.
- **What does not snap (decided).** The outer edge. It is written to the item's `rect` as measured, because it is the number the wall plan and nail positions depend on. `sizePreset` is set only when the measured outer size itself matches the table; otherwise it is null and the nominal size is carried in the frame's label and in `capture.json`.
- **Pairs beat single numbers.** A reading that fits a known frame-and-opening pair (16×20 around 11×14) is preferred over one that matches a single dimension.
- **Ties go to the person's unit setting.** A3 and 12×16 are within half an inch of each other.
- **One size table.** The list of standard sizes and openings is Salon's `FRAME_SIZES`. The app must use the same list so the two never disagree, reading its sizes as nominal sizes.

```
┌────┐  16 × 20  ·  opens 11 × 14
│┌──┐│  measured 16 1/16 × 19 15/16
│└──┘│  [Use measured instead]
└────┘
```

**Frames as rulers (proposal).** Each frame that snaps cleanly is a known length. If several hung frames all read 1% large, the wall scan's scale is 1% off and can be corrected. Where a wall already has frames, this may reduce or replace the tape-measure anchor.

### 5.5 Artwork photos (proposal)

- **Source.** The crop inside the opening of the flat image. A wall scan gives a thumbnail, roughly 250 pixels across an 8×10. A frame scan gives roughly 1,500. The app offers "get a better photo" per frame.
- **Glare.** Reflections on glass move as the phone moves and the artwork does not. Combining shots from slightly different angles in the sweep removes most of it. When glare remains, the app prompts the person to change position.
- **Colour** is good enough to plan with, not accurate reproduction.
- **Size cap.** 1,500 pixels on the long side, JPEG.

### 5.6 Confidence

Every measurement carries a confidence level from how sharply its edges were seen. The review screens mark low-confidence numbers so the person knows which to check with a tape. A person can always type over any number.

### 5.7 Accuracy targets (decided, as targets)

| Measurement | Target |
|---|---|
| Frame outer size, mat and opening | within 1/8 inch |
| Positions on the wall: frames, switches, windows | within 1/4 inch, after the anchor |
| Overall wall size | exact, because it is typed |

These are estimates, not measured results. See section 7.

### 5.8 The export file (proposal)

One file with the extension `.salon`: a zip archive.

```
scan.salon
├── manifest.json     format version, app version, created date, contents
├── wall.json         a Salon wall document, present if a wall was scanned
├── frames.json       frames scanned on their own
├── capture.json      what the scan knows beyond the wall document, keyed by item id
└── images/
    ├── wall.jpg      the flat wall photo
    └── <id>.jpg      one artwork photo per frame
```

- `wall.json` is a valid Salon `WallDoc` at schema version 2 with no extra fields. Salon's schema rejects unknown fields (`z.strictObject` in `apps/web/src/doc/schema.ts`), so nothing new goes in it. Pulled out of the zip, it opens in today's "Import JSON…" unchanged. Hung frames are items in it.
- `frames.json` holds unplaced frames in the same shape as a `FrameItem`, without a position.
- `capture.json` holds, for each frame and fixture id: the raw measured sizes, the assumed standard size, the confidence, and the image file name. Keeping these beside the wall document means the exporter does not wait on a web schema change.
- A file may hold a wall, frames, or both.

## 6. Changes the web app needs

These are separate work in the existing codebase and are listed so the size of the whole project is clear.

1. **Import `.salon` files**, next to the existing "Import JSON…" in `apps/web/src/app/FileMenu.tsx`, and by dragging a file onto the page.
2. **A "Your artwork" section (decided).** It lists all of the person's frames, each with an indicator of whether it is on the wall yet. Today a wall document only holds pieces on the wall, so this is a new collection that outlives any one wall. That it spans every saved wall is a reading of Nik's answer, not something he said outright.
3. **Image storage.** Artwork photos and the wall photo in IndexedDB, referenced from items by an optional field so older walls load unchanged.
4. **Drawing artwork inside frames** on the canvas and in the exported image.
5. **The wall photo as an optional backdrop** behind the plan.
6. **A schema version bump and migration** covering the new optional fields.
7. **Amend `docs/PRD.md`** to remove camera-based measuring from the non-goals.

## 7. The main risk, and how to retire it

Nobody has shown that a phone reaches the targets in 5.7. The research found coarse numbers for room-scale scanning and nothing for a close sweep of one wall.

**Do this first:** a throwaway test app that runs steps 1 and 2 of the pipeline, find the plane and flatten, on a wall measured by hand, and reports the error for wall width, a hung frame's size, and the distance between two marked points. If it misses the targets, the fallbacks in order are: more anchor measurements, a printed reference sheet taped to the wall, and Bluetooth laser-measure support.

Other risks:

- **A frame's face is not on the surface behind it.** It sits forward by its depth, and a wire-hung frame also leans. Flattening onto the wall or floor plane makes a frame read too large: about 4% for one inch of depth at 2 feet, less from farther away. Frame sizes must be measured at the frame's face. Section 5.1 describes a single plane and understates this.

- **Glare on glass** hiding mat edges and spoiling artwork photos.
- **White mats on white walls**, and frames close in colour to the wall.
- **Small-fixture detection** needs a trained model. Until it is good, tap-to-add carries it.
- **Textureless walls** make camera tracking drift. A plain white wall is the common case.

## 8. Left to the builder

- App architecture, and SwiftUI versus UIKit.
- The detection method for rectangles and for small fixtures.
- How frames from the sweep are merged into the flat image.
- How confidence is computed and what the thresholds are.
- The exact JSON field names for raw measurements, confidence and image references, provided `wall.json` stays a valid `WallDoc`.
- Scan coaching, onboarding and error states.
- How scans are stored on the phone between capture and export.
- Minimum iOS version.
- How the size table is shared between the Swift app and the TypeScript app, as long as there is one source.

## 9. Sources

Accuracy figures are from one independent test and developer forum reports. Neither magicplan nor IKEA publishes numbers.

- magicplan help, "How accurate is magicplan": https://help.magicplan.app/how-accurate-is-magicplan
- magicplan blog, LiDAR room scan: https://magicplan.app/blog/lidar
- Mavric Research, LiDAR app comparison, 2021: https://mavricresearch.com/2021/02/02/more-lidar-contenders-how-do-they-measure-up%f0%9f%93%8f/
- IKEA, "How do I scan a room on IKEA Kreativ?": https://www.ikea.com/gb/en/customer-service/knowledge/articles/250fg37g-2498-40gg-916c-f27d354683f0.html
- IKEA, "How does the IKEA Kreativ's technology work?": https://www.ikea.com/fi/en/customer-service/knowledge/articles/ff043ec6-3527-4de3-96e2-9368671ec281.html
- VentureBeat on IKEA Kreativ and Geomagical Labs: https://venturebeat.com/business/ikea-launches-first-ai-powered-design-experience-no-swedish-meatballs-included
- Apple developer forums, RoomPlan accuracy: https://developer.apple.com/forums/thread/712500
- Apple developer forums, RoomPlan measurements off: https://developer.apple.com/forums/thread/849917
- Apple developer forums, LiDAR metric scale: https://developer.apple.com/forums/thread/854079
- KIT, iPad LiDAR evaluation: https://publikationen.bibliothek.kit.edu/1000159135/177522581
