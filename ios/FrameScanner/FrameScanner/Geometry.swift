import CoreGraphics
import simd

/// A plane in camera space, written as z = a·x + b·y + c.
/// Camera space here is the image's own: x right, y down, z forward, in metres.
struct Plane {
    var a: Float
    var b: Float
    var c: Float
    /// Root-mean-square distance of the fitted points from the plane, in metres.
    var rms: Float
    var count: Int

    /// Where the ray through (dx, dy, 1) meets the plane.
    func intersect(dx: Float, dy: Float) -> SIMD3<Float>? {
        let denom = 1 - a * dx - b * dy
        guard abs(denom) > 1e-4 else { return nil }
        let t = c / denom
        guard t > 0 else { return nil }
        return SIMD3(t * dx, t * dy, t)
    }

    /// Angle between the plane and the camera's image plane.
    var tiltDegrees: Float { atan(sqrt(a * a + b * b)) * 180 / .pi }

    /// Least-squares fit, refitted a few times with the worst outliers dropped.
    static func fit(_ points: [SIMD3<Float>]) -> Plane? {
        guard points.count >= 12 else { return nil }
        var use = points
        var plane: Plane?
        for pass in 0..<4 {
            guard use.count >= 12 else { break }
            var mx = 0.0, my = 0.0, mz = 0.0
            for p in use {
                mx += Double(p.x); my += Double(p.y); mz += Double(p.z)
            }
            let n = Double(use.count)
            mx /= n; my /= n; mz /= n
            var sxx = 0.0, sxy = 0.0, syy = 0.0, sxz = 0.0, syz = 0.0
            for p in use {
                let x = Double(p.x) - mx, y = Double(p.y) - my, z = Double(p.z) - mz
                sxx += x * x; sxy += x * y; syy += y * y; sxz += x * z; syz += y * z
            }
            let det = sxx * syy - sxy * sxy
            guard abs(det) > 1e-14 else { return plane }
            let a = (sxz * syy - syz * sxy) / det
            let b = (syz * sxx - sxz * sxy) / det
            let c = mz - a * mx - b * my
            var residuals = [Double]()
            residuals.reserveCapacity(use.count)
            var sum = 0.0
            for p in use {
                let r = Double(p.z) - (a * Double(p.x) + b * Double(p.y) + c)
                residuals.append(r)
                sum += r * r
            }
            let rms = (sum / n).squareRoot()
            plane = Plane(a: Float(a), b: Float(b), c: Float(c), rms: Float(rms), count: use.count)
            if pass == 3 { break }
            let limit = max(2.0 * rms, 0.0015)
            var kept = [SIMD3<Float>]()
            kept.reserveCapacity(use.count)
            for (i, p) in use.enumerated() where abs(residuals[i]) <= limit { kept.append(p) }
            if kept.count == use.count { break }
            use = kept
        }
        return plane
    }
}

/// Four corners in the order top-left, top-right, bottom-right, bottom-left.
struct Quad {
    var corners: [CGPoint]

    /// Sorts any four points into TL, TR, BR, BL. Holds while the shape is turned less than 45°.
    init(ordering points: [CGPoint]) {
        let byY = points.sorted { $0.y < $1.y }
        let top = byY.prefix(2).sorted { $0.x < $1.x }
        let bottom = byY.suffix(2).sorted { $0.x < $1.x }
        corners = [top[0], top[1], bottom[1], bottom[0]]
    }

    var centroid: CGPoint {
        let x = corners.reduce(0) { $0 + $1.x } / 4
        let y = corners.reduce(0) { $0 + $1.y } / 4
        return CGPoint(x: x, y: y)
    }

    var area: CGFloat {
        var sum: CGFloat = 0
        for i in 0..<4 {
            let p = corners[i], q = corners[(i + 1) % 4]
            sum += p.x * q.y - q.x * p.y
        }
        return abs(sum) / 2
    }

    func scaled(by s: CGFloat) -> Quad {
        let c = centroid
        var q = self
        q.corners = corners.map { CGPoint(x: c.x + ($0.x - c.x) * s, y: c.y + ($0.y - c.y) * s) }
        return q
    }

    func contains(_ p: CGPoint) -> Bool {
        var sign: CGFloat = 0
        for i in 0..<4 {
            let a = corners[i], b = corners[(i + 1) % 4]
            let cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
            if cross == 0 { continue }
            if sign == 0 { sign = cross > 0 ? 1 : -1 } else if (cross > 0) != (sign > 0) { return false }
        }
        return true
    }
}
