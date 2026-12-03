import CoreImage
import CoreImage.CIFilterBuiltins
import CoreGraphics
import simd

/// One colour camera picture, with where the camera was when it was taken.
struct ColourShot {
    let image: CGImage
    let key: Keyframe
}

/// A coarse name for a frame's colour, for matching it against a listing's finish.
enum FrameTone: String {
    case black, white, silver, gold, wood, other

    /// From a measured colour and the wall's beside it, each channel 0…1. Black, white and grey are
    /// judged against the wall, taken to be light, so a dim room does not turn white frames grey.
    init(_ c: SIMD3<Double>, wall: SIMD3<Double>) {
        let hi = c.max(), lo = c.min()
        let light = (hi + lo) / 2
        let spread = hi - lo
        let sat = spread < 0.0001 ? 0 : spread / (1 - abs(2 * light - 1) + 0.0001)
        var hue = 0.0
        if spread > 0.0001 {
            if hi == c.x { hue = 60 * ((c.y - c.z) / spread).truncatingRemainder(dividingBy: 6) } else if hi == c.y { hue = 60 * ((c.z - c.x) / spread + 2) } else { hue = 60 * ((c.x - c.y) / spread + 4) }
            if hue < 0 { hue += 360 }
        }
        let against = light / max((wall.max() + wall.min()) / 2, 0.05)
        if against < 0.4 { self = .black }
        else if sat < 0.16 { self = against > 0.85 ? .white : .silver }
        else if hue >= 12, hue <= 62 { self = against > 0.6 && sat > 0.3 ? .gold : .wood }
        else { self = .other }
    }

    /// From a listing's finish, by the words in it. Nil when the words say nothing useful.
    init?(finish: String) {
        let f = finish.lowercased()
        func has(_ words: [String]) -> Bool { words.contains { f.contains($0) } }
        if has(["walnut", "oak", "wood", "natural", "brown", "wheat", "ash", "burl", "pine", "birch", "rattan", "tan", "acacia", "teak", "espresso", "maple"]) { self = .wood }
        else if has(["brass", "gold", "bronze", "copper", "champagne"]) { self = .gold }
        else if has(["silver", "chrome", "nickel", "pewter", "steel", "graphite", "gray", "grey"]) { self = .silver }
        else if has(["black", "ebony", "charcoal"]) { self = .black }
        else if has(["white", "ivory", "bone", "cream"]) { self = .white }
        else { return nil }
    }

    var title: String {
        switch self {
        case .black: return "black"
        case .white: return "white"
        case .silver: return "silver or grey"
        case .gold: return "gold or brass"
        case .wood: return "wood"
        case .other: return "another colour"
        }
    }
}

/// Colour pictures of a scanned frame, cut straight-on out of a camera picture.
enum Artwork {
    private static let context = CIContext()

    /// A full-colour copy of a camera picture. The camera's own buffer is reused, so it cannot be kept.
    static func copy(_ buffer: CVPixelBuffer) -> CGImage? {
        let image = CIImage(cvPixelBuffer: buffer)
        return context.createCGImage(image, from: image.extent)
    }

    /// The shot that sees all four corners and has them nearest the middle of the picture.
    static func best(_ shots: [ColourShot], for corners: [SIMD3<Float>]) -> ColourShot? {
        var pick: (Float, ColourShot)?
        for shot in shots {
            let scale = Float(shot.image.width) / Float(shot.key.gray.width)
            let w = Float(shot.image.width), h = Float(shot.image.height)
            let pts = corners.compactMap { shot.key.project($0) }.map { $0 * scale }
            guard pts.count == 4, pts.allSatisfy({ $0.x > 4 && $0.y > 4 && $0.x < w - 4 && $0.y < h - 4 }) else { continue }
            let centre = pts.reduce(SIMD2<Float>(0, 0), +) / 4
            let off = simd_distance(centre, SIMD2(w / 2, h / 2))
            if pick == nil || off < pick!.0 { pick = (off, shot) }
        }
        return pick?.1
    }

