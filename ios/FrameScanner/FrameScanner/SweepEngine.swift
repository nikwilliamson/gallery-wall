import CoreGraphics
import Foundation
import simd

/// One LiDAR reading: a depth picture and where the camera was when it was taken.
struct DepthFrame {
    var depth: [Float]
    var confidence: [UInt8]
    var width: Int
    var height: Int
    var fx: Float
    var fy: Float
    var cx: Float
    var cy: Float
    /// Camera to world, in ARKit's convention (x right, y up, z toward the viewer).
    var transform: simd_float4x4
}

/// One camera picture kept for finding edges precisely, with where the camera was.
struct Keyframe {
    let gray: GrayImage
    let fx: Float
    let fy: Float
    let cx: Float
    let cy: Float
    let transform: simd_float4x4
    let inverse: simd_float4x4

    var position: SIMD3<Float> { SIMD3(transform.columns.3.x, transform.columns.3.y, transform.columns.3.z) }

    /// Where a world point lands in the picture. Nil when it is behind the camera.
    func project(_ p: SIMD3<Float>) -> SIMD2<Float>? {
        let c = inverse * SIMD4(p.x, p.y, p.z, 1)
        let z = -c.z
        guard z > 0.05 else { return nil }
        let x = c.x / z, y = -c.y / z
        let m = Keyframe.gain * (1 + Keyframe.bend * (x * x + y * y)) * (1 + Keyframe.stretch(fx * x, fy * y, fx))
        return SIMD2(fx * x * m + cx, fy * y * m + cy)
    }

    /// Corrections to the lens values the phone reports, found by comparing scans with a tape.
    /// `gain` scales the whole picture; `bend` stretches it towards its edges.
    /// 1.015, on top of the lens's own stretch, is what three taped frames on one iPhone called for;
    /// not yet checked on other frames or phones, and its cause is not known.
    static var gain: Float = 1.015
    static var bend: Float = 0
    /// The lens's own stretch, from the phone's calibration: how much further from the middle of the
    /// picture a point lands than a perfect lens would put it, by distance from the middle. Evenly
    /// spaced from the middle to the corner of a 1920 x 1440 picture. Empty means none.
    /// Read from an iPhone 17 Pro (iPhone18,1) at two focus settings; other phones will differ.
    static var useLens = true
    /// For study on the Mac: -1 applies the table the other way round.
    static var lensSign: Float = 1
    static let lensAt1349: [Float] = [0.00000, 0.00012, 0.00050, 0.00110, 0.00194, 0.00298, 0.00420, 0.00557, 0.00707, 0.00866, 0.01029, 0.01193, 0.01353, 0.01506, 0.01648, 0.01775, 0.01884, 0.01974, 0.02043, 0.02091, 0.02118, 0.02125, 0.02115, 0.02091, 0.02057, 0.02017, 0.01973, 0.01930, 0.01890, 0.01855, 0.01826, 0.01800, 0.01777, 0.01752, 0.01722, 0.01685, 0.01638, 0.01586, 0.01536, 0.01504, 0.01519, 0.01619]
    static let lensAt1409: [Float] = [0.00000, 0.00012, 0.00047, 0.00106, 0.00185, 0.00284, 0.00399, 0.00527, 0.00666, 0.00810, 0.00957, 0.01100, 0.01236, 0.01361, 0.01470, 0.01559, 0.01625, 0.01666, 0.01680, 0.01666, 0.01627, 0.01562, 0.01474, 0.01368, 0.01248, 0.01117, 0.00981, 0.00845, 0.00712, 0.00586, 0.00469, 0.00361, 0.00261, 0.00168, 0.00078, -0.00012, -0.00106, -0.00206, -0.00311, -0.00420, -0.00526, -0.00620]
    static func stretch(_ dx: Float, _ dy: Float, _ fx: Float) -> Float {
        guard useLens else { return 0 }
        let at = min((dx * dx + dy * dy).squareRoot() / 1200, 1) * Float(lensAt1349.count - 1)
        let i = min(Int(at), lensAt1349.count - 2)
        let a = lensAt1349[i] + (lensAt1349[i + 1] - lensAt1349[i]) * (at - Float(i))
        let b = lensAt1409[i] + (lensAt1409[i + 1] - lensAt1409[i]) * (at - Float(i))
        // The stretch changes with focus, which shows in the reported scale.
        let t = min(max((fx - 1349.2) / 59.8, 0), 1)
        return (a + (b - a) * t) * lensSign
    }

    /// The direction, in the world, that a pixel looks along.
    func ray(_ px: SIMD2<Float>) -> SIMD3<Float> {
        let xd = (px.x - cx) / fx, yd = (px.y - cy) / fy
        var x = xd / Keyframe.gain, y = yd / Keyframe.gain
        for _ in 0..<3 {
            let m = Keyframe.gain * (1 + Keyframe.bend * (x * x + y * y)) * (1 + Keyframe.stretch(fx * x, fy * y, fx))
            x = xd / m
            y = yd / m
        }
        let w = transform * SIMD4<Float>(x, -y, -1, 0)
        return SIMD3(w.x, w.y, w.z)
    }
}

/// A rectangle on the surface, possibly turned. p runs along its width, q along its height.
struct PlaneRect {
    var angle: Float
    var p0: Float
    var p1: Float
    var q0: Float
    var q1: Float

    func toRect(_ uv: SIMD2<Float>) -> SIMD2<Float> {
        let c = cos(angle), s = sin(angle)
        return SIMD2(uv.x * c + uv.y * s, -uv.x * s + uv.y * c)
    }

    func toSurface(_ pq: SIMD2<Float>) -> SIMD2<Float> {
        let c = cos(angle), s = sin(angle)
        return SIMD2(pq.x * c - pq.y * s, pq.x * s + pq.y * c)
    }

    /// Top-left, top-right, bottom-right, bottom-left, in rectangle coordinates.
    var corners: [SIMD2<Float>] { [SIMD2(p0, q1), SIMD2(p1, q1), SIMD2(p1, q0), SIMD2(p0, q0)] }

    func grown(by m: Float) -> PlaneRect { PlaneRect(angle: angle, p0: p0 - m, p1: p1 + m, q0: q0 - m, q1: q1 + m) }
}

/// A frame the scan has found.
struct FoundFrame: Identifiable {
    var id: Int
    /// World positions of its outer corners: top-left, top-right, bottom-right, bottom-left.
    var corners: [SIMD3<Float>]
    /// True once the wall has been seen all the way round it.
    var complete: Bool
    /// Outer size from LiDAR alone, inches.
    var lidar: SizeIn
    /// Best outer size, inches.
    var outer: SizeIn
    /// How many of the four outer sides were sharpened using the camera picture.
    var sidesFromImage = 0
    var opening: SizeIn?
    var standoffInches: Double
    var centre: SIMD2<Float>
    /// Outer corners on the surface, in metres.
    var outline = [SIMD2<Float>]()
    /// How many separate times it was measured.
    var sightings = 0
    /// True once the measurements agree closely enough to stop.
    var steady = false
    /// How far the frame's front edge stands off the wall, worked out from many camera views. Inches.
    var frontDepthInches: Double?
    /// How far the opening's edge stands off the wall, worked out the same way. Inches.
    var openingDepthInches: Double?
    /// How the outer size was arrived at: "views" (many camera views), "camera" or "lidar", for width then height.
    var outerSource = ["lidar", "lidar"]
    var openingSource = ["camera", "camera"]
    /// A flat, straight-on picture of the frame, and where its edges are in it (each axis 0…1).
    var ortho: GrayImage?
    var outerInOrtho: [CGPoint] = []
    var openingInOrtho: [CGPoint]?
    /// Where the opening's corners are in the room, in the same order as `corners`.
    var openingCorners: [SIMD3<Float>]?
    /// What is in the opening, in full colour and straight-on.
    var photo: CGImage?
    /// The moulding's colour as the camera saw it.
    var tone: FrameTone?
}

/// Builds a height map of the surface from a sweep of LiDAR readings and finds the frames on it.
final class SweepEngine {
    static let inchesPerMetre = 39.3700787

    private let cell: Float = 0.003
    /// Cells along each side of the grid: about 3 metres either way from where the scan starts.
    private let dim = 2048
    /// How far above the surface something must be to count as a frame, in metres.
    private let rise: Float = 0.004
    /// Anything standing farther off the surface than this is furniture or clutter, not a frame.
    private let reach: Float = 0.07
    /// A cell counts as seen once its readings add up to this weight: two from a metre, or one from close up.
    private let seenWeight: Float = 1.5
    /// Readings from farther away than this are too coarse to use, in metres.
    var maxRange: Float = 2
    /// The least confident LiDAR readings to accept: 0 low, 1 medium, 2 high.
    var minConfidence: UInt8 = 2

    private(set) var ready = false
    private(set) var isWall = true
    private var origin = SIMD3<Float>(0, 0, 0)
    private var n = SIMD3<Float>(0, 0, 1)
    private var u = SIMD3<Float>(1, 0, 0)
    private var v = SIMD3<Float>(0, 1, 0)
    private var sumH: [Float]
    /// Total weight of the readings in each cell. Close readings weigh more than far ones.
    private var cnt: [Float]
    private var minI = Int.max, maxI = -1, minJ = Int.max, maxJ = -1
    /// The wall: a flat plane, plus a coarse map of how the wall near each spot sits against that plane.
    private var wa: Float = 0, wb: Float = 0, wc: Float = 0
    private var ground = [Float]()
    private var groundI0 = 0, groundJ0 = 0, groundW = 0, groundH = 0
    private let coarse = 4
    private var nextID = 1

    var keyframes = [Keyframe]()
    /// Finds rectangles in a flat picture. Returns each as four points, each axis 0…1, y down.
    var rectangleFinder: ((GrayImage) -> [[CGPoint]])?

    init() {
        sumH = [Float](repeating: 0, count: dim * dim)
        cnt = [Float](repeating: 0, count: dim * dim)
    }

    // MARK: Taking in readings

    /// The phone's sense of where it is drifts by centimetres over a scan, so readings from long ago
    /// do not line up with new ones. Only the last second or two is laid into the height map;
    /// what is found there is then matched to what was found before.
    private var recent = [DepthFrame]()
    /// Whether sizes worked out from many camera views replace the simpler measurement. Off until
    /// it has been checked against a tape: it is computed and recorded either way.
    var useViews = false
    /// Measure only the one thing the phone is pointed at, and ignore its neighbours.
    var single = false
    var window = 24
    /// Big things (a TV) never fit in what the phone sees in a second or two, so every few passes
    /// a longer stretch is looked at, for big things only.
    var longWindow = 110

    func ingest(_ f: DepthFrame) {
        if !ready {
            guard start(with: f) else { return }
        }
        recent.append(f)
        if recent.count > longWindow { recent.removeFirst(recent.count - longWindow) }
    }

    private func rebuild(last count: Int) {
        if maxI >= minI {
            for j in minJ...maxJ {
                for i in minI...maxI {
                    sumH[j * dim + i] = 0
                    cnt[j * dim + i] = 0
                }
            }
        }
        minI = Int.max
        maxI = -1
        minJ = Int.max
        maxJ = -1
        for f in recent.suffix(count) { accumulate(f) }
    }

    private func accumulate(_ f: DepthFrame) {
        let half = dim / 2
        for j in 0..<f.height {
            for i in 0..<f.width {
                let k = j * f.width + i
                let z = f.depth[k]
                guard f.confidence[k] >= minConfidence, z > 0.15, z < maxRange else { continue }
                let x = (Float(i) + 0.5 - f.cx) / f.fx * z
                let y = (Float(j) + 0.5 - f.cy) / f.fy * z
                let w = f.transform * SIMD4<Float>(x, -y, -z, 1)
                let r = SIMD3(w.x, w.y, w.z) - origin
                var h = simd_dot(r, n)
                let pu = simd_dot(r, u), pv = simd_dot(r, v)
                // Judged against where the wall was last fitted, so a wall that runs off at a slight
                // angle to the first guess is still followed along its whole length.
                let wallHere = wa * pu + wb * pv + wc
                // Things standing well out from the wall (furniture) are kept as "something is here".
                guard abs(h - wallHere) < 1.5 else { continue }
                h = min(h, wallHere + 1.0)
                let gi = Int((pu / cell).rounded(.down)) + half
                let gj = Int((pv / cell).rounded(.down)) + half
                guard gi >= 0, gi < dim, gj >= 0, gj < dim else { continue }
                let idx = gj * dim + gi
                let weight = 1 / max(z * z, 0.09)
                sumH[idx] += h * weight
                cnt[idx] += weight
                if gi < minI { minI = gi }
                if gi > maxI { maxI = gi }
                if gj < minJ { minJ = gj }
                if gj > maxJ { maxJ = gj }
            }
        }
    }

