import ARKit
import SceneKit
import SwiftUI

/// Runs the camera and LiDAR, feeds the scan, and draws outlines round what it finds.
final class SweepController: NSObject, ObservableObject, ARSessionDelegate {
    let session = ARSession()
    /// Outlines live here, in the same space as the room, so they stay stuck to the frames.
    let root = SCNNode()

    @Published var status = "Starting the camera…"
    @Published var hasDepth = false
    @Published var scanning = false
    @Published var finishing = false
    @Published var live = [FoundFrame]()
    @Published var results: [FoundFrame]?
    @Published var isWall = true
    /// Set when the phone is too close to or too far from the wall.
    @Published var distanceHint: String?
    /// True once the phone has built enough of a picture of the room to keep its place.
    @Published var hasBearings = false
    /// Seconds spent getting bearings, so there is a way past the wait if it never settles.
    @Published var waited = 0.0
    private var firstFrame: Date?
    private var lastPosition: SIMD3<Float>?
    private var jumps = 0

    private var engine = SweepEngine()
    /// Measure one frame at a time, in the middle of the view, and stop when the readings settle.
    var single = false
    /// How many times the frame in view has been measured, for the single-frame screen.
    @Published var measuredTimes = 0
    private let queue = DispatchQueue(label: "sweep", qos: .userInitiated)
    private var busy = false
    private var tick = 0
    private var lastDetect = Date.distantPast
    private var began = Date()
    /// Single-frame scans measure from three distances in turn: inches from the wall, nearest first.
    static let stages: [(name: String, from: Double, to: Double)] = [("about 2½ feet", 26, 33), ("about 3¼ feet", 36, 42), ("about 4 feet", 45, 53)]
    static let perStage = 12
    /// Measuring for a step starts only once the phone has stayed at its distance this long, and
    /// starts from scratch, so nothing taken while walking into place is counted.
    static let settleSeconds = 1.0
    private var inBandSince: Date?
    private var settled = false
    @Published var stage = 0
    @Published var stageCount = 0
    @Published var inchesAway = 0.0
    private var lastSightings = 0
    /// What each finished step measured. Each step is recorded as a scan of its own.
    private var stepResults = [FoundFrame]()
    /// Brightness cuts across the frame from every measurement of every step, for the final rail fit.
    private var allCuts = [Cut]()
    /// The last few colour camera pictures of the current step, for the artwork photo.
    private var shots = [ColourShot]()

    /// Cuts the artwork out of the best colour picture, and reads the moulding's colour.
    private func picture(_ frame: inout FoundFrame) {
        guard let shot = Artwork.best(shots, for: frame.corners) else { return }
        if let around = Artwork.crop(shot, corners: Artwork.widened(frame.corners), longSide: 360), let c = Artwork.mouldingColour(around) {
            frame.tone = FrameTone(c.frame, wall: c.wall)
            recorder?.note(String(format: "moulding colour %.2f %.2f %.2f, wall %.2f %.2f %.2f: %@", c.frame.x, c.frame.y, c.frame.z, c.wall.x, c.wall.y, c.wall.z, frame.tone?.rawValue ?? ""))
        }
        if let opening = frame.openingCorners { frame.photo = Artwork.crop(shot, corners: opening, longSide: 1100) }
    }

    /// Ends the current step: saves its recording and result, and starts a new recording for the next.
    private func closeStep(_ number: Int) {
        let planes = Self.describe(session.currentFrame?.anchors ?? [])
        let fresh = SweepEngine()
        fresh.rectangleFinder = { RectangleFinder.find(in: $0) }
        fresh.single = true
        queue.async {
            let found = self.engine.detect(final: true)
            self.allCuts += self.engine.cuts
            self.recorder?.planes = planes
            self.recorder?.finish(found)
            if var best = found.max(by: { $0.sightings < $1.sightings }) {
                self.picture(&best)
                self.stepResults.append(best)
            }
            self.shots = []
            self.engine = fresh
            self.recorder = ScanRecorder()
            self.recorder?.note("step \(number + 1) of \(Self.stages.count): \(Self.stages[number].name) from the wall")
        }
    }

