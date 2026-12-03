import SwiftUI

@main
struct FrameScannerApp: App {
    @StateObject private var store = Store()

    var body: some Scene {
        WindowGroup {
            ResultsView(store: store)
        }
    }
}

/// The list of scanned frames, how they compare with the tape, and the way into a scan.
struct ResultsView: View {
    @ObservedObject var store: Store
    @State private var scanning = false
    @State private var scanningOne = false
    @StateObject private var lens = LensProbe()
    @State private var exportURL: URL?
    @State private var salonURL: URL?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(spacing: 10) {
                        Button {
                            scanningOne = true
                        } label: {
                            Label("Scan a frame", systemImage: "viewfinder")
                                .font(.headline)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        }
                        .buttonStyle(.borderedProminent)
                        Text("One frame at a time, measured closely. Most accurate.").font(.footnote).foregroundStyle(.secondary)
                        Button {
                            scanning = true
                        } label: {
                            Label("Scan a whole wall", systemImage: "rectangle.3.group")
                                .font(.headline)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                        }
                        .buttonStyle(.bordered)
                        Text("Sweep across the wall to find everything on it. Quicker, less exact.").font(.footnote).foregroundStyle(.secondary)
                        Button("Read the lens") { lens.run() }
                            .buttonStyle(.bordered)
                        Text(lens.status.isEmpty ? "A one-off check of this phone's camera, for tuning. Takes three seconds." : lens.status).font(.footnote).foregroundStyle(.secondary)
                    }
                    .listRowBackground(Color.clear)
                }
                summary
                Section("Frames (\(store.records.count))") {
                    if store.records.isEmpty {
                        Text("Nothing scanned yet.").foregroundStyle(.secondary)
                    }
                    ForEach(store.records) { record in
                        NavigationLink {
                            RecordView(store: store, id: record.id)
                        } label: {
                            row(record)
                        }
                    }
                    .onDelete { store.records.remove(atOffsets: $0) }
                }
            }
            .navigationTitle("Frame Scanner")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    if let exportURL {
                        Menu {
                            if let salonURL {
                                ShareLink(item: salonURL) { Label("Send frames to Salon", systemImage: "rectangle.on.rectangle") }
                            }
                            ShareLink(item: exportURL) { Label("Spreadsheet with tape checks", systemImage: "tablecells") }
                        } label: {
                            Label("Export", systemImage: "square.and.arrow.up")
                        }
                    }
                }
            }
            .onAppear { refreshExports() }
            .onChange(of: store.records.count) { refreshExports() }
            .onChange(of: store.records.map { "\($0.label)|\($0.matted.map(String.init) ?? "")|\($0.mouldingIn ?? 0)|\($0.skipExport == true)|\($0.photo ?? "")" }) { refreshExports() }
            .fullScreenCover(isPresented: $scanningOne) {
                ScanView(store: store, single: true) {
                    scanningOne = false
                    refreshExports()
                }
            }
            .fullScreenCover(isPresented: $scanning) {
                ScanView(store: store) {
                    scanning = false
                    refreshExports()
                }
            }
        }
    }

    private func refreshExports() {
        exportURL = store.csvFile()
        salonURL = store.salonFile()
    }

    @ViewBuilder private var summary: some View {
        if !store.walls.isEmpty {
            let present = store.walls.reduce(0) { $0 + $1.present }, found = store.walls.reduce(0) { $0 + $1.found }
            Section("Found on the wall") {
                LabeledContent("Frames and TVs found", value: "\(found) of \(present)")
                Text("Across \(store.walls.count) wall scan\(store.walls.count == 1 ? "" : "s"). A frame the scan missed counts against it here, even though it has no measurement to check.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        let face = store.framesWithin(0.125, { $0.outer }, tape: { $0.tapeOuter })
        if face.total > 0 {
            Section("Accuracy against the tape") {
                LabeledContent("Frames with outer size within 1/8\"", value: "\(face.pass) of \(face.total)")
                tallyRow("Outer", store.tally({ $0.outer }, tape: { $0.tapeOuter }))
                tallyRow("Outer, LiDAR alone", store.tally({ $0.outerLidar }, tape: { $0.tapeOuter }))
                tallyRow("Opening", store.tally({ $0.opening }, tape: { $0.tapeOpening }))
                Text("Each row counts single measurements (a width or a height): how many were within 1/16\", 1/8\", 1/4\", or worse. The target is 9 of 10 frames within 1/8\".")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder private func tallyRow(_ title: String, _ t: Tally) -> some View {
        if t.total > 0 {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                Text("≤1/16: \(t.within16)   ≤1/8: \(t.within8)   ≤1/4: \(t.within4)   worse: \(t.worse)")
                    .font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
            }
        }
    }

    private func row(_ r: Record) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(r.label).font(.headline).foregroundStyle(r.skipExport == true ? .secondary : .primary)
            Text("Outer \(Inches.pair(r.outer))" + (r.opening.map { " · opens \(Inches.pair($0))" } ?? ""))
                .font(.subheadline.monospacedDigit())
            if let t = r.tapeOuter {
                let worst = max(abs(r.outer.w - t.w), abs(r.outer.h - t.h))
                Text("Tape \(Inches.pair(t)) · off by \(Inches.error(r.outer.w, t.w)), \(Inches.error(r.outer.h, t.h))")
                    .font(.footnote.monospacedDigit())
                    .foregroundStyle(worst <= 0.125 ? .green : .orange)
            } else {
                Text("\(r.placement.title) · not checked against a tape").font(.footnote).foregroundStyle(.secondary)
            }
        }
    }
}

/// One saved frame. The tape values can be added or corrected here.
struct RecordView: View {
    @ObservedObject var store: Store
    let id: UUID
    @State private var outerW = ""
    @State private var outerH = ""
    @State private var openW = ""
    @State private var openH = ""
    @State private var loaded = false
    @State private var name = ""
    @State private var moulding = ""

    private var record: Record? { store.records.first { $0.id == id } }

    var body: some View {
        Form {
            if let r = record {
                Section("For Salon") {
                    if let name = r.photo, let image = UIImage(contentsOfFile: Store.photos.appendingPathComponent(name).path) {
                        Image(uiImage: image).resizable().aspectRatio(contentMode: .fit).frame(maxHeight: 220).frame(maxWidth: .infinity)
                        Button("Remove photo", role: .destructive) { update { $0.photo = nil } }
                    }
                    TextField("Name", text: $name)
                        .onChange(of: name) { update { $0.label = name.isEmpty ? $0.label : name } }
                    Toggle("Send to Salon", isOn: Binding(get: { r.skipExport != true }, set: { on in update { $0.skipExport = !on } }))
                    if r.kind != "tv", r.opening != nil {
                        Toggle("Has a mat", isOn: Binding(get: { r.hasMat }, set: { on in update { $0.matted = on } }))
                        if r.hasMat {
                            HStack {
                                Text("Moulding width")
                                TextField("optional, e.g. 3/4", text: $moulding).keyboardType(.numbersAndPunctuation).multilineTextAlignment(.trailing)
                                    .onChange(of: moulding) { update { $0.mouldingIn = Inches.parse(moulding) } }
                            }
                        }
                    }
                }
                Section("Scan") {
                    LabeledContent("Outer", value: Inches.pair(r.outer))
                    LabeledContent("Outer, decimal", value: Inches.decimal(r.outer))
                    if let o = r.opening {
                        LabeledContent("Opening", value: Inches.pair(o))
                        LabeledContent("Opening, decimal", value: Inches.decimal(o))
                    }
                    if let l = r.outerLidar { LabeledContent("Outer, LiDAR alone", value: Inches.decimal(l)) }
                    if let c = r.catalog { LabeledContent("Matched to", value: c) }
                    if let s = r.source { LabeledContent("From", value: s) }
                    if let t = r.tone, let tone = FrameTone(rawValue: t) { LabeledContent("Frame colour seen", value: tone.title) }
                }
                Section("Tape measure") {
                    HStack {
                        Text("Outer").frame(width: 74, alignment: .leading)
                        TextField("width", text: $outerW).keyboardType(.numbersAndPunctuation)
                        Text("×")
                        TextField("height", text: $outerH).keyboardType(.numbersAndPunctuation)
                    }
                    if r.hasOpening {
                        HStack {
                            Text("Opening").frame(width: 74, alignment: .leading)
                            TextField("width", text: $openW).keyboardType(.numbersAndPunctuation)
                            Text("×")
                            TextField("height", text: $openH).keyboardType(.numbersAndPunctuation)
                        }
                    }
                    Button("Save tape values", action: saveTape)
                }
                Section("Conditions") {
                    LabeledContent("Where", value: r.placement.title)
                    LabeledContent("Kind", value: r.kind == "tv" ? "TV" : "Frame")
                    if let s = r.standoffIn { LabeledContent("Face off the surface", value: String(format: "%.2f in", s)) }
                    if let n = r.sidesFromImage { LabeledContent("Sides sharpened by camera", value: "\(n) of 4") }
                    if !r.note.isEmpty { LabeledContent("Note", value: r.note) }
                }
            }
        }
        .navigationTitle(record?.label ?? "Frame")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            guard !loaded, let r = record else { return }
            loaded = true
            name = r.label
            if let m = r.mouldingIn { moulding = Inches.fraction(m) }
            if let t = r.tapeOuter { outerW = Inches.fraction(t.w); outerH = Inches.fraction(t.h) }
            if let t = r.tapeOpening { openW = Inches.fraction(t.w); openH = Inches.fraction(t.h) }
        }
    }

    private func update(_ change: (inout Record) -> Void) {
        guard let i = store.records.firstIndex(where: { $0.id == id }) else { return }
        change(&store.records[i])
    }

    private func saveTape() {
        guard let i = store.records.firstIndex(where: { $0.id == id }) else { return }
        if let w = Inches.parse(outerW), let h = Inches.parse(outerH) { store.records[i].tapeOuter = SizeIn(w: w, h: h) }
        if let w = Inches.parse(openW), let h = Inches.parse(openH) { store.records[i].tapeOpening = SizeIn(w: w, h: h) }
    }
}