    /// Finds the main flat surface in the first reading and lays the grid on it.
    private func start(with f: DepthFrame) -> Bool {
        var pts = [SIMD3<Float>]()
        for j in stride(from: 0, to: f.height, by: 3) {
            for i in stride(from: 0, to: f.width, by: 3) {
                let k = j * f.width + i
                let z = f.depth[k]
                guard f.confidence[k] >= 2, z > 0.15, z < 3 else { continue }
                let x = (Float(i) + 0.5 - f.cx) / f.fx * z
                let y = (Float(j) + 0.5 - f.cy) / f.fy * z
                let w = f.transform * SIMD4<Float>(x, -y, -z, 1)
                pts.append(SIMD3(w.x, w.y, w.z))
            }
        }
        guard pts.count >= 400 else { return false }
        var rng = SystemRandomNumberGenerator()
        var bestCount = 0
        var bestN = SIMD3<Float>(0, 0, 1)
        var bestP = pts[0]
        for _ in 0..<250 {
            let a = pts[Int.random(in: 0..<pts.count, using: &rng)]
            let b = pts[Int.random(in: 0..<pts.count, using: &rng)]
            let c = pts[Int.random(in: 0..<pts.count, using: &rng)]
            let cr = simd_cross(b - a, c - a)
            let len = simd_length(cr)
            guard len > 1e-5 else { continue }
            let nn = cr / len
            var count = 0
            for p in pts where abs(simd_dot(p - a, nn)) < 0.004 { count += 1 }
            if count > bestCount {
                bestCount = count
                bestN = nn
                bestP = a
            }
        }
        guard bestCount >= 200 else { return false }
        let inliers = pts.filter { abs(simd_dot($0 - bestP, bestN)) < 0.004 }
        var centroid = SIMD3<Float>(0, 0, 0)
        for p in inliers { centroid += p }
        centroid /= Float(inliers.count)
        // Tidy the direction with a least-squares fit over the inliers.
        let t: SIMD3<Float> = abs(bestN.y) < 0.9 ? SIMD3(0, 1, 0) : SIMD3(1, 0, 0)
        let u0 = simd_normalize(simd_cross(t, bestN))
        let v0 = simd_cross(bestN, u0)
        let local = inliers.map { p -> SIMD3<Float> in
            let r = p - centroid
            return SIMD3(simd_dot(r, u0), simd_dot(r, v0), simd_dot(r, bestN))
        }
        var normal = bestN
        if let fit = Plane.fit(local) { normal = simd_normalize(bestN - u0 * fit.a - v0 * fit.b) }
        let cam = SIMD3(f.transform.columns.3.x, f.transform.columns.3.y, f.transform.columns.3.z)
        if simd_dot(cam - centroid, normal) < 0 { normal = -normal }

        let up = SIMD3<Float>(0, 1, 0)
        isWall = abs(simd_dot(normal, up)) < 0.8
        if isWall {
            // The scan must begin facing a wall roughly square-on, or the first guess at it is poor.
            let forward = -SIMD3(f.transform.columns.2.x, f.transform.columns.2.y, f.transform.columns.2.z)
            guard abs(simd_dot(forward, normal)) > 0.85 else { return false }
            // Walls stand upright, and the phone knows which way is down far better than LiDAR can
            // judge it from a patch of wall. A leaning frame in view must not tip the surface.
            guard abs(normal.y) < 0.2 else { return false }
            normal = simd_normalize(SIMD3(normal.x, 0, normal.z))
        }
        var vertical: SIMD3<Float>
        if isWall {
            vertical = up
        } else {
            // On a floor or table, "up" is the top of the phone's screen.
            vertical = -SIMD3(f.transform.columns.0.x, f.transform.columns.0.y, f.transform.columns.0.z)
        }
        vertical = simd_normalize(vertical - normal * simd_dot(vertical, normal))
        n = normal
        v = vertical
        u = simd_cross(v, n)
        origin = centroid
        ready = true
        return true
    }

    // MARK: Grid helpers

    private func surfacePoint(_ i: Int, _ j: Int) -> SIMD2<Float> {
        SIMD2((Float(i - dim / 2) + 0.5) * cell, (Float(j - dim / 2) + 0.5) * cell)
    }

    private func wallAt(_ p: SIMD2<Float>) -> Float { wa * p.x + wb * p.y + wc + groundAt(p) }

    private func groundAt(_ p: SIMD2<Float>) -> Float {
        guard groundW > 0 else { return 0 }
        let i = Int((p.x / cell).rounded(.down)) + dim / 2, j = Int((p.y / cell).rounded(.down)) + dim / 2
        let ci = min(max((i - groundI0) / coarse, 0), groundW - 1), cj = min(max((j - groundJ0) / coarse, 0), groundH - 1)
        return ground[cj * groundW + ci]
    }

    /// The wall near one spot, flattened to a plane: height = a·u + b·v + c.
    private func wallPlane(near p: SIMD2<Float>) -> (a: Float, b: Float, c: Float) { (wa, wb, wc + groundAt(p)) }

    private func world(_ p: SIMD2<Float>, _ h: Float) -> SIMD3<Float> {
        origin + u * p.x + v * p.y + n * (wallAt(p) + h)
    }

    /// Height of a cell above the wall. NaN where nothing has been seen.
    private func height(_ i: Int, _ j: Int) -> Float {
        guard i >= 0, i < dim, j >= 0, j < dim else { return .nan }
        let c = cnt[j * dim + i]
        guard c >= seenWeight else { return .nan }
        return sumH[j * dim + i] / c - wallAt(surfacePoint(i, j))
    }

    /// Height above the flat part of the wall fit only, ignoring local unevenness.
    private func planeHeight(_ i: Int, _ j: Int) -> Float {
        let c = cnt[j * dim + i]
        guard c >= seenWeight else { return .nan }
        let p = surfacePoint(i, j)
        return sumH[j * dim + i] / c - (wa * p.x + wb * p.y + wc)
    }

    private func cellRange(around rect: PlaneRect, margin: Float) -> (i0: Int, i1: Int, j0: Int, j1: Int) {
        var lo = SIMD2<Float>(.infinity, .infinity), hi = SIMD2<Float>(-.infinity, -.infinity)
        for c in rect.grown(by: margin).corners {
            let s = rect.toSurface(c)
            lo = simd_min(lo, s)
            hi = simd_max(hi, s)
        }
        let half = dim / 2
        // Not clamped to the grid: cells beyond it read as unseen.
        return (
            Int((lo.x / cell).rounded(.down)) + half, Int((hi.x / cell).rounded(.up)) + half,
            Int((lo.y / cell).rounded(.down)) + half, Int((hi.y / cell).rounded(.up)) + half
        )
    }

    /// Step one: the wall as a plane. It is the lowest surface that covers a fair share of what has been seen.
    private func fitPlane() {
        for _ in 0..<2 {
            let bins = 600
            let lo: Float = -0.6, step: Float = 0.002
            var hist = [Int](repeating: 0, count: bins)
            var total = 0
            for j in minJ...maxJ {
                for i in minI...maxI {
                    let h = planeHeight(i, j)
                    guard h.isFinite else { continue }
                    let b = Int((h - lo) / step)
                    guard b >= 0, b < bins else { continue }
                    hist[b] += 1
                    total += 1
                }
            }
            guard total > 200 else { return }
            let need = max(60, Int(Float(total) * 0.06))
            var mode = -1
            // Only within a couple of inches of where the wall was last time. A doorway or the room
            // beyond it is a broad, lower surface too, and must not be taken for the wall.
            let near = Int(0.06 / step), zero = Int(-lo / step)
            for b in max(1, zero - near)..<min(bins - 1, zero + near) where hist[b - 1] + hist[b] + hist[b + 1] >= need {
                mode = b
                for k in b...min(bins - 1, b + 3) where hist[k] > hist[mode] { mode = k }
                break
            }
            if mode < 0 {
                // Nothing near. The phone's sense of position can slip several inches toward or away
                // from the wall, so look wider, and take the broadest surface rather than the lowest.
                var best = 0
                for b in 1..<(bins - 1) {
                    let c = hist[b - 1] + hist[b] + hist[b + 1]
                    if c >= need * 3, c > best {
                        best = c
                        mode = b
                    }
                }
            }
            guard mode >= 0 else { return }
            let level = lo + (Float(mode) + 0.5) * step
            var pts = [SIMD3<Float>]()
            let strideBy = max(1, Int((Float(total) / 30000).squareRoot()))
            for j in stride(from: minJ, through: maxJ, by: strideBy) {
                for i in stride(from: minI, through: maxI, by: strideBy) {
                    let h = planeHeight(i, j)
                    guard h.isFinite, abs(h - level) < 0.005 else { continue }
                    let p = surfacePoint(i, j)
                    pts.append(SIMD3(p.x, p.y, sumH[j * dim + i] / cnt[j * dim + i]))
                }
            }
            guard let fit = Plane.fit(pts) else { return }
            // The wall is one upright plane for the whole scan. A fit that tips or swings it far
            // from the first sighting has caught something else.
            guard abs(fit.a) < 0.15, abs(fit.b) < (isWall ? 0.04 : 0.15) else { return }
            wa = fit.a
            wb = fit.b
            wc = fit.c
        }
    }

    /// Step two: how the wall near each spot sits against that plane. Real walls bow, and the phone's
    /// sense of position wanders by a few millimetres over a long scan, so "wall level" has to be local.
    /// The map is worn down to its low points over a window wider than any frame, then built back up:
    /// raised things narrower than the window vanish and the wall behind them is left.
    private func fitGround() {
        let c = coarse
        let w = (maxI - minI) / c + 1, h = (maxJ - minJ) / c + 1
        guard w > 4, h > 4 else { return }
        var level = [Float](repeating: .nan, count: w * h)
        var all = [Float]()
        for cj in 0..<h {
            for ci in 0..<w {
                var sum: Float = 0
                var n = 0
                for dj in 0..<c {
                    for di in 0..<c {
                        let i = minI + ci * c + di, j = minJ + cj * c + dj
                        guard i <= maxI, j <= maxJ else { continue }
                        let v = planeHeight(i, j)
                        if v.isFinite {
                            sum += v
                            n += 1
                        }
                    }
                }
                if n >= c * c / 4 {
                    level[cj * w + ci] = sum / Float(n)
                    all.append(sum / Float(n))
                }
            }
        }
        guard all.count > 50 else { return }
        all.sort()
        // Deep holes (a doorway, a window reveal) are not wall. Left in, they would drag the wall level down.
        let floorLevel = all[all.count / 4] - 0.03
        for k in 0..<(w * h) where level[k] < floorLevel { level[k] = .nan }

        let radius = Int(0.75 / (cell * Float(c)))
        func pass(_ src: [Float], takeMin: Bool, alongRows: Bool) -> [Float] {
            var out = [Float](repeating: .nan, count: w * h)
            let outer = alongRows ? h : w, inner = alongRows ? w : h
            for o in 0..<outer {
                for k in 0..<inner {
                    var best = Float.nan
                    for q in max(0, k - radius)...min(inner - 1, k + radius) {
                        let v = alongRows ? src[o * w + q] : src[q * w + o]
                        if v.isFinite, best.isNaN || (takeMin ? v < best : v > best) { best = v }
                    }
                    if alongRows { out[o * w + k] = best } else { out[k * w + o] = best }
                }
            }
            return out
        }
        var worn = pass(level, takeMin: true, alongRows: true)
        worn = pass(worn, takeMin: true, alongRows: false)
        worn = pass(worn, takeMin: false, alongRows: true)
        worn = pass(worn, takeMin: false, alongRows: false)
        // Soften the blocky result.
        var smooth = [Float](repeating: 0, count: w * h)
        let blur = 6
        for cj in 0..<h {
            for ci in 0..<w {
                var sum: Float = 0
                var n = 0
                for dj in -blur...blur {
                    for di in -blur...blur {
                        let x = ci + di, y = cj + dj
                        guard x >= 0, x < w, y >= 0, y < h else { continue }
                        let v = worn[y * w + x]
                        if v.isFinite {
                            sum += v
                            n += 1
                        }
                    }
                }
                smooth[cj * w + ci] = n > 0 ? sum / Float(n) : 0
            }
        }
        ground = smooth
        groundI0 = minI
        groundJ0 = minJ
        groundW = w
        groundH = h
    }

