import Foundation

/// One camera picture's brightness along a line right across a frame, laid on the wall's plane.
/// `values` are evenly spaced `step` metres apart; `height` is the camera's distance from the wall.
struct Cut {
    var across: Bool
    var step: Float
    var height: Float
    var values: [Float]
}

/// Measures a frame's outer size from many cuts taken at different distances.
///
/// Every edge that crosses a cut shows as a step in brightness. An edge on the left and one on the
/// right make a pair with a width. Seen from different distances, a pair that belongs to the frame's
/// front keeps one true width once the front's distance from the wall is allowed for, so its votes
/// pile up at that width. The frame's outer size is the widest pair that stands clear of its
/// surroundings with a real share of the votes.
enum RailFit {
    /// How far each side's search reaches in from the end of a cut, metres.
    static let zone: Float = 0.135
    /// Added to LiDAR's reading of how far the frame's front stands off the wall. LiDAR reads the
    /// front too near the wall and the wall a little too far; 17 mm is what four taped frames called for.
    static let depthOffset: Float = 0.017
    static let inch: Float = 0.0254

    /// Edges in one stretch of a cut: place along the cut in metres, and strength.
    private static func lines(_ g: [Float], _ lo: Int, _ hi: Int, _ step: Float) -> [(at: Float, strength: Float)] {
        guard hi - lo > 12 else { return [] }
        let sorted = g[lo..<hi].map { abs($0) }.sorted()
        let floor = max(0.5, 2.5 * sorted[sorted.count / 2])
        var out = [(at: Float, strength: Float)]()
        for i in max(lo, 4)..<min(hi, g.count - 4) {
            let m = abs(g[i])
            guard m >= floor, m >= abs(g[i - 1]), m > abs(g[i + 1]) else { continue }
            var top = true
            for k in max(lo, i - 4)...min(g.count - 1, i + 4) where abs(g[k]) > m { top = false }
            guard top else { continue }
            let a = abs(g[i - 1]), c = abs(g[i + 1])
            let bend = a - 2 * m + c
            let off = bend != 0 ? 0.5 * (a - c) / bend : 0
            out.append(((Float(i) + off) * step, m))
        }
        return out
    }

    /// For one cut: how strongly it votes for each apparent width. Returns the width of the first
    /// entry, the spacing, and the votes.
    private static func votes(_ cut: Cut) -> (first: Float, step: Float, votes: [Float])? {
        let v = cut.values, step = cut.step
        let n = Int(zone / step)
        guard v.count > 2 * n + 20 else { return nil }
        // Smooth, then the change in brightness.
        let kernel: [Float] = (-5...5).map { exp(-0.5 * pow(Float($0) / 1.7, 2)) }
        let total = kernel.reduce(0, +)
        var s = [Float](repeating: 0, count: v.count)
        for i in 0..<v.count {
            var t: Float = 0
            for k in -5...5 {
                let j = i + k
                if j >= 0, j < v.count { t += v[j] * kernel[k + 5] }
            }
            s[i] = t / total
        }
        var g = [Float](repeating: 0, count: v.count)
        for i in 6..<(v.count - 6) { g[i] = s[i + 1] - s[i - 1] }
        let left = lines(g, 0, n, step), right = lines(g, v.count - n, v.count, step)
        guard !left.isEmpty, !right.isEmpty else { return nil }
        let first = Float(v.count - 2 * n) * step
        var a = [Float](repeating: 0, count: 2 * n + 2)
        let scale = (left.reduce(0) { $0 + $1.strength } * right.reduce(0) { $0 + $1.strength }).squareRoot() + 1e-9
        for l in left {
            for r in right {
                let at = (r.at - l.at - first) / step
                let i = Int(at.rounded(.down))
                guard i >= 1, i < a.count - 2 else { continue }
                let weight = min(l.strength, r.strength) / scale
                a[i] += weight * (1 - (at - Float(i)))
                a[i + 1] += weight * (at - Float(i))
            }
        }
        var smooth = [Float](repeating: 0, count: a.count)
        let spread: [Float] = [0.25, 0.5, 1, 0.5, 0.25]
        for i in 2..<(a.count - 2) {
            for k in -2...2 { smooth[i] += a[i + k] * spread[k + 2] }
        }
        return (first, step, smooth)
    }

    /// The frame's outer size along one direction, in metres, or nil if the cuts do not settle it.
    /// `prior` is the size already estimated, in metres; `face` is LiDAR's reading of how far the
    /// front stands off the wall; `gain` is the scale correction the cuts were made with, which is undone.
    static func size(_ cuts: [Cut], prior: Float, face: Float, gain: Float) -> Float? {
        let all = cuts.compactMap { c in votes(c).map { (c.height, $0) } }
        guard all.count >= 6 else { return nil }
        let depth = face + depthOffset
        let bin: Float = 0.00025
        let lo = (prior - 1.3 * inch) / gain, hi = (prior + 1.3 * inch) / gain
        let count = Int((hi - lo) / bin)
        guard count > 20 else { return nil }
        var sum = [Float](repeating: 0, count: count), seen = [Float](repeating: 0, count: count)
        for (height, vote) in all where height > depth + 0.2 {
            for b in 0..<count {
                let apparent = (lo + Float(b) * bin) * height / (height - depth)
                let at = (apparent - vote.first) / vote.step
                let i = Int(at.rounded(.down))
                guard i >= 0, i < vote.votes.count - 1 else { continue }
                sum[b] += vote.votes[i] * (1 - (at - Float(i))) + vote.votes[i + 1] * (at - Float(i))
                seen[b] += 1
            }
        }
        var score = [Float](repeating: 0, count: count)
        for b in 0..<count where seen[b] > 0 { score[b] = sum[b] / seen[b] }
        guard let top = score.max(), top > 0 else { return nil }
        // Peaks: places higher than everything within 1.5 mm.
        var peaks = [(size: Float, score: Float)]()
        for b in 6..<(count - 6) where score[b] >= 0.08 * top {
            var highest = true
            for k in (b - 6)...(b + 6) where score[k] > score[b] { highest = false }
            guard highest else { continue }
            let a = score[b - 1], c = score[b + 1]
            let bend = a - 2 * score[b] + c
            let off = bend != 0 ? 0.5 * (a - c) / bend : 0
            // A soft shadow beside the frame gives a low, bumpy plateau of votes. A real edge pair
            // stands clear of what is around it, so a peak counts by its rise above the middle
            // value of the votes within 10 mm.
            let around = score[max(0, b - 40)...min(count - 1, b + 40)].sorted()
            peaks.append(((lo + (Float(b) + off) * bin) * gain, score[b] - around[around.count / 2]))
        }
        // Not far beyond what was already measured: further out are neighbours and shadows.
        let near = peaks.filter { $0.size - prior <= 0.8 * inch }
        guard let best = near.map(\.score).max() else { return nil }
        return near.filter { $0.score >= 0.15 * best }.map(\.size).max()
    }
}
