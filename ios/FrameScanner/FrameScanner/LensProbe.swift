import AVFoundation
import Combine

/// Reads the main camera's own calibration: its real scale and how its lens bends the picture.
/// ARKit does not pass this on, so it is read once here and saved to Documents/lens.json.
final class LensProbe: NSObject, ObservableObject, AVCaptureDepthDataOutputDelegate {
    @Published var status = ""
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "lens")
    private var samples = [[String: Any]]()
    private var device: AVCaptureDevice?
    private var began = Date()

    func run() {
        status = "Reading the lens…"
        queue.async { self.start() }
    }

    private func start() {
        guard let device = AVCaptureDevice.default(.builtInLiDARDepthCamera, for: .video, position: .back) else {
            return report("This phone has no LiDAR camera.")
        }
        // The same picture shape ARKit uses, with depth alongside.
        let formats = device.formats.filter { !$0.supportedDepthDataFormats.isEmpty }
        let wanted = formats.first { CMVideoFormatDescriptionGetDimensions($0.formatDescription).width == 1920 && CMVideoFormatDescriptionGetDimensions($0.formatDescription).height == 1440 } ?? formats.last
        guard let format = wanted, let depth = format.supportedDepthDataFormats.last,
              let input = try? AVCaptureDeviceInput(device: device) else {
            return report("Could not open the camera.")
        }
        session.beginConfiguration()
        guard session.canAddInput(input) else { return report("Could not open the camera.") }
        session.addInput(input)
        let output = AVCaptureDepthDataOutput()
        output.isFilteringEnabled = false
        guard session.canAddOutput(output) else { return report("Could not read depth.") }
        session.addOutput(output)
        output.setDelegate(self, callbackQueue: queue)
        do {
            try device.lockForConfiguration()
            device.activeFormat = format
            device.activeDepthDataFormat = depth
            device.unlockForConfiguration()
        } catch { return report("Could not set up the camera.") }
        session.commitConfiguration()
        self.device = device
        samples = []
        began = Date()
        session.startRunning()
    }

    func depthDataOutput(_ output: AVCaptureDepthDataOutput, didOutput depthData: AVDepthData, timestamp: CMTime, connection: AVCaptureConnection) {
        guard let c = depthData.cameraCalibrationData else { return }
        let age = Date().timeIntervalSince(began)
        // One sample every half second or so, for three seconds, so a change of focus shows up.
        guard age >= Double(samples.count) * 0.5 else { return }
        let m = c.intrinsicMatrix
        func floats(_ data: Data?) -> [Float] {
            guard let data else { return [] }
            return data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        }
        samples.append([
            "seconds": age,
            "fx": m.columns.0.x, "fy": m.columns.1.y, "cx": m.columns.2.x, "cy": m.columns.2.y,
            "referenceWidth": c.intrinsicMatrixReferenceDimensions.width, "referenceHeight": c.intrinsicMatrixReferenceDimensions.height,
            "pixelSizeMM": c.pixelSize,
            "distortionCentreX": c.lensDistortionCenter.x, "distortionCentreY": c.lensDistortionCenter.y,
            "distortionTable": floats(c.lensDistortionLookupTable),
            "inverseDistortionTable": floats(c.inverseLensDistortionLookupTable),
            "lensPosition": device?.lensPosition ?? -1,
            "depthWidth": CVPixelBufferGetWidth(depthData.depthDataMap), "depthHeight": CVPixelBufferGetHeight(depthData.depthDataMap),
            "accuracy": depthData.depthDataAccuracy == .absolute ? "absolute" : "relative",
        ])
        if samples.count >= 6 {
            session.stopRunning()
            for input in session.inputs { session.removeInput(input) }
            for out in session.outputs { session.removeOutput(out) }
            let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("lens.json")
            let body: [String: Any] = ["device": Device.model, "samples": samples]
            if let data = try? JSONSerialization.data(withJSONObject: body, options: [.prettyPrinted]) { try? data.write(to: url) }
            report("Lens read and saved. Plug the phone in.")
        }
    }

    private func report(_ text: String) {
        DispatchQueue.main.async { self.status = text }
    }
}