    /// A picture of the height map for study: darker is the wall, brighter stands farther off it.
    /// Mid-grey marks cells nothing has been seen in.
    var pictureSpan: Float = 0.06
    /// Set to draw the same stretch of wall every time: cells (i0, i1, j0, j1).
    var pictureBounds: (Int, Int, Int, Int)?
    func heightPicture() -> GrayImage? {
        guard ready, maxI >= minI else { return nil }
        let b = pictureBounds ?? (minI, maxI, minJ, maxJ)
        let w = b.1 - b.0 + 1, h = b.3 - b.2 + 1
        var px = [UInt8](repeating: 90, count: w * h)
        for j in 0..<h {
            for i in 0..<w {
                let v = height(i + b.0, b.3 - j)
                guard v.isFinite else { continue }
                px[j * w + i] = v < -0.004 ? 0 : UInt8(min(max(40 + (v + 0.004) / pictureSpan * 215, 40), 255))
            }
        }
        return GrayImage(width: w, height: h, pixels: px)
    }

    /// Where a point on the surface falls in `heightPicture()`.
    func picturePoint(_ p: SIMD2<Float>) -> CGPoint {
        CGPoint(x: CGFloat(p.x / cell) + CGFloat(dim / 2 - minI), y: CGFloat(maxJ - dim / 2) - CGFloat(p.y / cell) + 1)
    }

    // MARK: Finding frames

    /// For study: where the surface is thought to be.
    var state: String {
        String(format: "normal (%.2f %.2f %.2f) fit a=%.3f b=%.3f c=%.3f cells %d x %d", n.x, n.y, n.z, wa, wb, wc, max(0, maxI - minI + 1), max(0, maxJ - minJ + 1))
    }

    /// For study on the Mac: force the depth of the frame's front and of the mat, in metres.
    var frontOverride: Float?
    var matOverride: Float?
    var searchOverride: Float?
    /// For study on the Mac: one line per measurement.
    var study: ((String) -> Void)?
    /// For study on the Mac: called with a line about each shape considered.
    var debug: ((String) -> Void)?

    private struct Candidate {
        var rect: PlaneRect
        var face: Float
        var complete: Bool
        /// How cleanly it reads as a raised rectangle with bare wall round it, 0 to 1.
        var quality: Float = 0
    }

    /// Rectangular raised shapes. The height map is cut at several heights, because a thin frame only
    /// shows at a low cut and two things close together only come apart at a high one.
    private func candidates(levels: [Float]) -> [Candidate] {
        let i0 = minI, j0 = minJ
        let bw = maxI - minI + 1, bh = maxJ - minJ + 1
        var hmap = [Float](repeating: .nan, count: bw * bh)
        for j in 0..<bh {
            for i in 0..<bw { hmap[j * bw + i] = height(i + i0, j + j0) }
        }
        var all = [Candidate]()
        var group = [Int32](repeating: 0, count: bw * bh)
        var stack = [Int]()
        for level in levels {
            // 0 not raised, -1 raised and not yet grouped, >0 the group it belongs to.
            for k in 0..<(bw * bh) {
                let h = hmap[k]
                group[k] = h.isFinite && h > level && h < reach ? -1 : 0
            }
            // Shave the raised areas back a little so that a thin bridge between two neighbours
            // (LiDAR smears edges) does not join them. The sides are found properly afterwards.
            let shave = 4
            var run = [Int32](repeating: 0, count: bw * bh)
            for j in 0..<bh {
                var since = shave + 1
                for i in 0..<bw {
                    since = group[j * bw + i] == 0 ? 0 : since + 1
                    run[j * bw + i] = since > shave ? -1 : 0
                }
                since = shave + 1
                for i in stride(from: bw - 1, through: 0, by: -1) {
                    since = group[j * bw + i] == 0 ? 0 : since + 1
                    if since <= shave { run[j * bw + i] = 0 }
                }
            }
            for i in 0..<bw {
                var since = shave + 1
                for j in 0..<bh {
                    since = run[j * bw + i] == 0 ? 0 : since + 1
                    group[j * bw + i] = since > shave ? -1 : 0
                }
                since = shave + 1
                for j in stride(from: bh - 1, through: 0, by: -1) {
                    since = run[j * bw + i] == 0 ? 0 : since + 1
                    if since <= shave { group[j * bw + i] = 0 }
                }
            }
            var nextGroup: Int32 = 1
            for start in 0..<(bw * bh) where group[start] == -1 {
                let g = nextGroup
                nextGroup += 1
                var cells = [Int]()
                stack.removeAll(keepingCapacity: true)
                stack.append(start)
                group[start] = g
                while let k = stack.popLast() {
                    cells.append(k)
                    let ci = k % bw, cj = k / bw
                    for dj in -1...1 {
                        for di in -1...1 where di != 0 || dj != 0 {
                            let ni = ci + di, nj = cj + dj
                            guard ni >= 0, ni < bw, nj >= 0, nj < bh else { continue }
                            let nk = nj * bw + ni
                            if group[nk] == -1 {
                                group[nk] = g
                                stack.append(nk)
                            }
                        }
                    }
                }
                guard cells.count >= 500 else { continue }
                var edge = [SIMD2<Float>]()
                for k in cells {
                    let ci = k % bw, cj = k / bw
                    if ci == 0 || ci == bw - 1 || cj == 0 || cj == bh - 1
                        || group[k - 1] != g || group[k + 1] != g || group[k - bw] != g || group[k + bw] != g {
                        edge.append(surfacePoint(ci + i0, cj + j0))
                    }
                }
                guard edge.count >= 40 else { continue }
                var rect = boundingRect(edge).grown(by: Float(shave) * cell)
                func say(_ what: String) {
                    debug?(String(format: "cut %.0fmm  %5d cells  %.1f x %.1f in at (%.2f, %.2f)  %@", level * 1000, cells.count,
                                  (rect.p1 - rect.p0) * 39.37, (rect.q1 - rect.q0) * 39.37, centre(rect).x, centre(rect).y, what))
                }
                guard sized(rect) else { say("wrong size"); continue }
                guard let face = tighten(&rect) else { say("no clear sides"); continue }
                guard sized(rect) else { say("wrong size after tightening"); continue }
                let ring = ringShare(rect, face: face)
                if debug != nil {
                    // How high the cells in the band just inside the edge stand, and across the middle.
                    var band = [Float](), middle = [Float]()
                    let rg = cellRange(around: rect, margin: 0)
                    for j in rg.j0...rg.j1 {
                        for i in rg.i0...rg.i1 {
                            let pq = rect.toRect(surfacePoint(i, j))
                            let inset = min(min(pq.x - rect.p0, rect.p1 - pq.x), min(pq.y - rect.q0, rect.q1 - pq.y))
                            let v = height(i, j)
                            guard v.isFinite, inset > 0 else { continue }
                            if inset < 0.03 { band.append(v - ring.level) } else if inset > 0.06 { middle.append(v - ring.level) }
                        }
                    }
                    band.sort(); middle.sort()
                    if band.count > 50, middle.count > 50 {
                        say(String(format: "RIM band mm p50 %.1f p90 %.1f p98 %.1f max %.1f | middle p10 %.1f p50 %.1f p90 %.1f", band[band.count / 2] * 1000, band[band.count * 9 / 10] * 1000, band[band.count * 98 / 100] * 1000, band[band.count - 1] * 1000, middle[middle.count / 10] * 1000, middle[middle.count / 2] * 1000, middle[middle.count * 9 / 10] * 1000))
                    }
                }
                let rim = rimShare(rect, face: face, wall: ring.level)
                guard rim.seen >= 0.5, rim.raised >= 0.75 else { say(String(format: "rim not raised all round (seen %.2f raised %.2f)", rim.seen, rim.raised)); continue }
                let clear = (0..<4).map { ring.seen[$0] >= 0.7 && ring.wall[$0] >= 0.7 }
                // On a wall, furniture often stands under a big thing (a TV over a console), hiding the wall below it.
                let big = max(rect.p1 - rect.p0, rect.q1 - rect.q0) >= 0.7
                let inFront = ring.seen[2] >= 0.5 && ring.middle[2] > ring.level + face
                let hiddenBelow = isWall && !clear[2] && (inFront || (big && ring.seen[2] < 0.3))
                let sides = hiddenBelow ? [0, 1, 3] : [0, 1, 2, 3]
                let seenAll = sides.map { ring.seen[$0] }.reduce(0, +) / Float(sides.count)
                let wallShare = sides.map { ring.wall[$0] }.reduce(0, +) / Float(sides.count)
                let complete = sides.allSatisfy { clear[$0] } && seenAll >= 0.8 && wallShare >= 0.75
                say(String(format: "%@ face %.1fmm seen %.2f %.2f %.2f %.2f wall %.2f %.2f %.2f %.2f", complete ? "COMPLETE" : "partial", face * 1000,
                           ring.seen[0], ring.seen[1], ring.seen[2], ring.seen[3], ring.wall[0], ring.wall[1], ring.wall[2], ring.wall[3]))
                all.append(Candidate(rect: rect, face: face, complete: complete, quality: rim.raised * wallShare))
            }
        }
        // The same thing turns up at several cuts. Keep one of each, and drop any shape that is really
        // two or more separate things run together.
        var kept = [Candidate]()
        for c in all.filter(\.complete).sorted(by: { area($0.rect) < area($1.rect) }) {
            let inside = kept.filter { contains(c.rect, centre($0.rect)) }
            if inside.contains(where: { same($0.rect, c.rect) }) { continue }
            if inside.count >= 2 { continue }
            // Two readings of one thing at different cuts: keep the cleaner, and the larger if they are as clean.
            if let k = kept.firstIndex(where: { overlaps($0.rect, c.rect) }) {
                if c.quality > kept[k].quality - 0.03 { kept[k] = c }
                continue
            }
            kept.append(c)
        }
        for c in all.filter({ !$0.complete }).sorted(by: { area($0.rect) > area($1.rect) }) where !kept.contains(where: { overlaps($0.rect, c.rect) }) {
            kept.append(c)
        }
        return kept
    }

    private func area(_ r: PlaneRect) -> Float { (r.p1 - r.p0) * (r.q1 - r.q0) }

    /// Whether single-frame scans look for the frame's outline in the camera picture first.
    var useCamera = true
    /// Single-frame scans: a line of brightness right across the frame from every measurement, for RailFit.
    private(set) var cuts = [Cut]()
    /// Whether the outer edge is chosen by finding the moulding's inner edge at an equal margin inside it.
    /// Tried on two rounds of scans and not an improvement, so off.
    var usePairs = false

    /// How far the band just inside each side of a rectangle stands above the band just outside it,
    /// by LiDAR. Returns how many sides step up, and the height of the rim over the wall round it.
    private func lidarStep(_ rect: PlaneRect) -> (sides: Int, face: Float) {
        let range = cellRange(around: rect, margin: 0.045)
        var inside = [[Float]](repeating: [], count: 4), outside = [[Float]](repeating: [], count: 4)
        for j in stride(from: range.j0, through: range.j1, by: 2) {
            for i in stride(from: range.i0, through: range.i1, by: 2) {
                let h = height(i, j)
                guard h.isFinite else { continue }
                let pq = rect.toRect(surfacePoint(i, j))
                let ds = [rect.p0 - pq.x, pq.x - rect.p1, rect.q0 - pq.y, pq.y - rect.q1]
                var side = 0
                for k in 1..<4 where ds[k] > ds[side] { side = k }
                let d = ds[side]
                if d > 0.012, d < 0.04 { outside[side].append(h) } else if d < 0, d > -0.03 { inside[side].append(h) }
            }
        }
        var sides = 0
        for k in 0..<4 where inside[k].count >= 8 && outside[k].count >= 8 {
            let a = inside[k].sorted(), b = outside[k].sorted()
            if a[a.count / 2] - b[b.count / 2] >= 0.003, abs(b[b.count / 2]) < 0.005 { sides += 1 }
        }
        let allIn = inside.flatMap { $0 }.sorted(), allOut = outside.flatMap { $0 }.sorted()
        guard allIn.count >= 30, allOut.count >= 30 else { return (sides, 0) }
        return (sides, allIn[allIn.count * 9 / 10] - allOut[allOut.count / 2])
    }