    /// One result from the steps: the middle value of each size.
    private static func combine(_ steps: [FoundFrame]) -> FoundFrame? {
        guard var out = steps.last else { return nil }
        func middle(_ values: [Double]) -> Double {
            let v = values.sorted()
            return v.count % 2 == 1 ? v[v.count / 2] : (v[v.count / 2 - 1] + v[v.count / 2]) / 2
        }
        out.outer = SizeIn(w: middle(steps.map(\.outer.w)), h: middle(steps.map(\.outer.h)))
        out.lidar = SizeIn(w: middle(steps.map(\.lidar.w)), h: middle(steps.map(\.lidar.h)))
        let openings = steps.compactMap(\.opening)
        if !openings.isEmpty { out.opening = SizeIn(w: middle(openings.map(\.w)), h: middle(openings.map(\.h))) }
        out.sightings = steps.reduce(0) { $0 + $1.sightings }
        // The nearest step has the most detail in its photo.
        out.photo = steps.first { $0.photo != nil }?.photo
        out.tone = steps.first { $0.tone != nil }?.tone
        return out
    }
    private var readingsSincePass = 0
    private var recorder: ScanRecorder?
    private var lastLogged = ""
    private var skipped = 0

    override init() {
        super.init()
        session.delegate = self
    }

    static var isSupported: Bool {
        ARWorldTrackingConfiguration.isSupported && ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)
    }

    func start() {
        let config = ARWorldTrackingConfiguration()
        config.frameSemantics.insert(.sceneDepth)
        // Flat surfaces ARKit finds. Recorded with each scan; not used to measure.
        config.planeDetection = [.vertical, .horizontal]
        session.run(config)
    }

    func pause() { session.pause() }

    func begin() {
        let fresh = SweepEngine()
        fresh.rectangleFinder = { RectangleFinder.find(in: $0) }
        fresh.single = single
        measuredTimes = 0
        began = Date()
        stage = 0
        stageCount = 0
        settled = false
        inBandSince = nil
        lastSightings = 0
        let recording = ScanRecorder()
        if single { recording.note("step 1 of \(Self.stages.count): \(Self.stages[0].name) from the wall") }
        queue.async {
            self.stepResults = []
            self.allCuts = []
            self.shots = []
            self.engine = fresh
            self.recorder = recording
        }
        live = []
        results = nil
        draw([])
        scanning = true
    }

    func finish() {
        scanning = false
        finishing = true
        let planes = Self.describe(session.currentFrame?.anchors ?? [])
        let leaps = jumps
        queue.async {
            let t0 = Date()
            var found = self.engine.detect(final: true)
            let wall = self.engine.isWall
            self.recorder?.planes = planes
            self.recorder?.note("position jumped \(leaps) times since the camera started")
            self.recorder?.note(String(format: "final pass took %.0f ms, surface is a %@", Date().timeIntervalSince(t0) * 1000, wall ? "wall" : "floor or table"))
            if self.single {
                self.allCuts += self.engine.cuts
                if var best = found.max(by: { $0.sightings < $1.sightings }) {
                    self.picture(&best)
                    self.stepResults.append(best)
                }
                self.shots = []
                if var one = Self.combine(self.stepResults) {
                    // The outer size is settled from every view at every distance together.
                    let face = Float(one.standoffInches) * RailFit.inch
                    let wide = self.allCuts.filter(\.across), tall = self.allCuts.filter { !$0.across }
                    let w = RailFit.size(wide, prior: Float(one.outer.w) * RailFit.inch, face: face, gain: Keyframe.gain)
                    let h = RailFit.size(tall, prior: Float(one.outer.h) * RailFit.inch, face: face, gain: Keyframe.gain)
                    self.recorder?.note(String(format: "rail fit from %d and %d cuts: %.2f x %.2f (steps' middle value was %.2f x %.2f)", wide.count, tall.count,
                                               Double(w ?? 0) / Double(RailFit.inch), Double(h ?? 0) / Double(RailFit.inch), one.outer.w, one.outer.h))
                    if let w { one.outer.w = Double(w / RailFit.inch) }
                    if let h { one.outer.h = Double(h / RailFit.inch) }
                    found = [one]
                } else {
                    found = []
                }
            }
            self.recorder?.finish(found)
            self.recorder = nil
            DispatchQueue.main.async {
                self.isWall = wall
                self.results = found
                self.finishing = false
            }
        }
    }

    func discard() {
        results = nil
        live = []
        draw([])
    }

    // MARK: Camera frames

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        tick += 1
        let tracking: Bool
        var message: String
        switch frame.camera.trackingState {
        case .normal:
            tracking = true
            message = "Ready"
        case .limited(.insufficientFeatures):
            tracking = false
            message = "Not enough detail in view"
        case .limited(.excessiveMotion):
            tracking = false
            message = "Move the phone more slowly"
        case .limited:
            tracking = false
            message = "Getting its bearings…"
        case .notAvailable:
            tracking = false
            message = "Camera tracking unavailable"
        }
        let depthData = frame.sceneDepth
        if depthData == nil, tracking { message = "Waiting for LiDAR…" }
        // A sudden leap in where the phone thinks it is: it lost its place and found it again elsewhere.
        let here = SIMD3(frame.camera.transform.columns.3.x, frame.camera.transform.columns.3.y, frame.camera.transform.columns.3.z)
        if let last = lastPosition, simd_distance(last, here) > 0.12 {
            jumps += 1
            if scanning {
                let text = String(format: "position jumped %.0f cm", simd_distance(last, here) * 100)
                queue.async { self.recorder?.note(text) }
            }
        }
        lastPosition = here
        if tick % 6 == 0 {
            status = message
            hasDepth = depthData != nil
            if firstFrame == nil { firstFrame = Date() }
            waited = Date().timeIntervalSince(firstFrame ?? Date())
            switch frame.worldMappingStatus {
            case .mapped, .extending: hasBearings = tracking
            default: if !scanning { hasBearings = false }
            }
        }
        if scanning, message != lastLogged {
            lastLogged = message
            let text = "tracking: \(message)"
            queue.async { self.recorder?.note(text) }
        }
        if scanning, tracking, busy, tick % 2 == 0 { skipped += 1 }
        guard scanning, tracking, !busy, tick % 2 == 0, let depthData else { return }
        guard let reading = Self.reading(from: depthData, camera: frame.camera) else { return }

        // Each pass looks at the last second or two of LiDAR together with the camera picture taken now.
        // An old picture is no use: the phone's sense of position drifts, so it would not line up.
        let gap = Date().timeIntervalSince(lastDetect)
        let wantDetect = gap > (single ? 0.25 : 0.4)
        readingsSincePass += 1
        var perSecond: Double?
        if wantDetect {
            if gap < 2 { perSecond = Double(readingsSincePass) / gap }
            readingsSincePass = 0
            lastDetect = Date()
        }
        var keyframe: Keyframe?
        var colour: CGImage?
        let t = frame.camera.transform
        if wantDetect, let gray = Self.brightness(of: frame.capturedImage) {
            let k = frame.camera.intrinsics
            let res = frame.camera.imageResolution
            let sx = Float(gray.width) / Float(res.width), sy = Float(gray.height) / Float(res.height)
            keyframe = Keyframe(
                gray: gray, fx: k.columns.0.x * sx, fy: k.columns.1.y * sy, cx: k.columns.2.x * sx, cy: k.columns.2.y * sy,
                transform: t, inverse: t.inverse
            )
            if single { colour = Artwork.copy(frame.capturedImage) }
        }
        busy = true
        let missed = skipped
        skipped = 0
        // Distance to whatever is at the middle of the view, for the log.
        let middle = reading.depth[(reading.height / 2) * reading.width + reading.width / 2]
        queue.async {
            let t0 = Date()
            self.engine.ingest(reading)
            self.recorder?.add(reading)
            if let keyframe { self.recorder?.add(keyframe) }
            if let keyframe, let colour {
                self.shots.append(ColourShot(image: colour, key: keyframe))
                if self.shots.count > 4 { self.shots.removeFirst() }
            }
            if let perSecond {
                // About a second and a half of readings, however fast they are arriving.
                self.engine.window = min(max(Int(perSecond * 1.5), 12), 45)
                self.engine.longWindow = self.engine.window * 5
            }
            let found = wantDetect ? self.engine.detect(final: false, picture: keyframe) : nil
            if let found {
                let done = found.filter(\.complete).count
                self.recorder?.note(String(format: "pass: %d found (%d complete), %.0f ms, %.0f in away, %d readings skipped while busy, %@",
                                           found.count, done, Date().timeIntervalSince(t0) * 1000, Double(middle) * SweepEngine.inchesPerMetre, missed, keyframe == nil ? "no camera picture" : "with camera picture"))
            }
            let far = Double(middle) * SweepEngine.inchesPerMetre
            DispatchQueue.main.async {
                self.busy = false
                if wantDetect { self.distanceHint = far > 0 && far < 30 ? "Step back: about 4 feet from the wall works best" : (far > 72 ? "Move closer: about 4 feet from the wall works best" : nil) }
                if let found, self.scanning {
                    self.live = found
                    self.draw(found)
                    if self.single {
                        let best = found.filter(\.complete).max { $0.sightings < $1.sightings }
                        self.measuredTimes = best?.sightings ?? 0
                        self.inchesAway = far
                        // A measurement counts towards the current distance only when taken from it.
                        let sightings = best?.sightings ?? 0
                        if self.stage < Self.stages.count {
                            let inBand = far >= Self.stages[self.stage].from && far <= Self.stages[self.stage].to
                            if !inBand {
                                self.inBandSince = nil
                            } else if self.inBandSince == nil {
                                self.inBandSince = Date()
                            } else if !self.settled, let since = self.inBandSince, Date().timeIntervalSince(since) >= Self.settleSeconds {
                                self.settled = true
                                self.stageCount = 0
                                let fresh = SweepEngine()
                                fresh.rectangleFinder = { RectangleFinder.find(in: $0) }
                                fresh.single = true
                                self.queue.async {
                                    self.allCuts += self.engine.cuts
                                    self.engine = fresh
                                    self.recorder?.note("settled: measuring starts")
                                }
                            }
                        }
                        if self.settled, sightings > 0, sightings != self.lastSightings, self.stage < Self.stages.count,
                           far >= Self.stages[self.stage].from, far <= Self.stages[self.stage].to {
                            self.stageCount += 1
                            if self.stageCount >= Self.perStage {
                                self.recorder?.note("step \(self.stage + 1) of \(Self.stages.count) done")
                                self.stage += 1
                                self.stageCount = 0
                                self.settled = false
                                self.inBandSince = nil
                                self.lastSightings = 0
                                if self.stage < Self.stages.count { self.closeStep(self.stage) }
                            }
                        }
                        self.lastSightings = sightings
                        if self.stage >= Self.stages.count { self.finish() }
                    }
                }
            }
        }
    }

    /// ARKit's flat surfaces, written out plainly for the recording.
    private static func describe(_ anchors: [ARAnchor]) -> [[String: Any]] {
        anchors.compactMap { anchor -> [String: Any]? in
            guard let plane = anchor as? ARPlaneAnchor else { return nil }
            let kind: String
            switch plane.classification {
            case .wall: kind = "wall"
            case .floor: kind = "floor"
            case .ceiling: kind = "ceiling"
            case .table: kind = "table"
            case .seat: kind = "seat"
            case .door: kind = "door"
            case .window: kind = "window"
            default: kind = "unknown"
            }
            let t = plane.transform
            var m = [Float]()
            for c in [t.columns.0, t.columns.1, t.columns.2, t.columns.3] { m += [c.x, c.y, c.z, c.w] }
            return [
                "kind": kind,
                "vertical": plane.alignment == .vertical,
                "transform": m,
                "centre": [plane.center.x, plane.center.y, plane.center.z],
                "width": plane.planeExtent.width,
                "height": plane.planeExtent.height,
                "turn": plane.planeExtent.rotationOnYAxis,
            ]
        }
    }

    func session(_ session: ARSession, didFailWithError error: Error) {
        status = "Camera error: \(error.localizedDescription)"
    }

    private static func reading(from depthData: ARDepthData, camera: ARCamera) -> DepthFrame? {
        let map = depthData.depthMap
        guard CVPixelBufferGetPixelFormatType(map) == kCVPixelFormatType_DepthFloat32 else { return nil }
        CVPixelBufferLockBaseAddress(map, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(map) else { return nil }
        let w = CVPixelBufferGetWidth(map), h = CVPixelBufferGetHeight(map)
        let rowBytes = CVPixelBufferGetBytesPerRow(map)
        var depth = [Float](repeating: 0, count: w * h)
        depth.withUnsafeMutableBytes { dst in
            for y in 0..<h {
                memcpy(dst.baseAddress! + y * w * 4, base + y * rowBytes, w * 4)
            }
        }
        var confidence = [UInt8](repeating: 2, count: w * h)
        if let cmap = depthData.confidenceMap, CVPixelBufferGetWidth(cmap) == w, CVPixelBufferGetHeight(cmap) == h {
            CVPixelBufferLockBaseAddress(cmap, .readOnly)
            if let cbase = CVPixelBufferGetBaseAddress(cmap) {
                let crow = CVPixelBufferGetBytesPerRow(cmap)
                confidence.withUnsafeMutableBytes { dst in
                    for y in 0..<h {
                        memcpy(dst.baseAddress! + y * w, cbase + y * crow, w)
                    }
                }
            }
            CVPixelBufferUnlockBaseAddress(cmap, .readOnly)
        }
        let k = camera.intrinsics
        let res = camera.imageResolution
        let sx = Float(w) / Float(res.width), sy = Float(h) / Float(res.height)
        return DepthFrame(
            depth: depth, confidence: confidence, width: w, height: h,
            fx: k.columns.0.x * sx, fy: k.columns.1.y * sy, cx: k.columns.2.x * sx, cy: k.columns.2.y * sy,
            transform: camera.transform
        )
    }

    /// The camera picture's brightness channel, copied out.
    private static func brightness(of buffer: CVPixelBuffer) -> GrayImage? {
        guard CVPixelBufferGetPlaneCount(buffer) >= 1 else { return nil }
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) else { return nil }
        let w = CVPixelBufferGetWidthOfPlane(buffer, 0), h = CVPixelBufferGetHeightOfPlane(buffer, 0)
        let rowBytes = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
        var out = [UInt8](repeating: 0, count: w * h)
        out.withUnsafeMutableBytes { dst in
            for y in 0..<h {
                memcpy(dst.baseAddress! + y * w, base + y * rowBytes, w)
            }
        }
        return GrayImage(width: w, height: h, pixels: out)
    }

    // MARK: Outlines

    private func draw(_ frames: [FoundFrame]) {
        root.childNodes.forEach { $0.removeFromParentNode() }
        for f in frames where f.corners.count == 4 {
            let color: UIColor = f.complete ? .systemYellow : UIColor.white.withAlphaComponent(0.75)
            for i in 0..<4 {
                root.addChildNode(Self.line(from: f.corners[i], to: f.corners[(i + 1) % 4], color: color, thick: f.complete))
            }
        }
    }

    private static func line(from a: SIMD3<Float>, to b: SIMD3<Float>, color: UIColor, thick: Bool) -> SCNNode {
        var lo = a, hi = b
        if hi.y < lo.y { swap(&lo, &hi) }
        let length = simd_distance(lo, hi)
        let shape = SCNCylinder(radius: thick ? 0.002 : 0.0012, height: CGFloat(length))
        shape.radialSegmentCount = 8
        let material = SCNMaterial()
        material.diffuse.contents = color
        material.lightingModel = .constant
        material.readsFromDepthBuffer = false
        shape.materials = [material]
        let node = SCNNode(geometry: shape)
        node.simdPosition = (lo + hi) / 2
        if length > 1e-5 {
            let dir = (hi - lo) / length
            // A cylinder runs along y. Turn it to run along the line.
            let axis = simd_cross(SIMD3<Float>(0, 1, 0), dir)
            let s = simd_length(axis)
            if s > 1e-5 { node.simdOrientation = simd_quatf(angle: atan2(s, dir.y), axis: axis / s) }
        }
        node.renderingOrder = 10
        return node
    }
}

