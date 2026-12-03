import Foundation

/// One product from the frame catalogue.
struct CatalogEntry {
    var retailer: String
    var product: String
    var finish: String
    var size: String
    var frame: SizeIn
    var art: SizeIn?
    var matOpening: SizeIn?

    var title: String {
        var name = product.lowercased().hasPrefix(retailer.lowercased()) ? product : "\(retailer) \(product)"
        if !finish.isEmpty, !name.lowercased().contains(finish.lowercased()) { name += ", \(finish)" }
        if !size.isEmpty { name += ", \(size)" }
        return name
    }
}

struct CatalogMatch: Identifiable {
    var entry: CatalogEntry
    /// Largest difference between the scan and the listing, inches.
    var off: Double
    var openingAgrees: Bool
    /// The listing's finish is the colour the camera saw.
    var toneAgrees = false
    var toneClashes = false
    /// Lower is a better match.
    var rank: Double { off - (openingAgrees ? 0.3 : 0) - (toneAgrees ? 0.25 : 0) + (toneClashes ? 0.25 : 0) }
    var id: String { entry.title }
}

/// The retail frames listed in frameInventory.csv, and matching a scanned frame against them.
final class Catalog {
    static let shared = Catalog()
    let entries: [CatalogEntry]

    private init() {
        guard let url = Bundle.main.url(forResource: "frameInventory", withExtension: "csv"),
              let text = try? String(contentsOf: url, encoding: .utf8) else {
            entries = []
            return
        }
        entries = Catalog.parse(text)
    }

    /// The retailers in the catalogue, by name.
    var retailers: [String] { Array(Set(entries.map(\.retailer))).sorted() }

    /// Products whose listed outer size is within about a third of an inch of the scan, best first:
    /// closest in size, with a listing whose opening and colour agree ahead of one that is a little
    /// closer. `retailer` keeps it to one shop; `tone` is the moulding's colour as the camera saw it.
    func matches(outer: SizeIn, opening: SizeIn?, retailer: String? = nil, tone: FrameTone? = nil) -> [CatalogMatch] {
        var out = [CatalogMatch]()
        var seen = Set<String>()
        for e in entries {
            if let retailer, e.retailer != retailer { continue }
            let off = Catalog.difference(e.frame, outer)
            guard off <= 0.35 else { continue }
            var agrees = false
            if let opening {
                for listed in [e.matOpening, e.art].compactMap({ $0 }) where Catalog.difference(listed, opening) <= 0.45 { agrees = true }
            }
            var match = CatalogMatch(entry: e, off: off, openingAgrees: agrees)
            let listed = FrameTone(finish: e.finish)
            match.toneAgrees = tone != nil && tone != .other && listed == tone
            match.toneClashes = tone != nil && tone != .other && listed != nil && listed != tone
            if seen.insert(match.id).inserted { out.append(match) }
        }
        out.sort { $0.rank < $1.rank }
        return Array(out.prefix(8))
    }

    /// The larger of the width and height differences, trying the listing both ways up.
    static func difference(_ a: SizeIn, _ b: SizeIn) -> Double {
        min(max(abs(a.w - b.w), abs(a.h - b.h)), max(abs(a.w - b.h), abs(a.h - b.w)))
    }

    static func pair(_ text: String) -> SizeIn? {
        let parts = text.lowercased().split(separator: "x").map { $0.trimmingCharacters(in: .whitespaces) }
        guard parts.count == 2, let w = Double(parts[0]), let h = Double(parts[1]) else { return nil }
        return SizeIn(w: w, h: h)
    }

    static func parse(_ text: String) -> [CatalogEntry] {
        let rows = table(text)
        guard let header = rows.first else { return [] }
        func column(_ name: String) -> Int? { header.firstIndex { $0.trimmingCharacters(in: .whitespaces).hasPrefix(name) } }
        guard let retailer = column("Retailer"), let product = column("Product"), let finish = column("Finish"), let size = column("Size"),
              let frameW = column("Frame W"), let frameH = column("Frame H") else { return [] }
        let artW = column("Art W"), artH = column("Art H"), mat = column("Mat opening")
        var out = [CatalogEntry]()
        for row in rows.dropFirst() {
            func cell(_ i: Int?) -> String { i.flatMap { $0 < row.count ? row[$0].trimmingCharacters(in: .whitespaces) : nil } ?? "" }
            guard let w = Double(cell(frameW)), let h = Double(cell(frameH)), w > 0, h > 0 else { continue }
            var art: SizeIn?
            if let aw = Double(cell(artW)), let ah = Double(cell(artH)) { art = SizeIn(w: aw, h: ah) }
            out.append(CatalogEntry(
                retailer: cell(retailer), product: cell(product), finish: cell(finish), size: cell(size),
                frame: SizeIn(w: w, h: h), art: art, matOpening: pair(cell(mat))
            ))
        }
        return out
    }

    /// Splits CSV text into rows of cells, honouring quoted cells.
    static func table(_ text: String) -> [[String]] {
        var rows = [[String]]()
        var row = [String]()
        var cell = ""
        var quoted = false
        var chars = Array(text)
        if chars.first == "\u{FEFF}" { chars.removeFirst() }
        var i = 0
        while i < chars.count {
            let c = chars[i]
            if quoted {
                if c == "\"" {
                    if i + 1 < chars.count, chars[i + 1] == "\"" {
                        cell.append("\"")
                        i += 1
                    } else {
                        quoted = false
                    }
                } else {
                    cell.append(c)
                }
            } else if c == "\"" {
                quoted = true
            } else if c == "," {
                row.append(cell)
                cell = ""
            } else if c == "\n" || c == "\r\n" || c == "\r" {
                row.append(cell)
                cell = ""
                if row.contains(where: { !$0.isEmpty }) { rows.append(row) }
                row = []
            } else {
                cell.append(c)
            }
            i += 1
        }
        row.append(cell)
        if row.contains(where: { !$0.isEmpty }) { rows.append(row) }
        return rows
    }
}