    /// Finds the frame the phone is aimed at from the camera picture: the smallest rectangle of
    /// long straight edges round the aim point that LiDAR agrees stands off the wall.
    private func cameraCandidate(aim: SIMD2<Float>, from kf: Keyframe) -> Candidate? {
        let step: Float = 0.002
        let size = 600
        let h0: Float = 0.015
        let level = wa * aim.x + wb * aim.y + wc + groundAt(aim) + h0
        // The picture laid flat on a plane a little in front of the wall, centred on the aim point.
        var raw = [Float](repeating: .nan, count: size * size)
        let gw = Float(kf.gray.width - 2), gh = Float(kf.gray.height - 2)
        for r in 0..<size {
            let py = aim.y + (Float(r - size / 2) + 0.5) * step
            for c in 0..<size {
                let px = aim.x + (Float(c - size / 2) + 0.5) * step
                guard let q = kf.project(origin + u * px + v * py + n * level), q.x >= 1, q.y >= 1, q.x < gw, q.y < gh else { continue }
                raw[r * size + c] = kf.gray.sample(q.x, q.y)
            }
        }
        // Soften, then how brightness changes across and up.
        var img = [Float](repeating: .nan, count: size * size)
        for r in 1..<(size - 1) {
            for c in 1..<(size - 1) {
                var t: Float = 0
                for dr in -1...1 { for dc in -1...1 { t += raw[(r + dr) * size + c + dc] } }
                img[r * size + c] = t / 9
            }
        }
        var gx = [Float](repeating: 0, count: size * size), gy = [Float](repeating: 0, count: size * size)
        var sizes = [Float]()
        for r in 2..<(size - 2) {
            for c in 2..<(size - 2) {
                let a = img[r * size + c + 1] - img[r * size + c - 1], b = img[(r + 1) * size + c] - img[(r - 1) * size + c]
                if a.isFinite { gx[r * size + c] = a }
                if b.isFinite { gy[r * size + c] = b }
                if a.isFinite, b.isFinite, (r + c) % 7 == 0 { sizes.append(max(abs(a), abs(b))) }
            }
        }
        guard sizes.count > 2000 else { return nil }
        sizes.sort()
        let limit = max(4, 3 * sizes[sizes.count / 2])
        // Running counts of strong edges, allowing a line to wander one sample either way.
        // across[sign][c][r]: edges in column c up to row r. up[sign][r][c]: edges in row r up to column c.
        var across = [[Int32]](repeating: [Int32](repeating: 0, count: size * (size + 1)), count: 2)
        var up = [[Int32]](repeating: [Int32](repeating: 0, count: size * (size + 1)), count: 2)
        var strongAcross = [Float](repeating: 0, count: size * (size + 1)), strongUp = [Float](repeating: 0, count: size * (size + 1))
        for r in 2..<(size - 2) {
            for c in 2..<(size - 2) {
                let k = r * size + c
                strongAcross[c * (size + 1) + r + 1] = max(abs(gx[k]), max(abs(gx[k - 1]), abs(gx[k + 1])))
                strongUp[r * (size + 1) + c + 1] = max(abs(gy[k]), max(abs(gy[k - size]), abs(gy[k + size])))
                let xp = gx[k] > limit || gx[k - 1] > limit || gx[k + 1] > limit
                let xn = gx[k] < -limit || gx[k - 1] < -limit || gx[k + 1] < -limit
                let yp = gy[k] > limit || gy[k - size] > limit || gy[k + size] > limit
                let yn = gy[k] < -limit || gy[k - size] < -limit || gy[k + size] < -limit
                across[0][c * (size + 1) + r + 1] = xp ? 1 : 0
                across[1][c * (size + 1) + r + 1] = xn ? 1 : 0
                up[0][r * (size + 1) + c + 1] = yp ? 1 : 0
                up[1][r * (size + 1) + c + 1] = yn ? 1 : 0
            }
        }
        for s in 0..<2 {
            for a in 0..<size {
                for b in 1...size {
                    across[s][a * (size + 1) + b] += across[s][a * (size + 1) + b - 1]
                    up[s][a * (size + 1) + b] += up[s][a * (size + 1) + b - 1]
                }
            }
        }
        for a in 0..<size {
            for b in 1...size {
                strongAcross[a * (size + 1) + b] += strongAcross[a * (size + 1) + b - 1]
                strongUp[a * (size + 1) + b] += strongUp[a * (size + 1) + b - 1]
            }
        }
        // How sharp a line's edge is on average, between two places along it.
        func sharpness(_ sums: [Float], _ line: Int, _ from: Int, _ to: Int) -> Float {
            (sums[line * (size + 1) + to + 1] - sums[line * (size + 1) + from]) / Float(to - from + 1)
        }
        // Share of a line that is edge, between two places along it. Best of the two directions.
        func share(_ sums: [[Int32]], _ line: Int, _ from: Int, _ to: Int) -> Float {
            let base = line * (size + 1)
            let a = sums[0][base + to + 1] - sums[0][base + from], b = sums[1][base + to + 1] - sums[1][base + from]
            return Float(max(a, b)) / Float(to - from + 1)
        }
        // Lines worth trying: columns and rows with a long run of edge in them.
        func lines(_ sums: [[Int32]], below: Bool) -> [Int] {
            var totals = [Int32](repeating: 0, count: size)
            for a in 0..<size { totals[a] = max(sums[0][a * (size + 1) + size], sums[1][a * (size + 1) + size]) }
            var picks = [(Int32, Int)]()
            let half = size / 2
            for a in (below ? 3..<half : half..<(size - 3)) where totals[a] >= 40 && totals[a] >= totals[a - 1] && totals[a] > totals[a + 1] {
                picks.append((totals[a], a))
            }
            return picks.sorted { $0.0 > $1.0 }.prefix(16).map { $0.1 }
        }
        let lefts = lines(across, below: true), rights = lines(across, below: false)
        let bottoms = lines(up, below: true), tops = lines(up, below: false)
        var passed = [(l: Int, r: Int, b: Int, t: Int, support: Float)]()
        for l in lefts {
            for r in rights where Float(r - l) * step >= 0.09 {
                for b in bottoms {
                    for t in tops where Float(t - b) * step >= 0.09 {
                        let w = Float(r - l), h = Float(t - b)
                        guard max(w, h) / min(w, h) <= 4 else { continue }
                        let support = min(min(share(across, l, b, t), share(across, r, b, t)), min(share(up, b, l, r), share(up, t, l, r)))
                        if support >= 0.8 { passed.append((l, r, b, t, support)) }
                    }
                }
            }
        }
        // Of rectangles nested closely inside one another (a moulding's inner and outer edge), keep the outer.
        let near = Int(0.03 / step)
        // A faint line just outside a sharp one is a shadow, and does not count as the outer edge.
        func sides(_ a: (l: Int, r: Int, b: Int, t: Int, support: Float)) -> [Float] {
            [sharpness(strongAcross, a.l, a.b, a.t), sharpness(strongAcross, a.r, a.b, a.t), sharpness(strongUp, a.b, a.l, a.r), sharpness(strongUp, a.t, a.l, a.r)]
        }
        let sharp = passed.map(sides)
        let outermost = passed.indices.filter { i in
            let a = passed[i]
            return !passed.indices.contains { j in
                let o = passed[j]
                let d = [a.l - o.l, o.r - a.r, a.b - o.b, o.t - a.t]
                guard d.allSatisfy({ $0 >= 0 && $0 <= near }), d.contains(where: { $0 >= 2 }) else { return false }
                return (0..<4).allSatisfy { d[$0] < 2 || sharp[j][$0] >= 0.2 * sharp[i][$0] }
            }
        }.map { passed[$0] }
        let cam = kf.position - origin
        let camAt = SIMD2(simd_dot(cam, u), simd_dot(cam, v))
        let camHeight = simd_dot(cam, n) - (level - h0)
        // A moulding is the same width on all four sides. So the surest sign of a frame's outer edge is a
        // second rectangle inside it with an equal margin all round: the moulding's inner edge. A shadow,
        // or the frame's side seen at an angle, widens one side and not its opposite, and fails this.
        var paired = [(l: Int, r: Int, b: Int, t: Int, support: Float)]()
        if usePairs {
            for o in passed {
                let matched = passed.contains { i in
                    let d = [i.l - o.l, o.r - i.r, i.b - o.b, o.t - i.t]
                    guard let least = d.min(), let most = d.max() else { return false }
                    return least >= 3 && most <= 40 && most - least <= 2
                }
                if matched { paired.append(o) }
            }
        }
        var tried = 0
        let order = paired.sorted(by: { ($0.r - $0.l) * ($0.t - $0.b) < ($1.r - $1.l) * ($1.t - $1.b) })
            + outermost.sorted(by: { ($0.r - $0.l) * ($0.t - $0.b) < ($1.r - $1.l) * ($1.t - $1.b) })
        for c in order {
            func place(_ i: Int, _ centre: Float) -> Float { centre + Float(i - size / 2) * step + step / 2 }
            let flat = PlaneRect(angle: 0, p0: place(c.l, aim.x), p1: place(c.r, aim.x), q0: place(c.b, aim.y), q1: place(c.t, aim.y))
            tried += 1
            if tried > 60 { break }
            let step = lidarStep(flat)
            debug?(String(format: "camera rectangle %.1f x %.1f in, edges %.2f, LiDAR steps up on %d sides, rim %.1f mm", (flat.p1 - flat.p0) * 39.37, (flat.q1 - flat.q0) * 39.37, c.support, step.sides, step.face * 1000))
            guard step.sides >= 3 else { continue }
            let face = min(max(step.face, 0.004), 0.06)
            // The picture was laid on a plane 15 mm out. Move the edges to the plane of the frame's front.
            let k = (camHeight - face) / (camHeight - h0)
            let rect = PlaneRect(angle: 0, p0: camAt.x + (flat.p0 - camAt.x) * k, p1: camAt.x + (flat.p1 - camAt.x) * k,
                                 q0: camAt.y + (flat.q0 - camAt.y) * k, q1: camAt.y + (flat.q1 - camAt.y) * k)
            guard sized(rect) else { continue }
            return Candidate(rect: rect, face: face, complete: true, quality: c.support)
        }
        return nil
    }

    private func contains(_ r: PlaneRect, _ point: SIMD2<Float>) -> Bool {
        let pq = r.toRect(point)
        return pq.x > r.p0 && pq.x < r.p1 && pq.y > r.q0 && pq.y < r.q1
    }

    private func sized(_ rect: PlaneRect) -> Bool {
        let w = rect.p1 - rect.p0, h = rect.q1 - rect.q0
        return min(w, h) >= 0.09 && max(w, h) <= 1.9 && max(w, h) / min(w, h) <= 4
    }

    /// One thing the scan is keeping hold of, with every measurement taken of it.
    private struct Tracked {
        var id: Int
        /// Where it was last seen. Its place wanders with the phone's sense of position; its size does not.
        var rect: PlaneRect
        var face: Float
        var lidarW = [Float](), lidarH = [Float]()
        var cameraW = [Float](), cameraH = [Float]()
        var openW = [Float](), openH = [Float]()
        /// Sight lines to each outer side (left, right, bottom, top) and each side of the opening,
        /// from every camera picture. Where they cross gives the side's true place and depth.
        var outerSights = [[Sight]](repeating: [], count: 4)
        var openSights = [[Sight]](repeating: [], count: 4)
        /// What each camera picture shows across each outer side (left, right, bottom, top).
        var strips = [[Strip]](repeating: [], count: 4)
        var lastPass = 0
        var sightings: Int { lidarW.count }
        /// The best straight-on look at it so far.
        var best: FoundFrame?
        var bestScore: Float = 0
    }

    /// One sight line to an edge, in a slice across that edge: `x` runs across the frame from its
    /// middle, `y` is height off the wall. The line runs from the camera at `from` through `to`.
    struct Sight {
        var from: SIMD2<Float>
        var to: SIMD2<Float>
    }

    /// Where a set of sight lines to one edge cross: how far across, and how far off the wall.
    /// Nil unless the camera moved enough for the lines to cross at a useful angle.
    static func crossing(of sights: [Sight]) -> (across: Float, depth: Float, spread: Float)? {
        guard sights.count >= 8 else { return nil }
        var use = sights
        var answer = SIMD2<Float>(0, 0)
        for round in 0..<4 {
            var a11: Float = 0, a12: Float = 0, a22: Float = 0, b1: Float = 0, b2: Float = 0
            for s in use {
                let d = simd_normalize(s.to - s.from)
                let m = SIMD2(-d.y, d.x)
                let k = simd_dot(m, s.from)
                a11 += m.x * m.x
                a12 += m.x * m.y
                a22 += m.y * m.y
                b1 += m.x * k
                b2 += m.y * k
            }
            let det = a11 * a22 - a12 * a12
            // The lines must fan out: all from one spot and they are parallel, and depth cannot be told.
            guard det > 0.0004 * Float(use.count * use.count) else { return nil }
            answer = SIMD2((a22 * b1 - a12 * b2) / det, (a11 * b2 - a12 * b1) / det)
            guard round < 3 else { break }
            let misses = use.map { s -> Float in
                let d = simd_normalize(s.to - s.from)
                return abs(simd_dot(SIMD2(-d.y, d.x), answer - s.from))
            }
            let limit = max(0.0008, misses.sorted()[misses.count * 7 / 10] * 1.5)
            let kept = zip(use, misses).filter { $0.1 <= limit }.map { $0.0 }
            guard kept.count >= 8 else { break }
            use = kept
        }
        let angles = use.map { atan2($0.to.x - $0.from.x, $0.from.y - $0.to.y) }.sorted()
        return (answer.x, answer.y, angles[angles.count * 9 / 10] - angles[angles.count / 10])
    }

