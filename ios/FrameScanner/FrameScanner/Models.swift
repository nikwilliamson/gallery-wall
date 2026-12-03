import Foundation
import UIKit

enum Placement: String, Codable, CaseIterable, Identifiable {
    case lying
    case hanging
    var id: String { rawValue }
    var title: String { self == .lying ? "Lying down" : "Hanging" }
}

struct SizeIn: Codable, Equatable {
    var w: Double
    var h: Double
}

/// One scanned frame, with what the scan measured and what a tape measure said.
struct Record: Codable, Identifiable {
    var id = UUID()
    var date = Date()
    var label: String
    var placement: Placement
    var hasOpening: Bool
    /// Measured on the frame's face.
    var outer: SizeIn
    var opening: SizeIn?
    /// The same outer corners measured on two other planes, to compare methods.
    var outerWholePlane: SizeIn?
    var outerBackgroundPlane: SizeIn?
    var faceSource: String
    var distanceIn: Double
    var tiltDeg: Double
    var standoffIn: Double?
    var fitRmsIn: Double
    var fitPoints: Int
    var imageWidth: Int
    var imageHeight: Int
    var foundOuter: Bool
    var foundInner: Bool
    var tapeOuter: SizeIn?
    var tapeOpening: SizeIn?
    var note: String
    var device: String
    /// "frame" or "tv". Missing on records from the first version.
    var kind: String?
    /// Outer size from LiDAR alone, before the camera picture sharpened it.
    var outerLidar: SizeIn?
    /// How many of the four outer sides the camera picture sharpened.
    var sidesFromImage: Int?
    /// The catalogue product the person agreed this is.
    var catalog: String?
    /// Whether there is a mat between the moulding and the opening, as the person said. Nil: not asked.
    var matted: Bool?
    /// The moulding's width as the person typed it, inches. Only needed under a mat.
    var mouldingIn: Double?
    /// False keeps this scan out of the file sent to Salon (a repeat or a test). Nil counts as true.
    var skipExport: Bool?
    /// File name of the colour photo of what is in the opening, in Documents/photos.
    var photo: String?
    /// The moulding's colour as the camera saw it: a `FrameTone`.
    var tone: String?
    /// Where the person said the frame came from.
    var source: String?
    /// The finish of the catalogue product the person agreed this is.
    var finish: String?

    /// The strip between the outer edge and the opening, inches: moulding, or moulding and mat.
    var strip: Double? {
        guard let o = opening else { return nil }
        return min(outer.w - o.w, outer.h - o.h) / 2
    }
    /// The person's answer, or a guess from the strip's width: over 1 3/4 in is taken to include a mat.
    var hasMat: Bool { matted ?? ((strip ?? 0) > Record.widestBareMoulding) }
    static let widestBareMoulding = 1.75
}

enum Inches {
    /// "17 5/8" from 17.625, to the nearest sixteenth.
    static func fraction(_ value: Double) -> String {
        let sixteenths = Int((abs(value) * 16).rounded())
        let whole = sixteenths / 16
        var num = sixteenths % 16
        var den = 16
        while num != 0 && num % 2 == 0 { num /= 2; den /= 2 }
        let sign = value < 0 && sixteenths != 0 ? "-" : ""
        if num == 0 { return "\(sign)\(whole)" }
        if whole == 0 { return "\(sign)\(num)/\(den)" }
        return "\(sign)\(whole) \(num)/\(den)"
    }

    static func pair(_ s: SizeIn) -> String { "\(fraction(s.w)) × \(fraction(s.h))" }

    static func decimal(_ s: SizeIn) -> String { String(format: "%.3f × %.3f", s.w, s.h) }

