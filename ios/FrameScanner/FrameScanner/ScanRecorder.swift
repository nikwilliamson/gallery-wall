import Foundation
import UIKit

/// Saves everything a scan took in, so the same scan can be replayed and studied later.
/// Kept in the app's Documents folder; only the twelve most recent scans are kept.
final class ScanRecorder {
    private let folder: URL
    private var handle: FileHandle?
    private var readings = 0
    private var keyframes = [[String: Any]]()
    private let maxReadings = 4500
    private var log: FileHandle?
    /// The flat surfaces ARKit had found by the end of the scan.
    var planes = [[String: Any]]()
    private let began = Date()

    init() {
        let root = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("scans")
        let stamp = ISO8601DateFormatter().string(from: Date()).replacingOccurrences(of: ":", with: "-")
        folder = root.appendingPathComponent(stamp)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let old = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
            for url in old.sorted(by: { $0.lastPathComponent > $1.lastPathComponent }).dropFirst(12) {
                try? FileManager.default.removeItem(at: url)
            }
        }
        let file = folder.appendingPathComponent("readings.bin")
        FileManager.default.createFile(atPath: file.path, contents: nil)
        handle = try? FileHandle(forWritingTo: file)
        let logFile = folder.appendingPathComponent("log.txt")
        FileManager.default.createFile(atPath: logFile.path, contents: nil)
        log = try? FileHandle(forWritingTo: logFile)
        note("scan started on \(Device.model)")
    }

    /// Adds a line to the scan's log, stamped with seconds since the scan began.
    func note(_ text: String) {
        let line = String(format: "%7.2f  %@\n", Date().timeIntervalSince(began), text)
        if let data = line.data(using: .utf8) { try? log?.write(contentsOf: data) }
    }

    /// One reading: width, height, lens numbers, camera position, then depth in quarter-millimetres
    /// with the confidence in the top two bits.
    func add(_ f: DepthFrame) {
        guard let handle, readings < maxReadings else { return }
        readings += 1
        var data = Data()
        var header: [Float] = [Float(f.width), Float(f.height), f.fx, f.fy, f.cx, f.cy]
        let t = f.transform
        for c in [t.columns.0, t.columns.1, t.columns.2, t.columns.3] { header += [c.x, c.y, c.z, c.w] }
        header.withUnsafeBytes { data.append(contentsOf: $0) }
        var packed = [UInt16](repeating: 0, count: f.depth.count)
        for i in 0..<f.depth.count {
            let z = f.depth[i]
            let q = z.isFinite && z > 0 ? min(Int(z * 4000), 16383) : 0
            packed[i] = UInt16(q) | (UInt16(min(f.confidence[i], 3)) << 14)
        }
        packed.withUnsafeBytes { data.append(contentsOf: $0) }
        try? handle.write(contentsOf: data)
    }

    func add(_ k: Keyframe) {
        guard let cg = k.gray.cgImage(), let jpeg = UIImage(cgImage: cg).jpegData(compressionQuality: 0.85) else { return }
        let name = String(format: "key-%03d.jpg", keyframes.count)
        try? jpeg.write(to: folder.appendingPathComponent(name))
        let t = k.transform
        var m = [Float]()
        for c in [t.columns.0, t.columns.1, t.columns.2, t.columns.3] { m += [c.x, c.y, c.z, c.w] }
        keyframes.append(["file": name, "fx": k.fx, "fy": k.fy, "cx": k.cx, "cy": k.cy, "transform": m, "afterReading": readings])
    }

    func finish(_ found: [FoundFrame]) {
        try? handle?.close()
        handle = nil
        note("finished: \(readings) readings, \(keyframes.count) camera pictures, \(found.count) found")
        for f in found {
            note(String(format: "  #%d %@ outer %.2f x %.2f, lidar %.2f x %.2f, opening %@, standoff %.2f, sides %d",
                        f.id, f.complete ? "complete" : "partial", f.outer.w, f.outer.h, f.lidar.w, f.lidar.h,
                        f.opening.map { String(format: "%.2f x %.2f", $0.w, $0.h) } ?? "none", f.standoffInches, f.sidesFromImage))
        }
        var results = [[String: Any]]()
        for f in found {
            var item: [String: Any] = [
                "id": f.id, "complete": f.complete, "outer": [f.outer.w, f.outer.h], "lidar": [f.lidar.w, f.lidar.h],
                "standoff": f.standoffInches, "sidesFromImage": f.sidesFromImage,
            ]
            if let o = f.opening { item["opening"] = [o.w, o.h] }
            if let cg = f.ortho?.cgImage(), let png = UIImage(cgImage: cg).pngData() {
                let name = "flat-\(f.id).png"
                try? png.write(to: folder.appendingPathComponent(name))
                item["flat"] = name
            }
            results.append(item)
        }
        let summary: [String: Any] = ["readings": readings, "keyframes": keyframes, "results": results, "planes": planes]
        note("ARKit surfaces: " + planes.map { "\($0["kind"] ?? "?") \(String(format: "%.1f x %.1f m", ($0["width"] as? Float) ?? 0, ($0["height"] as? Float) ?? 0))" }.joined(separator: ", "))
        if let data = try? JSONSerialization.data(withJSONObject: summary, options: [.prettyPrinted]) {
            try? data.write(to: folder.appendingPathComponent("scan.json"))
        }
        try? log?.close()
        log = nil
    }
}
