import SwiftUI

private enum Kind: String, CaseIterable, Identifiable {
    case frame
    case tv
    case ignore
    var id: String { rawValue }
    var title: String {
        switch self {
        case .frame: return "Frame"
        case .tv: return "TV"
        case .ignore: return "Ignore"
        }
    }
}

/// What the person has said about one found item.
private struct Draft: Identifiable {
    let id: Int
    var found: FoundFrame
    var image: UIImage?
    var kind = Kind.frame
    var label = ""
    var tapeOuterW = ""
    var tapeOuterH = ""
    var tapeOpenW = ""
    var tapeOpenH = ""
    var note = ""
    var matches = [CatalogMatch]()
    /// The catalogue product chosen, by title. Empty means none.
    var chosen = ""
    var answered = false
    var matted = false
    var moulding = ""
    var finish = ""
}

/// Everything the scan found, to label, check against a tape, and save.
struct ReviewView: View {
    let hanging: Bool
    let single: Bool
    let source: String
    @ObservedObject var store: Store
    var onRescan: () -> Void
    var onSaved: () -> Void
    var onClose: () -> Void

    @State private var drafts: [Draft]
    @State private var present = ""

    init(found: [FoundFrame], hanging: Bool, single: Bool = false, source: String = ScanView.unsure, store: Store, onRescan: @escaping () -> Void, onSaved: @escaping () -> Void, onClose: @escaping () -> Void = {}) {
        self.hanging = hanging
        self.single = single
        self.source = source
        self.onClose = onClose
        self.store = store
        self.onRescan = onRescan
        self.onSaved = onSaved
        // Left to right, as they hang.
        let ordered = found.sorted { $0.centre.x < $1.centre.x }
        _drafts = State(initialValue: ordered.map { f in
            var d = Draft(id: f.id, found: f)
            // Things only partly seen start as ignored; the person can switch them on.
            if !f.complete { d.kind = .ignore }
            if let cg = f.ortho?.cgImage() { d.image = UIImage(cgImage: cg) }
            // Somewhere not in the catalogue: nothing to suggest.
            if source != ScanView.elsewhere {
                d.matches = Catalog.shared.matches(outer: f.outer, opening: f.opening, retailer: source == ScanView.unsure ? nil : source, tone: f.tone)
            }
            if let o = f.opening { d.matted = min(f.outer.w - o.w, f.outer.h - o.h) / 2 > Record.widestBareMoulding }
            return d
        })
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    if !single {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("How many frames and TVs are really on this wall?").font(.subheadline.bold())
                            TextField("Count them", text: $present).textFieldStyle(.roundedBorder).keyboardType(.numberPad)
                            Text("Used to report how many the scan found.").font(.footnote).foregroundStyle(.secondary)
                        }
                        Divider()
                    }
                    if drafts.isEmpty {
                        Text(single ? "No frame was measured. Scan again with the whole frame in view and some bare wall on every side of it." : "Nothing was found. Scan again from about 4 feet back, moving slowly, with each frame in view whole.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach($drafts) { $draft in
                        card($draft)
                        Divider()
                    }
                }
                .padding()
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(single ? "Measured" : "Found \(drafts.count)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Scan again", action: onRescan) }
                if single { ToolbarItem(placement: .principal) { Button("Finish", action: onClose) } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(single ? "Save & next" : "Save", action: save).disabled(drafts.allSatisfy { $0.kind == .ignore } && Int(present) == nil)
                }
            }
        }
    }

    @ViewBuilder private func card(_ draft: Binding<Draft>) -> some View {
        let d = draft.wrappedValue
        let f = d.found
        VStack(alignment: .leading, spacing: 10) {
            if let image = d.image {
                Image(uiImage: image)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .overlay {
                        GeometryReader { geo in
                            Canvas { ctx, _ in
                                outline(f.outerInOrtho, .yellow, in: &ctx, size: geo.size)
                                if d.kind == .frame, let o = f.openingInOrtho { outline(o, .cyan, in: &ctx, size: geo.size) }
                            }
                        }
                    }
                    .frame(maxHeight: 320)
                    .opacity(d.kind == .ignore ? 0.35 : 1)
            }
            if d.kind == .frame, let photo = f.photo {
                HStack(alignment: .top, spacing: 10) {
                    Image(uiImage: UIImage(cgImage: photo)).resizable().aspectRatio(contentMode: .fit).frame(maxHeight: 140).clipShape(RoundedRectangle(cornerRadius: 4))
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Photo for Salon").font(.subheadline.bold())
                        Text("What is in the opening, as Salon will show it." + (f.tone.map { " The frame looks \($0.title)." } ?? "")).font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            Picker("What is it", selection: draft.kind) {
                ForEach(Kind.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.segmented)

            if d.kind != .ignore {
                if !f.complete {
                    Text("The scan was not sure of this one: it saw only part of it, or saw it too briefly. Its size may be wrong.")
                        .font(.footnote).foregroundStyle(.orange)
                }
                sizeRow("Outer", f.outer, .yellow)
                if d.kind == .tv {
                    let diagonal = (f.outer.w * f.outer.w + f.outer.h * f.outer.h).squareRoot()
                    Text(String(format: "About a %.0f-inch TV, measured corner to corner across the whole set.", diagonal))
                        .font(.footnote).foregroundStyle(.secondary)
                } else if let o = f.opening {
                    sizeRow("Opening", o, .cyan)
                } else {
                    Text("No opening found.").font(.footnote).foregroundStyle(.secondary)
                }
                Text(String(format: "LiDAR alone: %@ · face %.2f in off the %@ · camera sharpened %d of 4 sides · measured %d times",
                            Inches.decimal(f.lidar), f.standoffInches, hanging ? "wall" : "surface", f.sidesFromImage, f.sightings))
                    .font(.caption).foregroundStyle(.secondary)

                if d.kind == .frame, f.opening != nil {
                    Toggle("Has a mat", isOn: draft.matted)
                    if d.matted {
                        HStack {
                            Text("Moulding width")
                            TextField("optional, e.g. 3/4", text: draft.moulding).textFieldStyle(.roundedBorder).keyboardType(.numbersAndPunctuation)
                        }
                        Text("The scan cannot tell moulding from mat. Without a width, Salon assumes 1 inch.").font(.footnote).foregroundStyle(.secondary)
                    }
                }
                if d.kind == .frame { suggestion(draft) }

                Text("Tape measure").font(.subheadline.bold())
                tapeRow("Outer", draft.tapeOuterW, draft.tapeOuterH, f.outer)
                if d.kind == .frame, let o = f.opening { tapeRow("Opening", draft.tapeOpenW, draft.tapeOpenH, o) }
                TextField("Name", text: draft.label).textFieldStyle(.roundedBorder)
                TextField("Note: glare, white mat…", text: draft.note).textFieldStyle(.roundedBorder)
            }
        }
    }

    /// Asks whether the frame is the closest catalogue product, with the other close ones to pick from.
    @ViewBuilder private func suggestion(_ draft: Binding<Draft>) -> some View {
        let d = draft.wrappedValue
        if let top = d.matches.first {
            VStack(alignment: .leading, spacing: 6) {
                if !d.chosen.isEmpty {
                    Label(d.chosen, systemImage: "checkmark.circle.fill").font(.footnote).foregroundStyle(.green)
                    Button("Not this one") {
                        draft.wrappedValue.chosen = ""
                        draft.wrappedValue.finish = ""
                        draft.wrappedValue.answered = false
                    }
                    .font(.footnote)
                } else if !d.answered, d.matches.count > 3 {
                    // Too many products share this size to guess which one it is.
                    Text("This size matches several listed frames").font(.subheadline.bold())
                    HStack {
                        Menu("Pick one") {
                            ForEach(d.matches) { m in
                                Button(m.entry.title) { choose(m, draft) }
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        Button("None of them") { draft.wrappedValue.answered = true }.buttonStyle(.bordered)
                    }
                } else if !d.answered {
                    Text("Is this the \(top.entry.title)?").font(.subheadline.bold())
                    Text("Listed at \(Inches.pair(top.entry.frame)) in" + (top.openingAgrees ? ", and the opening matches too." : ".") + (top.toneAgrees ? " The colour matches." : ""))
                        .font(.footnote).foregroundStyle(.secondary)
                    HStack {
                        Button("Yes") { choose(top, draft) }.buttonStyle(.borderedProminent)
                        if d.matches.count > 1 {
                            Menu("Something else") {
                                ForEach(d.matches.dropFirst()) { m in
                                    Button(m.entry.title) { choose(m, draft) }
                                }
                            }
                            .buttonStyle(.bordered)
                        }
                        Button("No") { draft.wrappedValue.answered = true }.buttonStyle(.bordered)
                    }
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
        }
    }

    private func choose(_ match: CatalogMatch, _ draft: Binding<Draft>) {
        draft.wrappedValue.chosen = match.entry.title
        draft.wrappedValue.finish = match.entry.finish
        draft.wrappedValue.answered = true
        if draft.wrappedValue.label.isEmpty { draft.wrappedValue.label = match.entry.title }
    }

    private func outline(_ pts: [CGPoint], _ color: Color, in ctx: inout GraphicsContext, size: CGSize) {
        guard pts.count == 4 else { return }
        var path = Path()
        path.addLines(pts.map { CGPoint(x: $0.x * size.width, y: $0.y * size.height) })
        path.closeSubpath()
        ctx.stroke(path, with: .color(color), lineWidth: 1.5)
    }

    private func sizeRow(_ title: String, _ s: SizeIn, _ color: Color) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Circle().fill(color).frame(width: 10, height: 10)
            Text(title).frame(width: 74, alignment: .leading)
            VStack(alignment: .leading) {
                Text(Inches.pair(s) + " in").font(.title3.monospacedDigit().bold())
                Text(Inches.decimal(s)).font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
            }
        }
    }

    private func tapeRow(_ title: String, _ w: Binding<String>, _ h: Binding<String>, _ measured: SizeIn) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).frame(width: 74, alignment: .leading)
                TextField("width", text: w).textFieldStyle(.roundedBorder).keyboardType(.numbersAndPunctuation)
                Text("×")
                TextField("height", text: h).textFieldStyle(.roundedBorder).keyboardType(.numbersAndPunctuation)
            }
            if let tw = Inches.parse(w.wrappedValue), let th = Inches.parse(h.wrappedValue) {
                let worst = max(abs(measured.w - tw), abs(measured.h - th))
                Text("Scan is off by \(Inches.error(measured.w, tw)) wide, \(Inches.error(measured.h, th)) high")
                    .font(.footnote)
                    .foregroundStyle(worst <= 0.125 ? .green : .orange)
                    .padding(.leading, 82)
            }
        }
    }

    private func pair(_ w: String, _ h: String) -> SizeIn? {
        guard let a = Inches.parse(w), let b = Inches.parse(h) else { return nil }
        return SizeIn(w: a, h: b)
    }

    private func save() {
        var number = store.records.count
        var saved = [Record]()
        for d in drafts where d.kind != .ignore {
            number += 1
            let f = d.found
            let isFrame = d.kind == .frame
            let id = UUID()
            var photoName: String?
            if isFrame, let photo = f.photo, let jpeg = UIImage(cgImage: photo).jpegData(compressionQuality: 0.8) {
                let name = "\(id.uuidString).jpg"
                if (try? jpeg.write(to: Store.photos.appendingPathComponent(name), options: .atomic)) != nil { photoName = name }
            }
            saved.append(Record(
                id: id,
                label: d.label.isEmpty ? "\(isFrame ? "Frame" : "TV") \(number)" : d.label,
                placement: hanging ? .hanging : .lying,
                hasOpening: isFrame && f.opening != nil,
                outer: f.outer,
                opening: isFrame ? f.opening : nil,
                outerWholePlane: nil,
                outerBackgroundPlane: nil,
                faceSource: "sweep",
                distanceIn: 0,
                tiltDeg: 0,
                standoffIn: f.standoffInches,
                fitRmsIn: 0,
                fitPoints: 0,
                imageWidth: f.ortho?.width ?? 0,
                imageHeight: f.ortho?.height ?? 0,
                foundOuter: true,
                foundInner: f.opening != nil,
                tapeOuter: pair(d.tapeOuterW, d.tapeOuterH),
                tapeOpening: isFrame ? pair(d.tapeOpenW, d.tapeOpenH) : nil,
                note: f.complete ? d.note : (d.note.isEmpty ? "partly scanned" : d.note + " (partly scanned)"),
                device: Device.model,
                kind: d.kind.rawValue,
                outerLidar: f.lidar,
                sidesFromImage: f.sidesFromImage,
                catalog: d.chosen.isEmpty ? nil : d.chosen,
                matted: isFrame && f.opening != nil ? d.matted : nil,
                mouldingIn: isFrame && d.matted ? Inches.parse(d.moulding) : nil,
                photo: photoName,
                tone: isFrame ? f.tone?.rawValue : nil,
                source: single ? source : nil,
                finish: d.finish.isEmpty ? nil : d.finish
            ))
        }
        store.records.insert(contentsOf: saved.reversed(), at: 0)
        if let count = Int(present.trimmingCharacters(in: .whitespaces)), count > 0 {
            store.walls.append(WallScan(present: count, found: min(saved.count, count)))
        }
        onSaved()
    }
}