struct ARPreview: UIViewRepresentable {
    let controller: SweepController

    func makeUIView(context: Context) -> ARSCNView {
        let view = ARSCNView(frame: .zero)
        view.session = controller.session
        view.automaticallyUpdatesLighting = false
        view.rendersCameraGrain = false
        view.rendersMotionBlur = false
        view.scene.rootNode.addChildNode(controller.root)
        return view
    }

    func updateUIView(_ uiView: ARSCNView, context: Context) {}
}

/// The live camera: start, sweep across the frames, done.
struct ScanView: View {
    @ObservedObject var store: Store
    /// One frame at a time, measured closely, then the next. Otherwise the whole wall in one sweep.
    var single = false
    var onClose: () -> Void

    @StateObject private var scan = SweepController()
    @State private var savedCount = 0
    @State private var asking = false
    /// Where the person said the frame came from: a retailer's name, or one of the two below.
    @State private var source = ScanView.unsure
    static let unsure = "Not sure"
    static let elsewhere = "Somewhere else"

    var body: some View {
        Group {
            if let results = scan.results {
                // After one frame is saved, straight back to the camera for the next.
                ReviewView(found: results, hanging: scan.isWall, single: single, source: source, store: store, onRescan: { scan.discard() },
                           onSaved: {
                               if single {
                                   savedCount += 1
                                   scan.discard()
                               } else {
                                   onClose()
                               }
                           }, onClose: onClose)
            } else {
                camera
            }
        }
        // The camera keeps running behind the review screen, so the phone keeps its bearings between frames.
        .onAppear {
            scan.single = single
            if SweepController.isSupported { scan.start() }
        }
        .onDisappear { scan.pause() }
    }