    /// The sight lines one camera picture gives to the four sides of a rectangle found in it.
    /// `corners` are in the rectangle's own coordinates, on the plane `height` off the wall.
    private func sights(_ corners: [SIMD2<Float>], moved: [Bool], height: Float, about rect: PlaneRect, from kf: Keyframe) -> [[Sight]] {
        let mid = SIMD2((rect.p0 + rect.p1) / 2, (rect.q0 + rect.q1) / 2)
        let level = wallAt(rect.toSurface(mid))
        let r = kf.position - origin
        let cam = rect.toRect(SIMD2(simd_dot(r, u), simd_dot(r, v)))
        let camHeight = simd_dot(r, n) - level
        // corners: top-left, top-right, bottom-right, bottom-left.
        let ends: [(Int, Int)] = [(0, 3), (1, 2), (3, 2), (0, 1)]
        var out = [[Sight]](repeating: [], count: 4)
        for side in 0..<4 where moved[side] {
            let a = corners[ends[side].0], b = corners[ends[side].1]
            for t: Float in [0.3, 0.5, 0.7] {
                let pt = a + (b - a) * t
                let h = height + wallAt(rect.toSurface(pt)) - level
                if side < 2 {
                    out[side].append(Sight(from: SIMD2(cam.x - mid.x, camHeight), to: SIMD2(pt.x - mid.x, h)))
                } else {
                    out[side].append(Sight(from: SIMD2(cam.y - mid.y, camHeight), to: SIMD2(pt.y - mid.y, h)))
                }
            }
        }
        return out
    }

    /// What one camera picture shows across one side of a frame: brightness along a line that crosses
    /// the side at right angles, averaged along the side's length. Positions are on the plane
    /// `height` off the wall; `outward` counts away from the frame's middle, in metres from the middle.
    struct Strip {
        /// The camera, in the same slice: (outward, height off the wall).
        var camera: SIMD2<Float>
        var height: Float
        var first: Float
        var step: Float
        /// How brightness changes with each step outward, scaled so every picture counts alike.
        var change: [Float]
    }

    /// For one side: how strongly the pictures agree that there is an edge at each (outward, depth).
    /// An edge really at that place shows up there in every view. An edge at another depth (a shadow
    /// on the wall, the back of the frame) slides about between views and washes out.
    static func agreement(_ strips: [Strip], outward: Float, depth: Float) -> Float {
        var sum: Float = 0
        var n = 0
        for s in strips {
            let fall = s.camera.y - depth
            guard fall > 0.05 else { continue }
            let onPlane = s.camera.x + (outward - s.camera.x) * (s.camera.y - s.height) / fall
            let at = (onPlane - s.first) / s.step
            let i = Int(at.rounded(.down))
            guard i >= 0, i + 1 < s.change.count else { continue }
            let a = s.change[i], b = s.change[i + 1]
            guard a.isFinite, b.isFinite else { continue }
            sum += a + (b - a) * (at - Float(i))
            n += 1
        }
        return n >= max(6, strips.count / 3) ? abs(sum) / Float(strips.count) : 0
    }

    /// One camera picture's brightness along a line right across a frame and a little wall either
    /// side, laid on the wall's own plane and averaged over the middle of the frame's other dimension.
    /// Every edge that crosses the line shows as a step. `first` and `camera` are positions along the
    /// line in wall coordinates; `height` is how far the camera is from the wall.
    private func cut(_ rect: PlaneRect, across: Bool, from kf: Keyframe) -> (first: Float, step: Float, camera: Float, height: Float, values: [Float])? {
        let mid = centre(rect)
        let half = (across ? rect.p1 - rect.p0 : rect.q1 - rect.q0) / 2 + 0.07
        let reach = (across ? rect.q1 - rect.q0 : rect.p1 - rect.p0) * 0.22
        let step: Float = 0.0003
        let count = Int(2 * half / step), rows = 40
        let level = wa * mid.x + wb * mid.y + wc + groundAt(mid)
        let gw = Float(kf.gray.width - 2), gh = Float(kf.gray.height - 2)
        var grid = [Float](repeating: 0, count: rows * count)
        for r in 0..<rows {
            let along = reach * (2 * Float(r) / Float(rows - 1) - 1)
            for i in 0..<count {
                let a = -half + Float(i) * step
                let p = across ? SIMD2(mid.x + a, mid.y + along) : SIMD2(mid.x + along, mid.y + a)
                let wallLevel = level + wa * (p.x - mid.x) + wb * (p.y - mid.y)
                guard let q = kf.project(origin + u * p.x + v * p.y + n * wallLevel), q.x >= 1, q.y >= 1, q.x < gw, q.y < gh else { return nil }
                grid[r * count + i] = kf.gray.sample(q.x, q.y)
            }
        }
        // The frame may hang a little off level. Try small slants and keep the one with the crispest steps.
        var best = [Float](), bestScore: Float = -1
        for slant in stride(from: Float(-0.02), through: 0.02, by: 0.0025) {
            var line = [Float](repeating: 0, count: count)
            for r in 0..<rows {
                let along = reach * (2 * Float(r) / Float(rows - 1) - 1)
                let shift = slant * along / step
                for i in 0..<count {
                    let at = min(max(Float(i) + shift, 0), Float(count - 1) - 0.001)
                    let k = Int(at)
                    line[i] += grid[r * count + k] + (grid[r * count + k + 1] - grid[r * count + k]) * (at - Float(k))
                }
            }
            var score: Float = 0
            for i in 2..<(count - 2) {
                let d = line[i + 2] - line[i - 2]
                score += d * d
            }
            if score > bestScore {
                bestScore = score
                best = line.map { $0 / Float(rows) }
            }
        }
        let cam = kf.position - origin
        let camAt = across ? simd_dot(cam, u) : simd_dot(cam, v)
        return ((across ? mid.x : mid.y) - half, step, camAt, simd_dot(cam, n) - level, best)
    }

    /// Reads the strip across each side of a rectangle from one camera picture.
    private func strips(across rect: PlaneRect, height: Float, from kf: Keyframe) -> [Strip?] {
        let mid = SIMD2((rect.p0 + rect.p1) / 2, (rect.q0 + rect.q1) / 2)
        let level = wallAt(rect.toSurface(mid))
        let r = kf.position - origin
        let cam = rect.toRect(SIMD2(simd_dot(r, u), simd_dot(r, v)))
        let camHeight = simd_dot(r, n) - level
        let step: Float = 0.0004, inside: Float = 0.045, outside: Float = 0.018
        let count = Int((inside + outside) / step)
        var out = [Strip?]()
        for side in 0..<4 {
            let sign: Float = side == 0 || side == 2 ? -1 : 1
            let edge = [rect.p0, rect.p1, rect.q0, rect.q1][side]
            let half = side < 2 ? (rect.q1 - rect.q0) / 2 : (rect.p1 - rect.p0) / 2
            // Outward distance from the middle of the frame, for the first sample.
            let first = sign * (edge - (side < 2 ? mid.x : mid.y)) - inside
            var values = [Float](repeating: .nan, count: count)
            var good = 0
            for j in 0..<count {
                let across = (side < 2 ? mid.x : mid.y) + sign * (first + Float(j) * step)
                var total: Float = 0
                var seen = 0
                for k in 0..<24 {
                    let along = (side < 2 ? mid.y : mid.x) + half * (-0.6 + 1.2 * Float(k) / 23)
                    let pq = side < 2 ? SIMD2(across, along) : SIMD2(along, across)
                    guard let px = kf.project(world(rect.toSurface(pq), height)), px.x >= 1, px.y >= 1,
                          px.x < Float(kf.gray.width - 2), px.y < Float(kf.gray.height - 2) else { continue }
                    total += kf.gray.sample(px.x, px.y)
                    seen += 1
                }
                if seen >= 16 {
                    values[j] = total / Float(seen)
                    good += 1
                }
            }
            guard good >= count * 3 / 4 else {
                out.append(nil)
                continue
            }
            // Brightness change per step, smoothed a little, then scaled by its own typical size.
            var change = [Float](repeating: .nan, count: count)
            var squares: Float = 0
            var m = 0
            for j in 2..<(count - 2) {
                let d = (values[j + 1] + values[j + 2]) - (values[j - 1] + values[j - 2])
                if d.isFinite {
                    change[j] = d
                    squares += d * d
                    m += 1
                }
            }
            let scale = m > 0 ? (squares / Float(m)).squareRoot() : 0
            guard scale > 0.5 else {
                out.append(nil)
                continue
            }
            for j in 0..<count where change[j].isFinite { change[j] /= scale }
            out.append(Strip(camera: SIMD2(sign * (side < 2 ? cam.x - mid.x : cam.y - mid.y), camHeight), height: height, first: first, step: step, change: change))
        }
        return out
    }

    /// For study: the strongest places of agreement for one side.
    static func peaks(_ strips: [Strip], around edge: Float) -> [(outward: Float, depth: Float, score: Float)] {
        var found = [(outward: Float, depth: Float, score: Float)]()
        let xs = Array(stride(from: edge - 0.040, through: edge + 0.014, by: 0.0005))
        let ds = Array(stride(from: Float(-0.006), through: 0.060, by: 0.001))
        var grid = [[Float]](repeating: [Float](repeating: 0, count: ds.count), count: xs.count)
        for (i, x) in xs.enumerated() {
            for (j, d) in ds.enumerated() { grid[i][j] = agreement(strips, outward: x, depth: d) }
        }
        for i in 1..<(xs.count - 1) {
            for j in 1..<(ds.count - 1) {
                let g = grid[i][j]
                var top = g > 0
                for di in -1...1 {
                    for dj in -1...1 where grid[i + di][j + dj] > g { top = false }
                }
                if top { found.append((xs[i], ds[j], g)) }
            }
        }
        return found.sorted { $0.score > $1.score }
    }

    private var tracked = [Tracked]()
    private var pass = 0
    private var lastPartial = [Candidate]()

    /// How far apart the middle half of the measurements are, in metres.
    private static func spread(_ values: [Float]) -> Float {
        guard values.count >= 4 else { return .infinity }
        let v = values.sorted()
        return v[v.count * 3 / 4] - v[v.count / 4]
    }

    private static func middle(_ values: [Float]) -> Float? {
        guard !values.isEmpty else { return nil }
        let v = values.sorted()
        return v[v.count / 2]
    }

    /// Looks at the last second or two of readings, and at the camera picture taken just now if there is one.
    /// With `final`, nothing new is looked at: it reports everything found over the whole scan.
    func detect(final: Bool, picture: Keyframe? = nil) -> [FoundFrame] {
        guard ready else { return [] }
        if final {
            let all = report(partial: single ? [] : lastPartial, final: true)
            // One thing was asked for: give the one measured most often.
            return single ? Array(all.sorted { $0.sightings > $1.sightings }.prefix(1)) : all
        }
        pass += 1
        keyframes = picture.map { [$0] } ?? []
        var partial = sweep(long: false, picture: picture)
        if pass % 2 == 0, recent.count > window * 2 { partial += sweep(long: true, picture: picture) }
        // Seen once or twice and never again: a trick of the light.
        tracked.removeAll { $0.sightings < 2 && $0.lastPass < pass - 15 }
        // The same thing picked up twice, which can happen when the phone's position slips a long way.
        var k = 0
        while k < tracked.count {
            let t = tracked[k]
            if tracked.indices.contains(where: { $0 != k && tracked[$0].sightings > t.sightings && alike(tracked[$0], t.rect) && overlaps(tracked[$0].rect, t.rect) }) {
                tracked.remove(at: k)
            } else {
                k += 1
            }
        }
        lastPartial = partial
        return report(partial: partial, final: false)
    }

