import CoreGraphics
import Foundation
import simd

/// A picture as brightness only, for finding edges.
struct GrayImage {
    let width: Int
    let height: Int
    let pixels: [UInt8]

    init(width: Int, height: Int, pixels: [UInt8]) {
        self.width = width
        self.height = height
        self.pixels = pixels
    }

    /// Brightness at a fractional position, blended from the four pixels around it.
    func sample(_ x: Float, _ y: Float) -> Float {
        let cx = min(max(x, 0), Float(width - 1)), cy = min(max(y, 0), Float(height - 1))
        let x0 = Int(cx), y0 = Int(cy)
        let x1 = min(x0 + 1, width - 1), y1 = min(y0 + 1, height - 1)
        let fx = cx - Float(x0), fy = cy - Float(y0)
        let a = Float(pixels[y0 * width + x0]), b = Float(pixels[y0 * width + x1])
        let c = Float(pixels[y1 * width + x0]), d = Float(pixels[y1 * width + x1])
        return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
    }

    func cgImage() -> CGImage? {
        guard let provider = CGDataProvider(data: Data(pixels) as CFData) else { return nil }
        return CGImage(
            width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent
        )
    }
}

/// Finds where a real edge in the picture runs, near a line that is roughly on it.
enum EdgeRefiner {
    /// Points on the strongest consistent edge within `radius` pixels of the segment a→b.
    /// Empty when no edge stands out.
    static func points(from a: SIMD2<Float>, to b: SIMD2<Float>, gray: GrayImage, radius: Int) -> [SIMD2<Float>] {
        let length = simd_distance(a, b)
        guard length > 60, radius >= 3 else { return [] }
        let dir = (b - a) / length
        let normal = SIMD2<Float>(-dir.y, dir.x)
        let count = max(24, min(96, Int(length / 12)))
        let span = 2 * radius + 1
        // Change in brightness across the segment, at each offset from it, for each sample along it.
        var gradients = [[Float]](repeating: [Float](repeating: 0, count: span), count: count)
        var total = [Float](repeating: 0, count: span)
        for s in 0..<count {
            let t = 0.06 + 0.88 * Float(s) / Float(count - 1)
            let base = a + dir * (t * length)
            var profile = [Float](repeating: 0, count: span + 4)
            for k in 0..<(span + 4) {
                let p = base + normal * Float(k - radius - 2)
                var v: Float = 0
                for along in [-2, 0, 2] {
                    let q = p + dir * Float(along)
                    v += gray.sample(q.x, q.y)
                }
                profile[k] = v / 3
            }
            for k in 0..<span {
                let g = profile[k + 4] - profile[k]
                gradients[s][k] = g
                total[k] += g
            }
        }
        // The offset where the samples agree most. Offsets nearer the starting line are slightly preferred.
        var best = -1
        var bestScore: Float = 0
        for k in 0..<span {
            let nearness = 1 - 0.35 * abs(Float(k - radius)) / Float(radius)
            let score = abs(total[k]) * nearness
            if score > bestScore {
                bestScore = score
                best = k
            }
        }
        guard best >= 0, abs(total[best]) / Float(count) >= 2.5 else { return [] }
        let sign: Float = total[best] > 0 ? 1 : -1
        let typical = abs(total[best]) / Float(count)

        var points = [SIMD2<Float>]()
        for s in 0..<count {
            let g = gradients[s]
            var peak = -1
            var peakValue: Float = 0
            for k in max(1, best - 3)...min(span - 2, best + 3) where g[k] * sign > peakValue {
                peakValue = g[k] * sign
                peak = k
            }
            guard peak >= 1, peakValue >= 0.3 * typical else { continue }
            let l = g[peak - 1] * sign, m = g[peak] * sign, r = g[peak + 1] * sign
            let curve = l - 2 * m + r
            let shift = abs(curve) > 1e-4 ? min(max(0.5 * (l - r) / curve, -1), 1) : 0
            let t = 0.06 + 0.88 * Float(s) / Float(count - 1)
            points.append(a + dir * (t * length) + normal * (Float(peak - radius) + shift))
        }
        return points
    }
}