    private var camera: some View {
        ZStack {
            if SweepController.isSupported {
                ARPreview(controller: scan).ignoresSafeArea()
            } else {
                Color.black.ignoresSafeArea()
                Text("This device has no LiDAR, so it can't measure frames.")
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .padding()
            }
            VStack(spacing: 12) {
                HStack {
                    Button(single && savedCount > 0 ? "Finish" : "Close", action: onClose).pill()
                    if single, savedCount > 0 { Text("\(savedCount) saved").pill() }
                    Spacer()
                    Text(scan.status).pill()
                }
                Spacer()
                if scan.finishing {
                    HStack(spacing: 10) {
                        ProgressView().tint(.white)
                        Text("Measuring…")
                    }
                    .pill()
                } else if scan.scanning, single {
                    found
                    if scan.stage < SweepController.stages.count {
                        let target = SweepController.stages[scan.stage]
                        let away = scan.inchesAway
                        let where_ = away <= 0 ? "" : (away < target.from ? "Step back." : (away > target.to ? "Move closer." : "Hold there."))
                        Text("Step \(scan.stage + 1) of \(SweepController.stages.count): stand \(target.name) from the wall. \(where_)")
                            .font(.callout.bold()).foregroundStyle(where_ == "Hold there." ? .green : .yellow).pill()
                        Text("You are \(Int(away.rounded())) in away. Measured \(scan.stageCount) of \(SweepController.perStage) here. Point the middle of the screen at the frame, square-on, with all of it in view and a little bare wall on every side.")
                            .font(.footnote)
                            .multilineTextAlignment(.center)
                            .panel()
                    }
                    Button(action: scan.finish) {
                        Text("Done").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 6)
                    }
                    .buttonStyle(.bordered)
                } else if scan.scanning {
                    found
                    if let hint = scan.distanceHint {
                        Text(hint).font(.callout.bold()).foregroundStyle(.yellow).pill()
                    }
                    Text("Stand about 4 feet back and move slowly, so each frame is in view whole with some bare wall round it. An outline turns yellow once a frame is measured, and it stays measured after it leaves view.")
                        .font(.footnote)
                        .multilineTextAlignment(.center)
                        .panel()
                    Button(action: scan.finish) {
                        Text("Done").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 6)
                    }
                    .buttonStyle(.borderedProminent)
                } else {
                    if scan.hasBearings {
                        Text(single
                            ? "Ready. Stand square-on to one frame, close enough that it nearly fills the screen but with bare wall showing all round it, then tap Start."
                            : "Ready. Face the wall square-on from about 4 feet, tap Start, and sweep slowly across the frames like a video.")
                            .font(.footnote)
                            .multilineTextAlignment(.center)
                            .panel()
                    } else {
                        HStack(spacing: 10) {
                            ProgressView().tint(.white)
                            Text("Getting its bearings")
                        }
                        .pill()
                        Text("Stand back so the whole wall is in view, then pan slowly across the wall and down to the floor and furniture. A plain wall up close gives the phone little to hold on to; this lets it learn the room first.")
                            .font(.footnote)
                            .multilineTextAlignment(.center)
                            .panel()
                    }
                    Button(action: { if single { asking = true } else { scan.begin() } }) {
                        Text(scan.hasBearings || scan.waited < 12 ? (single ? (savedCount > 0 ? "Scan next frame" : "Scan this frame") : "Start scanning") : "Start anyway").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 6)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(!scan.hasDepth || (!scan.hasBearings && scan.waited < 12))
                    .confirmationDialog("Do you know where you got this frame?", isPresented: $asking, titleVisibility: .visible) {
                        ForEach(Catalog.shared.retailers, id: \.self) { name in
                            Button(name) { source = name; scan.begin() }
                        }
                        Button(ScanView.elsewhere) { source = ScanView.elsewhere; scan.begin() }
                        Button(ScanView.unsure) { source = ScanView.unsure; scan.begin() }
                    } message: {
                        Text("The scan uses this to suggest which frame it is.")
                    }
                }
            }
            .foregroundStyle(.white)
            .padding()
        }
    }

    @ViewBuilder private var found: some View {
        let done = scan.live.filter(\.complete)
        let partial = scan.live.count - done.count
        if scan.live.isEmpty {
            Text("Nothing found yet").pill()
        } else {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(done) { f in
                    HStack {
                        Circle().fill(Color.yellow).frame(width: 9, height: 9)
                        Text("\(Inches.pair(f.outer)) in").font(.callout.monospacedDigit())
                    }
                }
                if partial > 0 {
                    HStack {
                        Circle().fill(Color.white.opacity(0.7)).frame(width: 9, height: 9)
                        Text("\(partial) more partly scanned").font(.callout)
                    }
                }
            }
            .panel()
        }
    }
}

private extension View {
    func pill() -> some View {
        self.padding(.horizontal, 14).padding(.vertical, 8).background(.black.opacity(0.55), in: Capsule())
    }

    func panel() -> some View {
        self.padding(.horizontal, 14).padding(.vertical, 10).background(.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 12))
    }
}