    /// One look at the recent readings: the last second or two, or (`long`) a longer stretch for big things only.
    /// Returns the things only partly seen.
    private func sweep(long: Bool, picture: Keyframe?) -> [Candidate] {
            rebuild(last: long ? longWindow : window)
            guard maxI >= minI else { return [] }
            fitPlane()
            fitGround()
            var found = candidates(levels: [0.003, 0.005, 0.008, 0.012, 0.018, 0.027])
            if long { found = found.filter { max($0.rect.p1 - $0.rect.p0, $0.rect.q1 - $0.rect.q0) >= 0.7 } }
            if single, let last = recent.last {
                // Where the middle of the phone's view lands on the wall.
                let t = last.transform
                let position = SIMD3(t.columns.3.x, t.columns.3.y, t.columns.3.z) - origin
                let forward = -SIMD3(t.columns.2.x, t.columns.2.y, t.columns.2.z)
                let along = simd_dot(forward, n)
                if abs(along) > 0.2 {
                    let hit = position + forward * (-(simd_dot(position, n) - wc) / along)
                    let aim = SIMD2(simd_dot(hit, u), simd_dot(hit, v))
                    // The camera picture finds the frame's outline where it can; LiDAR only has to confirm
                    // that something stands off the wall there. LiDAR's own shapes are the fallback.
                    if useCamera, let kf = picture, let seen = cameraCandidate(aim: aim, from: kf) {
                        found = [seen]
                    } else {
                        found = found.filter { contains($0.rect, aim) }
                    }
                } else {
                    found = []
                }
            }
            let complete = found.filter(\.complete)

            // How far the phone's sense of position has slipped since these were last seen. It can jump
            // several inches at once. Anything displaced by less than half its own size is taken to be
            // the same thing moved, and the middle of those displacements is the slip.
            func reach(_ r: PlaneRect) -> Float { min(0.3, 0.5 * min(r.p1 - r.p0, r.q1 - r.q0)) }
            var offsets = [SIMD2<Float>]()
            for c in complete {
                var best: SIMD2<Float>?
                var bestD = reach(c.rect)
                for t in tracked where alike(t, c.rect) {
                    let d = simd_distance(centre(t.rect), centre(c.rect))
                    if d < bestD {
                        bestD = d
                        best = centre(c.rect) - centre(t.rect)
                    }
                }
                if let best { offsets.append(best) }
            }
            if !offsets.isEmpty {
                let xs = offsets.map(\.x).sorted(), ys = offsets.map(\.y).sorted()
                let slip = SIMD2(xs[xs.count / 2], ys[ys.count / 2])
                // Everything already found has slipped the same way. Move it all, so outlines stay on their frames.
                for k in tracked.indices {
                    let t = tracked[k].rect
                    let moved = t.toRect(centre(t) + slip) - t.toRect(centre(t))
                    tracked[k].rect = PlaneRect(angle: t.angle, p0: t.p0 + moved.x, p1: t.p1 + moved.x, q0: t.q0 + moved.y, q1: t.q1 + moved.y)
                }
            }

            var snapshots = 0
            for c in complete {
                let at = centre(c.rect)
                var bestK = -1
                var bestD = max(0.08, reach(c.rect) * 0.6)
                for (k, t) in tracked.enumerated() where alike(t, c.rect) {
                    let d = simd_distance(centre(t.rect), at)
                    if d < bestD {
                        bestD = d
                        bestK = k
                    }
                }
                if bestK < 0 {
                    // It may overlap something already tracked at a different size. Both are kept as
                    // rival readings of that spot, and the one seen most often is the one reported.
                    tracked.append(Tracked(id: nextID, rect: c.rect, face: c.face))
                    nextID += 1
                    bestK = tracked.count - 1
                }
                tracked[bestK].rect = c.rect
                tracked[bestK].face = c.face
                tracked[bestK].lastPass = pass
                tracked[bestK].lidarW.append(c.rect.p1 - c.rect.p0)
                tracked[bestK].lidarH.append(c.rect.q1 - c.rect.q0)

                // The camera picture taken with these readings sharpens the sides it can see.
                guard let kf = picture else { continue }
                let edges = sharpen(c.rect, height: frontOverride ?? c.face, searchMM: searchOverride ?? 6, maxShift: searchOverride.map { $0 / 1000 + 0.002 } ?? 0.008)
                let size = sizeMetres(of: edges.corners)
                if edges.moved[0], edges.moved[1] { tracked[bestK].cameraW.append(size.x) }
                if edges.moved[2], edges.moved[3] { tracked[bestK].cameraH.append(size.y) }
                if single {
                    for across in [true, false] {
                        if let cut = cut(c.rect, across: across, from: kf) {
                            if cuts.count < 600 { cuts.append(Cut(across: across, step: cut.step, height: cut.height, values: cut.values)) }
                            study?("SLICE " + (across ? "w " : "h ") + String(format: "%.5f %.5f %.5f %.5f %.1f ", cut.first, cut.step, cut.camera, cut.height, kf.fx) + cut.values.map { String(format: "%.1f", $0) }.joined(separator: ","))
                        }
                    }
                }
                for (side, strip) in strips(across: c.rect, height: c.face, from: kf).enumerated() {
                    if let strip { tracked[bestK].strips[side].append(strip) }
                }
                let lines = sights(edges.corners, moved: edges.moved, height: c.face, about: c.rect, from: kf)
                for side in 0..<4 { tracked[bestK].outerSights[side] += lines[side] }
                // Keep the best straight-on look, and find the opening in it.
                let score = look(at: c.rect, face: c.face, from: kf)
                let better = score > tracked[bestK].bestScore * 1.15
                // With one frame being measured, the opening is looked for in every picture, so that
                // many sight lines to it build up. On a wall sweep, only in the best looks.
                if (single && score > 0) || (better && snapshots < 2) {
                    snapshots += 1
                    var frame = describe(c.rect, face: c.face, id: tracked[bestK].id, complete: true)
                    if let opening = finish(&frame, rect: c.rect, face: frontOverride ?? c.face, outer: edges.corners) {
                        if single, let study {
                            let r = kf.position - origin
                            study(String(format: "PASS dist %.3f fx %.1f lidar %.2f %.2f outer %.2f %.2f moved %d%d%d%d opening %.2f %.2f", simd_dot(r, n) - wallAt(centre(c.rect)), kf.fx,
                                         (c.rect.p1 - c.rect.p0) * 1000, (c.rect.q1 - c.rect.q0) * 1000, size.x * 1000, size.y * 1000,
                                         edges.moved[0] ? 1 : 0, edges.moved[1] ? 1 : 0, edges.moved[2] ? 1 : 0, edges.moved[3] ? 1 : 0, opening.size.x * 1000, opening.size.y * 1000))
                        }
                        tracked[bestK].openW.append(opening.size.x)
                        tracked[bestK].openH.append(opening.size.y)
                        for side in 0..<4 { tracked[bestK].openSights[side] += opening.sights[side] }
                    }
                    if frame.ortho != nil, better {
                        tracked[bestK].best = frame
                        tracked[bestK].bestScore = score
                    }
                }
            }
        return found.filter { !$0.complete }
    }

    private func report(partial: [Candidate], final: Bool) -> [FoundFrame] {
        var out = [FoundFrame]()
        let need = final ? (tracked.contains { $0.sightings >= 3 } ? 3 : 1) : 2
        for t in tracked where t.sightings >= (max(t.rect.p1 - t.rect.p0, t.rect.q1 - t.rect.q0) >= 0.7 && min(t.rect.p1 - t.rect.p0, t.rect.q1 - t.rect.q0) >= 0.4 ? min(need, 2) : need) {
            if tracked.contains(where: { $0.id != t.id && overlaps($0.rect, t.rect) && ($0.sightings > t.sightings || ($0.sightings == t.sightings && $0.id < t.id)) }) { continue }
            var frame = t.best ?? describe(t.rect, face: t.face, id: t.id, complete: true)
            frame.id = t.id
            let lw = Self.middle(t.lidarW) ?? 0, lh = Self.middle(t.lidarH) ?? 0
            frame.lidar = SizeIn(w: Double(lw) * Self.inchesPerMetre, h: Double(lh) * Self.inchesPerMetre)
            // The camera's measurement is used for a direction once it has been taken a few times.
            var w = t.cameraW.count >= 3 ? Self.middle(t.cameraW)! : lw
            var h = t.cameraH.count >= 3 ? Self.middle(t.cameraH)! : lh
            frame.outerSource = [t.cameraW.count >= 3 ? "camera" : "lidar", t.cameraH.count >= 3 ? "camera" : "lidar"]
            // Better still: where the sight lines from many views cross, which also gives each side's true depth.
            let sides = t.outerSights.map { Self.crossing(of: $0) }.map { $0.flatMap { $0.spread >= 0.07 ? $0 : nil } }
            var depths = [Float]()
            if useViews, let l = sides[0], let r = sides[1], r.across > l.across {
                w = r.across - l.across
                frame.outerSource[0] = "views"
                depths += [l.depth, r.depth]
            }
            if useViews, let b = sides[2], let u = sides[3], u.across > b.across {
                h = u.across - b.across
                frame.outerSource[1] = "views"
                depths += [b.depth, u.depth]
            }
            if let d = Self.middle(depths) { frame.frontDepthInches = Double(d) * Self.inchesPerMetre }
            for side in 0..<4 where debug != nil {
                let edge = (side < 2 ? lw : lh) / 2
                let top = Self.peaks(t.strips[side], around: edge).prefix(6)
                let cams = t.strips[side].map { atan2($0.camera.x - edge, $0.camera.y) * 57.3 }.sorted()
                var line = "side \(side) by mm outward (best depth mm = score x100): "
                for x in stride(from: edge - 0.040, through: edge + 0.014, by: 0.001) {
                    var best: Float = 0, bestD: Float = 0
                    for d in stride(from: Float(-0.004), through: 0.050, by: 0.002) {
                        let g = Self.agreement(t.strips[side], outward: x, depth: d)
                        if g > best { best = g; bestD = d }
                    }
                    line += String(format: "%.0f:%.0f=%.0f ", x * 1000, bestD * 1000, best * 100)
                }
                debug?(line)
                debug?("side \(side): \(t.strips[side].count) strips, lidar edge \(Int(edge * 1000))mm, view angles \(cams.first.map { Int($0) } ?? 0) to \(cams.last.map { Int($0) } ?? 0) deg; " + top.map { String(format: "%.1fmm@%.0fmm=%.2f", $0.outward * 1000, $0.depth * 1000, $0.score) }.joined(separator: "  "))
            }
            debug?("outer sides " + sides.enumerated().map { k, c in c.map { String(format: "%d: across %.1fmm depth %.1fmm fan %.0f deg (%d lines)", k, $0.across * 1000, $0.depth * 1000, $0.spread * 57.3, t.outerSights[k].count) } ?? "\(k): none (\(t.outerSights[k].count) lines)" }.joined(separator: " | "))
            frame.outer = SizeIn(w: Double(w) * Self.inchesPerMetre, h: Double(h) * Self.inchesPerMetre)
            frame.sidesFromImage = (t.cameraW.count >= 3 ? 2 : 0) + (t.cameraH.count >= 3 ? 2 : 0)
            frame.sightings = t.sightings
            frame.steady = Self.spread(t.cameraW.count >= 3 ? t.cameraW : t.lidarW) <= 0.0016 && Self.spread(t.cameraH.count >= 3 ? t.cameraH : t.lidarH) <= 0.0016
            if var ow = Self.middle(t.openW), var oh = Self.middle(t.openH) {
                let inner = t.openSights.map { Self.crossing(of: $0) }.map { $0.flatMap { $0.spread >= 0.07 ? $0 : nil } }
                var innerDepths = [Float]()
                if useViews, let l = inner[0], let r = inner[1], r.across > l.across {
                    ow = r.across - l.across
                    frame.openingSource[0] = "views"
                    innerDepths += [l.depth, r.depth]
                }
                if useViews, let b = inner[2], let u = inner[3], u.across > b.across {
                    oh = u.across - b.across
                    frame.openingSource[1] = "views"
                    innerDepths += [b.depth, u.depth]
                }
                if let d = Self.middle(innerDepths) { frame.openingDepthInches = Double(d) * Self.inchesPerMetre }
                frame.opening = SizeIn(w: Double(ow) * Self.inchesPerMetre, h: Double(oh) * Self.inchesPerMetre)
                debug?("opening sides " + inner.enumerated().map { k, c in c.map { String(format: "%d: across %.1fmm depth %.1fmm fan %.0f deg (%d lines)", k, $0.across * 1000, $0.depth * 1000, $0.spread * 57.3, t.openSights[k].count) } ?? "\(k): none (\(t.openSights[k].count) lines)" }.joined(separator: " | "))
            }
            // Drawn where it was last seen, at its settled size.
            var r = t.rect
            let c = SIMD2((r.p0 + r.p1) / 2, (r.q0 + r.q1) / 2)
            r.p0 = c.x - lw / 2
            r.p1 = c.x + lw / 2
            r.q0 = c.y - lh / 2
            r.q1 = c.y + lh / 2
            frame.corners = r.corners.map { world(r.toSurface($0), t.face) }
            frame.centre = centre(r)
            frame.outline = r.corners.map { r.toSurface($0) }
            frame.standoffInches = Double(t.face) * Self.inchesPerMetre
            out.append(frame)
        }
        if final {
            // Things glimpsed too few times to trust. Shown in review, marked as unsure, rather than dropped.
            for t in tracked where !out.contains(where: { $0.id == t.id }) && !tracked.contains(where: { $0.id != t.id && $0.sightings > t.sightings && overlaps($0.rect, t.rect) }) {
                var frame = t.best ?? describe(t.rect, face: t.face, id: t.id, complete: false)
                frame.id = t.id
                frame.complete = false
                frame.sightings = t.sightings
                out.append(frame)
            }
        }
        for (n, p) in partial.enumerated() where !out.contains(where: { contains(p.rect, $0.centre) }) && !tracked.contains(where: { $0.sightings >= need && overlaps($0.rect, p.rect) }) {
            out.append(describe(p.rect, face: p.face, id: -(n + 1), complete: false))
        }
        return out
    }