    /// Accepts "17.625", "17 5/8", "17-5/8" and "5/8".
    static func parse(_ text: String) -> Double? {
        let cleaned = text.replacingOccurrences(of: "\"", with: "").replacingOccurrences(of: "-", with: " ")
        let parts = cleaned.split(separator: " ").map(String.init)
        guard !parts.isEmpty, parts.count <= 2 else { return nil }
        var total = 0.0
        for part in parts {
            if part.contains("/") {
                let f = part.split(separator: "/")
                guard f.count == 2, let n = Double(f[0]), let d = Double(f[1]), d != 0 else { return nil }
                total += n / d
            } else {
                guard let v = Double(part.replacingOccurrences(of: ",", with: ".")) else { return nil }
                total += v
            }
        }
        return total > 0 ? total : nil
    }

    /// Signed error in sixteenths, as "+3/16" or "exact".
    static func error(_ measured: Double, _ tape: Double) -> String {
        let diff = measured - tape
        let sixteenths = Int((diff * 16).rounded())
        if sixteenths == 0 { return "exact" }
        return (diff > 0 ? "+" : "-") + fraction(abs(diff))
    }
}

/// How many checked measurements landed within each tolerance.
struct Tally {
    var within16 = 0
    var within8 = 0
    var within4 = 0
    var worse = 0
    var total: Int { within16 + within8 + within4 + worse }
    var passing: Int { within16 + within8 }

    mutating func add(_ error: Double) {
        let e = abs(error)
        if e <= 0.0625 { within16 += 1 } else if e <= 0.125 { within8 += 1 } else if e <= 0.25 { within4 += 1 } else { worse += 1 }
    }
}

/// One scan of a wall: how many things were really there, and how many the scan found and the person kept.
struct WallScan: Codable, Identifiable {
    var id = UUID()
    var date = Date()
    var present: Int
    var found: Int
}