    /// The part of a shot inside four points in the room (top-left, top-right, bottom-right,
    /// bottom-left), flattened to a straight-on rectangle no more than `longSide` pixels long.
    static func crop(_ shot: ColourShot, corners: [SIMD3<Float>], longSide: CGFloat) -> CGImage? {
        guard corners.count == 4 else { return nil }
        let scale = Float(shot.image.width) / Float(shot.key.gray.width)
        let pts = corners.compactMap { shot.key.project($0) }.map { $0 * scale }
        guard pts.count == 4 else { return nil }
        let height = CGFloat(shot.image.height)
        // Core Image counts up from the bottom of the picture.
        func point(_ p: SIMD2<Float>) -> CGPoint { CGPoint(x: CGFloat(p.x), y: height - CGFloat(p.y)) }
        let filter = CIFilter.perspectiveCorrection()
        filter.inputImage = CIImage(cgImage: shot.image)
        filter.topLeft = point(pts[0])
        filter.topRight = point(pts[1])
        filter.bottomRight = point(pts[2])
        filter.bottomLeft = point(pts[3])
        guard let flat = filter.outputImage, flat.extent.width > 8, flat.extent.height > 8 else { return nil }
        // The shape comes from the real distances between the corners, not from the picture.
        let across = CGFloat(simd_distance(corners[0], corners[1]) + simd_distance(corners[3], corners[2])) / 2
        let down = CGFloat(simd_distance(corners[0], corners[3]) + simd_distance(corners[1], corners[2])) / 2
        guard across > 0, down > 0 else { return nil }
        let unit = min(longSide / max(across, down), max(flat.extent.width / across, flat.extent.height / down))
        let sized = flat.transformed(by: CGAffineTransform(translationX: -flat.extent.minX, y: -flat.extent.minY))
            .transformed(by: CGAffineTransform(scaleX: across * unit / flat.extent.width, y: down * unit / flat.extent.height))
        return context.createCGImage(sized, from: CGRect(x: 0, y: 0, width: (across * unit).rounded(.down), height: (down * unit).rounded(.down)))
    }

    /// How far beyond the frame's corners the picture for reading its colour reaches, as a share of the frame.
    static let surround: Float = 0.07

    /// The frame's corners pushed outwards, so the picture has wall all round it.
    static func widened(_ corners: [SIMD3<Float>]) -> [SIMD3<Float>] {
        let centre = corners.reduce(SIMD3<Float>(0, 0, 0), +) / Float(max(corners.count, 1))
        return corners.map { $0 + ($0 - centre) * (2 * surround) }
    }

    /// The colour of a frame's moulding and of the wall beside it, from a flattened picture made
    /// with `widened` corners. The wall is the band furthest out. The moulding is the thin band, in
    /// the first few percent inside the frame's edge, that differs most from the wall; when none
    /// differs, the frame is the wall's colour. Each channel 0…1.
    static func mouldingColour(_ picture: CGImage) -> (frame: SIMD3<Double>, wall: SIMD3<Double>)? {
        let w = 200, h = max(8, Int(200 * Double(picture.height) / Double(max(picture.width, 1))))
        var pixels = [UInt8](repeating: 0, count: w * h * 4)
        guard let ctx = CGContext(data: &pixels, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        ctx.draw(picture, in: CGRect(x: 0, y: 0, width: w, height: h))
        // The frame sits inside the picture by the surround on every side.
        let grow = Double(1 + 2 * surround)
        let mx = Double(w) * Double(surround) / grow, my = Double(h) * Double(surround) / grow
        let short = min(Double(w) - 2 * mx, Double(h) - 2 * my)
        // Bands by distance in from the frame's edge, in thousandths of its shorter side: 6 wide.
        let first = -60, width = 6, count = 20
        var bands = [[SIMD3<Double>]](repeating: [], count: count)
        for y in 0..<h {
            for x in 0..<w {
                let inset = min(Double(x) - mx, Double(y) - my, Double(w - 1 - x) - mx, Double(h - 1 - y) - my) / short * 1000
                let b = Int(((inset - Double(first)) / Double(width)).rounded(.down))
                guard b >= 0, b < count else { continue }
                let i = (y * w + x) * 4
                bands[b].append(SIMD3(Double(pixels[i]), Double(pixels[i + 1]), Double(pixels[i + 2])) / 255)
            }
        }
        func middle(_ v: [SIMD3<Double>]) -> SIMD3<Double>? {
            guard v.count > 20 else { return nil }
            func mid(_ k: Int) -> Double { v.map { $0[k] }.sorted()[v.count / 2] }
            return SIMD3(mid(0), mid(1), mid(2))
        }
        // The outermost two bands are wall, clear of the frame's shadow as far as the picture allows.
        guard let wall = middle(bands[0] + bands[1]) else { return nil }
        var best = wall, most = 0.0
        // From just inside the edge to 5% in.
        for b in 11..<count {
            guard let c = middle(bands[b]) else { continue }
            let d = simd_distance(c, wall)
            if d > most { most = d; best = c }
        }
        return (most < 0.08 ? wall : best, wall)
    }
}