    /// The same size, near enough, as something already tracked.
    private func alike(_ t: Tracked, _ rect: PlaneRect) -> Bool {
        let w = Self.middle(t.lidarW) ?? (t.rect.p1 - t.rect.p0), h = Self.middle(t.lidarH) ?? (t.rect.q1 - t.rect.q0)
        // Big things are measured more loosely: they are pieced together over a longer stretch, and
        // furniture often hides part of the bottom edge.
        let big = max(w, h) >= 0.7
        return abs(w - (rect.p1 - rect.p0)) < max(0.03, w * (big ? 0.06 : 0.04)) && abs(h - (rect.q1 - rect.q0)) < max(0.03, h * (big ? 0.15 : 0.04))
    }

    /// How good a look one camera picture gives of a rectangle: all of it in view, near, and square-on.
    private func look(at rect: PlaneRect, face: Float, from kf: Keyframe) -> Float {
        let mid = world(centre(rect), face)
        let to = mid - kf.position
        let dist = simd_length(to)
        let frontal = abs(simd_dot(to / dist, n))
        guard frontal > 0.7 else { return 0 }
        var inView = 0
        for c in rect.corners {
            if let p = kf.project(world(rect.toSurface(c), face)), p.x > 12, p.y > 12, p.x < Float(kf.gray.width) - 12, p.y < Float(kf.gray.height) - 12 { inView += 1 }
        }
        guard inView >= 2 else { return 0 }
        return (inView == 4 ? 4 : Float(inView) * 0.5) * frontal / dist
    }

    private func sizeMetres(of corners: [SIMD2<Float>]) -> SIMD2<Float> {
        SIMD2((simd_distance(corners[0], corners[1]) + simd_distance(corners[3], corners[2])) / 2,
              (simd_distance(corners[0], corners[3]) + simd_distance(corners[1], corners[2])) / 2)
    }

    private func centre(_ r: PlaneRect) -> SIMD2<Float> { r.toSurface(SIMD2((r.p0 + r.p1) / 2, (r.q0 + r.q1) / 2)) }

    private func same(_ a: PlaneRect, _ b: PlaneRect) -> Bool {
        simd_distance(centre(a), centre(b)) < 0.06 && abs((a.p1 - a.p0) - (b.p1 - b.p0)) < 0.05 && abs((a.q1 - a.q0) - (b.q1 - b.q0)) < 0.05
    }

    private func overlaps(_ a: PlaneRect, _ b: PlaneRect) -> Bool {
        let ca = a.toRect(centre(b)), cb = b.toRect(centre(a))
        return (ca.x > a.p0 && ca.x < a.p1 && ca.y > a.q0 && ca.y < a.q1) || (cb.x > b.p0 && cb.x < b.p1 && cb.y > b.q0 && cb.y < b.q1)
    }

    private func describe(_ rect: PlaneRect, face: Float, id: Int, complete: Bool) -> FoundFrame {
        let size = SizeIn(w: Double(rect.p1 - rect.p0) * Self.inchesPerMetre, h: Double(rect.q1 - rect.q0) * Self.inchesPerMetre)
        return FoundFrame(
            id: id,
            corners: rect.corners.map { world(rect.toSurface($0), face) },
            complete: complete,
            lidar: size,
            outer: size,
            standoffInches: Double(face) * Self.inchesPerMetre,
            centre: centre(rect),
            outline: rect.corners.map { rect.toSurface($0) }
        )
    }

    /// Moves each side to where the height is halfway between the wall beside it and the frame's face.
    /// Returns how far the face stands off the wall.
    private func tighten(_ rect: inout PlaneRect) -> Float? {
        var levels = [Float]()
        for _ in 0..<2 {
            levels.removeAll()
            let start = rect
            for side in 0..<4 {
                guard let hit = crossing(start, side: side) else { continue }
                levels.append(hit.level)
                switch side {
                case 0: rect.p0 = hit.position
                case 1: rect.p1 = hit.position
                case 2: rect.q0 = hit.position
                default: rect.q1 = hit.position
                }
            }
        }
        guard !levels.isEmpty else { return nil }
        levels.sort()
        return levels[levels.count / 2]
    }

    /// How much of the band just inside a rectangle's edge has been seen, and how much of that is raised.
    /// The middle is not judged: LiDAR can read through glass, so the middle of a frame can sit low.
    private func rimShare(_ rect: PlaneRect, face: Float, wall: Float) -> (seen: Float, raised: Float) {
        let range = cellRange(around: rect, margin: 0)
        let band: Float = 0.022
        var cellsInBand = 0, seen = 0, raised = 0
        for j in stride(from: range.j0, through: range.j1, by: 2) {
            for i in stride(from: range.i0, through: range.i1, by: 2) {
                let pq = rect.toRect(surfacePoint(i, j))
                let inset = min(min(pq.x - rect.p0, rect.p1 - pq.x), min(pq.y - rect.q0, rect.q1 - pq.y))
                guard inset > 0.006, inset < band else { continue }
                cellsInBand += 1
                let v = height(i, j)
                guard v.isFinite else { continue }
                seen += 1
                if v > wall + face * 0.5 { raised += 1 }
            }
        }
        guard cellsInBand > 0, seen > 0 else { return (0, 0) }
        return (Float(seen) / Float(cellsInBand), Float(raised) / Float(seen))
    }

    /// The smallest turned rectangle around the outline points. Level is preferred when it is as good.
    private func boundingRect(_ pts: [SIMD2<Float>]) -> PlaneRect {
        func rect(at angle: Float) -> (area: Float, rect: PlaneRect) {
            let c = cos(angle), s = sin(angle)
            var ps = pts.map { $0.x * c + $0.y * s }
            var qs = pts.map { -$0.x * s + $0.y * c }
            ps.sort()
            qs.sort()
            let lo = Int(Float(pts.count - 1) * 0.01), hi = Int(Float(pts.count - 1) * 0.99)
            let half = cell / 2
            let r = PlaneRect(angle: angle, p0: ps[lo] - half, p1: ps[hi] + half, q0: qs[lo] - half, q1: qs[hi] + half)
            return ((r.p1 - r.p0) * (r.q1 - r.q0), r)
        }
        let level = rect(at: 0)
        var best = level
        for deg in stride(from: Float(-45), through: 45, by: 3) {
            let r = rect(at: deg * .pi / 180)
            if r.area < best.area { best = r }
        }
        let centre = best.rect.angle
        for step in stride(from: Float(-3), through: 3, by: 0.25) {
            let r = rect(at: centre + step * .pi / 180)
            if r.area < best.area { best = r }
        }
        return level.area <= best.area * 1.01 ? level.rect : best.rect
    }

    /// Where, across one side, the height passes halfway between the wall beside it and the frame's edge.
    /// Sides: 0 left, 1 right, 2 bottom, 3 top.
    private func crossing(_ rect: PlaneRect, side: Int) -> (position: Float, level: Float)? {
        let range = cellRange(around: rect, margin: 0.03)
        let alongLo = side < 2 ? rect.q0 : rect.p0, alongHi = side < 2 ? rect.q1 : rect.p1
        let inset = (alongHi - alongLo) * 0.15
        // Height against distance outward from the side as first estimated: 60 mm inside to 25 mm outside.
        let inner: Float = 0.060, outerReach: Float = 0.025, step: Float = 0.001
        let bins = Int((inner + outerReach) / step)
        var sum = [Float](repeating: 0, count: bins)
        var count = [Float](repeating: 0, count: bins)
        var outside = [Float]()
        for j in range.j0...range.j1 {
            for i in range.i0...range.i1 {
                let h = height(i, j)
                guard h.isFinite, h < reach else { continue }
                let pq = rect.toRect(surfacePoint(i, j))
                let along = side < 2 ? pq.y : pq.x
                guard along > alongLo + inset, along < alongHi - inset else { continue }
                let d: Float
                switch side {
                case 0: d = rect.p0 - pq.x
                case 1: d = pq.x - rect.p1
                case 2: d = rect.q0 - pq.y
                default: d = pq.y - rect.q1
                }
                guard d >= -inner, d < outerReach else { continue }
                let b = Int((d + inner) / step)
                if b >= 0, b < bins {
                    sum[b] += h
                    count[b] += 1
                }
                if d > 0.010 { outside.append(h) }
            }
        }
        guard outside.count >= 12 else { return nil }
        outside.sort()
        let wall = outside[outside.count / 2]
        // Pool neighbouring millimetres so every step has readings, then find the edge's top.
        var mean = [Float](repeating: .nan, count: bins)
        for b in 0..<bins {
            var s: Float = 0, c: Float = 0
            for k in max(0, b - 2)...min(bins - 1, b + 2) {
                s += sum[k]
                c += count[k]
            }
            if c >= 4 { mean[b] = s / c }
        }
        let zero = Int(inner / step)
        var top = -Float.infinity
        for b in 0..<min(bins, zero + 8) where mean[b].isFinite && mean[b] > top { top = mean[b] }
        let level = top - wall
        guard level >= 0.0025 else { return nil }
        let halfway = (top + wall) / 2
        var previous = -1
        for b in stride(from: bins - 1, through: 0, by: -1) where mean[b].isFinite {
            if mean[b] >= halfway {
                guard previous >= 0 else { return nil }
                let dIn = (Float(b) + 0.5) * step - inner, dOut = (Float(previous) + 0.5) * step - inner
                let t = mean[b] - mean[previous] > 1e-5 ? (halfway - mean[previous]) / (mean[b] - mean[previous]) : 0.5
                let d = dOut + (dIn - dOut) * t
                switch side {
                case 0: return (rect.p0 - d, level)
                case 1: return (rect.p1 + d, level)
                case 2: return (rect.q0 - d, level)
                default: return (rect.q1 + d, level)
                }
            }
            previous = b
        }
        return nil
    }

    /// Looks at a band just outside the rectangle, side by side (left, right, bottom, top): how much of it
    /// has been seen, how much of that is bare wall, and the wall's level. The level is taken from the
    /// lower readings, so a neighbour close by on one side does not lift it.
    private func ringShare(_ rect: PlaneRect, face: Float) -> (seen: [Float], wall: [Float], middle: [Float], level: Float) {
        let range = cellRange(around: rect, margin: 0.03)
        var expected = [Int](repeating: 0, count: 4)
        var hs = [[Float]](repeating: [], count: 4)
        for j in stride(from: range.j0, through: range.j1, by: 2) {
            for i in stride(from: range.i0, through: range.i1, by: 2) {
                let pq = rect.toRect(surfacePoint(i, j))
                let ds = [rect.p0 - pq.x, pq.x - rect.p1, rect.q0 - pq.y, pq.y - rect.q1]
                var side = 0
                for k in 1..<4 where ds[k] > ds[side] { side = k }
                guard ds[side] > 0.010, ds[side] < 0.022 else { continue }
                expected[side] += 1
                let h = height(i, j)
                if h.isFinite { hs[side].append(h) }
            }
        }
        var all = hs.flatMap { $0 }
        guard all.count >= 20 else { return ([0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], 0) }
        all.sort()
        let level = all[all.count * 3 / 10]
        var seen = [Float](), wall = [Float](), middle = [Float]()
        for side in 0..<4 {
            let v = hs[side].sorted()
            seen.append(expected[side] > 0 ? Float(v.count) / Float(expected[side]) : 0)
            wall.append(v.isEmpty ? 0 : Float(v.firstIndex { $0 >= level + face * 0.5 } ?? v.count) / Float(v.count))
            middle.append(v.isEmpty ? 0 : v[v.count / 2])
        }
        return (seen, wall, middle, level)
    }

    // MARK: Sharpening with the camera pictures