final class Store: ObservableObject {
    /// Where artwork photos are kept.
    static var photos: URL {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("photos")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    @Published var records: [Record] = [] { didSet { save() } }
    @Published var walls: [WallScan] = [] { didSet { saveWalls() } }

    private let wallsURL: URL = {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("walls.json")
    }()

    private func saveWalls() {
        if let data = try? JSONEncoder().encode(walls) { try? data.write(to: wallsURL, options: .atomic) }
    }

    private let url: URL = {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        return dir.appendingPathComponent("records.json")
    }()

    init() {
        if let data = try? Data(contentsOf: url), let saved = try? JSONDecoder().decode([Record].self, from: data) {
            records = saved
        }
        if let data = try? Data(contentsOf: wallsURL), let saved = try? JSONDecoder().decode([WallScan].self, from: data) {
            walls = saved
        }
    }

    private func save() {
        if let data = try? JSONEncoder().encode(records) { try? data.write(to: url, options: .atomic) }
    }

    /// Frames count as passing when both sides are within 1/8".
    func framesWithin(_ tolerance: Double, _ pick: (Record) -> SizeIn?, tape: (Record) -> SizeIn?) -> (pass: Int, total: Int) {
        var pass = 0, total = 0
        for r in records {
            guard let m = pick(r), let t = tape(r) else { continue }
            total += 1
            if abs(m.w - t.w) <= tolerance && abs(m.h - t.h) <= tolerance { pass += 1 }
        }
        return (pass, total)
    }

    func tally(_ pick: (Record) -> SizeIn?, tape: (Record) -> SizeIn?) -> Tally {
        var t = Tally()
        for r in records {
            guard let m = pick(r), let truth = tape(r) else { continue }
            t.add(m.w - truth.w)
            t.add(m.h - truth.h)
        }
        return t
    }

    /// Every frame in the list as one file the Salon web app imports (File, Import JSON…).
    /// Sizes are inches. The format is read by `apps/web/src/doc/scanImport.ts`.
    func salonFile() -> URL? {
        let chosen = records.filter { $0.skipExport != true }
        guard !chosen.isEmpty else { return nil }
        func size(_ s: SizeIn) -> [String: Double] { ["w": (s.w * 1000).rounded() / 1000, "h": (s.h * 1000).rounded() / 1000] }
        let iso = ISO8601DateFormatter()
        // Oldest first, so they land on the wall in the order they were scanned.
        let frames: [[String: Any]] = chosen.reversed().map { r in
            var frame: [String: Any] = ["label": r.label, "kind": r.kind == "tv" ? "tv" : "frame", "outer": size(r.outer), "scannedAt": iso.string(from: r.date)]
            if let opening = r.opening {
                frame["opening"] = size(opening)
                if let matted = r.matted { frame["matted"] = matted }
                if r.hasMat, let m = r.mouldingIn, m > 0 { frame["moulding"] = m }
                if let name = r.photo, let data = try? Data(contentsOf: Store.photos.appendingPathComponent(name)) {
                    frame["photo"] = "data:image/jpeg;base64," + data.base64EncodedString()
                }
            }
            // The listing's finish when the frame was matched to one, or else the colour the camera saw.
            if let finish = r.finish, !finish.isEmpty { frame["finish"] = finish } else if let tone = r.tone, tone != "other" { frame["finish"] = tone == "wood" ? "oak" : tone }
            if let source = r.source { frame["source"] = source }
            if let product = r.catalog { frame["product"] = product }
            if let depth = r.standoffIn, depth > 0 { frame["depth"] = (depth * 1000).rounded() / 1000 }
            return frame
        }
        let file: [String: Any] = ["format": "salon-scan", "version": 1, "createdAt": iso.string(from: Date()), "frames": frames]
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("Scanned frames.json")
        guard let data = try? JSONSerialization.data(withJSONObject: file, options: [.prettyPrinted, .sortedKeys]) else { return nil }
        do {
            try data.write(to: out, options: .atomic)
            return out
        } catch {
            return nil
        }
    }

    func csvFile() -> URL? {
        func f(_ v: Double?) -> String { v.map { String(format: "%.4f", $0) } ?? "" }
        func q(_ s: String) -> String { "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\"" }
        var lines = [
            "date,label,placement,has_opening,outer_w,outer_h,opening_w,opening_h,tape_outer_w,tape_outer_h,tape_opening_w,tape_opening_h,"
                + "outer_whole_w,outer_whole_h,outer_background_w,outer_background_h,face_source,distance_in,tilt_deg,standoff_in,fit_rms_in,fit_points,"
                + "image_w,image_h,auto_outer,auto_opening,device,note,kind,outer_lidar_w,outer_lidar_h,sides_from_image,catalog",
        ]
        let iso = ISO8601DateFormatter()
        for r in records {
            let row: [String] = [
                iso.string(from: r.date), q(r.label), r.placement.rawValue, r.hasOpening ? "1" : "0",
                f(r.outer.w), f(r.outer.h), f(r.opening?.w), f(r.opening?.h),
                f(r.tapeOuter?.w), f(r.tapeOuter?.h), f(r.tapeOpening?.w), f(r.tapeOpening?.h),
                f(r.outerWholePlane?.w), f(r.outerWholePlane?.h), f(r.outerBackgroundPlane?.w), f(r.outerBackgroundPlane?.h),
                r.faceSource, f(r.distanceIn), f(r.tiltDeg), f(r.standoffIn), f(r.fitRmsIn), String(r.fitPoints),
                String(r.imageWidth), String(r.imageHeight), r.foundOuter ? "1" : "0", r.foundInner ? "1" : "0", q(r.device), q(r.note),
                r.kind ?? "", f(r.outerLidar?.w), f(r.outerLidar?.h), r.sidesFromImage.map(String.init) ?? "", q(r.catalog ?? ""),
            ]
            lines.append(row.joined(separator: ","))
        }
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("frame-scans.csv")
        do {
            try lines.joined(separator: "\n").write(to: out, atomically: true, encoding: .utf8)
            return out
        } catch {
            return nil
        }
    }
}

enum Device {
    static let model: String = {
        var size = 0
        sysctlbyname("hw.machine", nil, &size, nil, 0)
        var machine = [CChar](repeating: 0, count: size)
        sysctlbyname("hw.machine", &machine, &size, nil, 0)
        return String(cString: machine) + " iOS " + UIDevice.current.systemVersion
    }()
}