    /// Builds the flat picture and looks for the opening in it. Returns the opening's size in metres.
    @discardableResult
    private func finish(_ frame: inout FoundFrame, rect: PlaneRect, face: Float, outer outerCorners: [SIMD2<Float>]) -> (size: SIMD2<Float>, sights: [[Sight]])? {
        // A flat picture of the frame with a little wall round it.
        let margin: Float = 0.012
        let view = rect.grown(by: margin)
        let longest = max(view.p1 - view.p0, view.q1 - view.q0)
        let scale = max(0.001, longest / 1400)
        guard let ortho = flatPicture(view, height: face, scale: scale) else { return nil }
        frame.ortho = ortho
        let wm = view.p1 - view.p0, hm = view.q1 - view.q0
        func inPicture(_ pq: SIMD2<Float>) -> CGPoint {
            CGPoint(x: CGFloat((pq.x - view.p0) / wm), y: CGFloat((view.q1 - pq.y) / hm))
        }
        frame.outerInOrtho = outerCorners.map(inPicture)

        // The opening: a rectangle in that picture, sitting inside the frame and centred on it.
        guard let finder = rectangleFinder else { return nil }
        let frameArea = (rect.p1 - rect.p0) * (rect.q1 - rect.q0)
        let frameCentre = SIMD2((rect.p0 + rect.p1) / 2, (rect.q0 + rect.q1) / 2)
        var candidates = [PlaneRect]()
        for quad in finder(ortho) where quad.count == 4 {
            let pts = quad.map { SIMD2(view.p0 + Float($0.x) * wm, view.q1 - Float($0.y) * hm) }
            let ps = pts.map(\.x).sorted(), qs = pts.map(\.y).sorted()
            let r = PlaneRect(angle: rect.angle, p0: (ps[0] + ps[1]) / 2, p1: (ps[2] + ps[3]) / 2, q0: (qs[0] + qs[1]) / 2, q1: (qs[2] + qs[3]) / 2)
            let area = (r.p1 - r.p0) * (r.q1 - r.q0)
            let inset: Float = 0.004
            guard r.p0 > rect.p0 + inset, r.p1 < rect.p1 - inset, r.q0 > rect.q0 + inset, r.q1 < rect.q1 - inset else { continue }
            guard area > frameArea * 0.04, area < frameArea * 0.94 else { continue }
            let c = SIMD2((r.p0 + r.p1) / 2, (r.q0 + r.q1) / 2)
            guard abs(c.x - frameCentre.x) < (rect.p1 - rect.p0) * 0.08, abs(c.y - frameCentre.y) < (rect.q1 - rect.q0) * 0.12 else { continue }
            let duplicate = candidates.contains {
                abs($0.p0 - r.p0) < 0.004 && abs($0.p1 - r.p1) < 0.004 && abs($0.q0 - r.q0) < 0.004 && abs($0.q1 - r.q1) < 0.004
            }
            if !duplicate { candidates.append(r) }
        }
        candidates.sort { ($0.p1 - $0.p0) * ($0.q1 - $0.q0) > ($1.p1 - $1.p0) * ($1.q1 - $1.q0) }
        // With two nested rectangles the larger is where the moulding ends and the smaller is the mat's opening.
        guard let seed = candidates.count >= 2 ? candidates[1] : candidates.first else { return nil }

        // The opening's edge sits behind the glass, roughly where LiDAR reads the middle of the frame.
        var inner = [Float]()
        let range = cellRange(around: seed, margin: 0)
        for j in range.j0...range.j1 {
            for i in range.i0...range.i1 {
                let pq = seed.toRect(surfacePoint(i, j))
                guard pq.x > seed.p0, pq.x < seed.p1, pq.y > seed.q0, pq.y < seed.q1 else { continue }
                let h = height(i, j)
                if h.isFinite { inner.append(h) }
            }
        }
        inner.sort()
        let matHeight = matOverride ?? (inner.isEmpty ? face * 0.6 : min(max(inner[inner.count / 2], 0), face))
        let opening = sharpen(seed, height: matHeight, searchMM: 4, maxShift: 0.005)
        frame.opening = size(of: opening.corners)
        frame.openingInOrtho = opening.corners.map(inPicture)
        frame.openingCorners = opening.corners.map { world(seed.toSurface($0), matHeight) }
        let lines = keyframes.first.map { sights(opening.corners, moved: opening.moved, height: matHeight, about: rect, from: $0) } ?? [[Sight]](repeating: [], count: 4)
        return (sizeMetres(of: opening.corners), lines)
    }

    private func size(of corners: [SIMD2<Float>]) -> SizeIn {
        let w = (simd_distance(corners[0], corners[1]) + simd_distance(corners[3], corners[2])) / 2
        let h = (simd_distance(corners[0], corners[3]) + simd_distance(corners[1], corners[2])) / 2
        return SizeIn(w: Double(w) * Self.inchesPerMetre, h: Double(h) * Self.inchesPerMetre)
    }

    /// Moves each side of a rectangle onto the edge seen in the camera pictures, where one is found close by.
    /// Returns the corners in rectangle coordinates, and how many sides moved.
    private func sharpen(_ rect: PlaneRect, height: Float, searchMM: Float, maxShift: Float) -> (corners: [SIMD2<Float>], moved: [Bool]) {
        // Left and right are p = slope·q + offset. Bottom and top are q = slope·p + offset.
        var slope = [Float](repeating: 0, count: 4)
        var offset: [Float] = [rect.p0, rect.p1, rect.q0, rect.q1]
        var moved = [false, false, false, false]
        for side in 0..<4 {
            let a: SIMD2<Float>, b: SIMD2<Float>
            switch side {
            case 0: a = SIMD2(rect.p0, rect.q0); b = SIMD2(rect.p0, rect.q1)
            case 1: a = SIMD2(rect.p1, rect.q0); b = SIMD2(rect.p1, rect.q1)
            case 2: a = SIMD2(rect.p0, rect.q0); b = SIMD2(rect.p1, rect.q0)
            default: a = SIMD2(rect.p0, rect.q1); b = SIMD2(rect.p1, rect.q1)
            }
            let pts = edgePoints(from: rect.toSurface(a), to: rect.toSurface(b), height: height, searchMM: searchMM).map(rect.toRect)
            let pairs: [(Float, Float)] = pts.map { side < 2 ? ($0.y, $0.x) : ($0.x, $0.y) }
            guard var line = fitLine(pairs) else { continue }
            let kept = pairs.filter { abs($0.1 - (line.slope * $0.0 + line.offset)) <= 0.001 }
            if kept.count >= 20, kept.count < pairs.count, let again = fitLine(kept) { line = again }
            let mid = side < 2 ? (rect.q0 + rect.q1) / 2 : (rect.p0 + rect.p1) / 2
            guard abs(line.slope) <= 0.035, abs(line.slope * mid + line.offset - offset[side]) <= maxShift else { continue }
            slope[side] = line.slope
            offset[side] = line.offset
            moved[side] = true
        }
        func corner(vertical s: Int, horizontal t: Int) -> SIMD2<Float> {
            let p = (slope[s] * offset[t] + offset[s]) / (1 - slope[s] * slope[t])
            return SIMD2(p, slope[t] * p + offset[t])
        }
        return ([corner(vertical: 0, horizontal: 3), corner(vertical: 1, horizontal: 3), corner(vertical: 1, horizontal: 2), corner(vertical: 0, horizontal: 2)], moved)
    }

    private func fitLine(_ pairs: [(Float, Float)]) -> (slope: Float, offset: Float)? {
        guard pairs.count >= 20 else { return nil }
        var mx: Float = 0, my: Float = 0
        for p in pairs { mx += p.0; my += p.1 }
        mx /= Float(pairs.count)
        my /= Float(pairs.count)
        var sxx: Float = 0, sxy: Float = 0
        for p in pairs {
            sxx += (p.0 - mx) * (p.0 - mx)
            sxy += (p.0 - mx) * (p.1 - my)
        }
        guard sxx > 1e-8 else { return nil }
        let slope = sxy / sxx
        return (slope, my - slope * mx)
    }

    /// Looks along a line on the surface in the best few camera pictures and returns edge points, on the surface.
    private func edgePoints(from a: SIMD2<Float>, to b: SIMD2<Float>, height: Float, searchMM: Float) -> [SIMD2<Float>] {
        let wa3 = world(a, height), wb3 = world(b, height)
        let mid = (wa3 + wb3) / 2
        struct Choice {
            var index: Int
            var score: Float
            var from: SIMD2<Float>
            var to: SIMD2<Float>
            var radius: Int
        }
        var choices = [Choice]()
        for (index, kf) in keyframes.enumerated() {
            guard let pa = kf.project(wa3), let pb = kf.project(wb3) else { continue }
            let toMid = mid - kf.position
            let dist = simd_length(toMid)
            let frontal = abs(simd_dot(toMid / dist, n))
            guard frontal >= 0.6 else { continue }
            let radius = Int(min(max(searchMM / 1000 * kf.fx / dist, 6), 40))
            let m = Float(radius + 8)
            guard let clip = clip(pa, pb, minX: m, minY: m, maxX: Float(kf.gray.width) - m, maxY: Float(kf.gray.height) - m) else { continue }
            let from = pa + (pb - pa) * clip.t0, to = pa + (pb - pa) * clip.t1
            guard simd_distance(from, to) >= 80 else { continue }
            choices.append(Choice(index: index, score: (clip.t1 - clip.t0) * frontal / dist, from: from, to: to, radius: radius))
        }
        choices.sort { $0.score > $1.score }
        // The plane the edge lies on, as (X − origin)·m = k.
        let local = wallPlane(near: (a + b) / 2)
        let m = n - u * local.a - v * local.b
        let k = local.c + height
        var out = [SIMD2<Float>]()
        for choice in choices.prefix(3) {
            let kf = keyframes[choice.index]
            for px in EdgeRefiner.points(from: choice.from, to: choice.to, gray: kf.gray, radius: choice.radius) {
                let d = kf.ray(px)
                let denom = simd_dot(d, m)
                guard abs(denom) > 1e-6 else { continue }
                let t = (k - simd_dot(kf.position - origin, m)) / denom
                guard t > 0 else { continue }
                let r = kf.position + d * t - origin
                out.append(SIMD2(simd_dot(r, u), simd_dot(r, v)))
            }
        }
        return out
    }

    /// The part of the segment a→b inside a box, as fractions along it.
    private func clip(_ a: SIMD2<Float>, _ b: SIMD2<Float>, minX: Float, minY: Float, maxX: Float, maxY: Float) -> (t0: Float, t1: Float)? {
        var t0: Float = 0, t1: Float = 1
        let d = b - a
        for (p, q) in [(-d.x, a.x - minX), (d.x, maxX - a.x), (-d.y, a.y - minY), (d.y, maxY - a.y)] {
            if abs(p) < 1e-6 {
                if q < 0 { return nil }
            } else {
                let r = q / p
                if p < 0 { t0 = max(t0, r) } else { t1 = min(t1, r) }
            }
        }
        return t0 < t1 ? (t0, t1) : nil
    }

    /// A straight-on picture of part of the surface, built from the camera pictures.
    private func flatPicture(_ view: PlaneRect, height: Float, scale: Float) -> GrayImage? {
        let w = Int((view.p1 - view.p0) / scale), h = Int((view.q1 - view.q0) / scale)
        guard w >= 16, h >= 16, !keyframes.isEmpty else { return nil }
        let centre = world(view.toSurface(SIMD2((view.p0 + view.p1) / 2, (view.q0 + view.q1) / 2)), height)
        var ranked = [(Float, Int)]()
        for (index, kf) in keyframes.enumerated() {
            let to = centre - kf.position
            let dist = simd_length(to)
            let frontal = abs(simd_dot(to / dist, n))
            guard frontal > 0.5 else { continue }
            var score = frontal / dist
            if let p = kf.project(centre), p.x > 0, p.y > 0, p.x < Float(kf.gray.width), p.y < Float(kf.gray.height) { score *= 3 }
            ranked.append((score, index))
        }
        ranked.sort { $0.0 > $1.0 }
        let order = ranked.prefix(10).map { $0.1 }
        guard !order.isEmpty else { return nil }
        var pixels = [UInt8](repeating: 128, count: w * h)
        for y in 0..<h {
            for x in 0..<w {
                let pq = SIMD2(view.p0 + (Float(x) + 0.5) * scale, view.q1 - (Float(y) + 0.5) * scale)
                let p = world(view.toSurface(pq), height)
                for index in order {
                    let kf = keyframes[index]
                    guard let px = kf.project(p), px.x >= 1, px.y >= 1, px.x < Float(kf.gray.width - 2), px.y < Float(kf.gray.height - 2) else { continue }
                    pixels[y * w + x] = UInt8(min(max(kf.gray.sample(px.x, px.y), 0), 255))
                    break
                }
            }
        }
        return GrayImage(width: w, height: h, pixels: pixels)
    }
}
