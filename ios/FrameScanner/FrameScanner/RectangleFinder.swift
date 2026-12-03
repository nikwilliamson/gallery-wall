import CoreGraphics
import Vision

/// Finds rectangles in a flat picture using Apple's detector.
enum RectangleFinder {
    /// Each rectangle as four points, each axis 0…1, with y running down.
    static func find(in gray: GrayImage) -> [[CGPoint]] {
        guard let image = gray.cgImage() else { return [] }
        let request = VNDetectRectanglesRequest()
        request.maximumObservations = 16
        request.minimumConfidence = 0.3
        request.minimumAspectRatio = 0.2
        request.minimumSize = 0.15
        request.quadratureTolerance = 15
        let handler = VNImageRequestHandler(cgImage: image, orientation: .up)
        do { try handler.perform([request]) } catch { return [] }
        return (request.results ?? []).map { o in
            [o.topLeft, o.topRight, o.bottomRight, o.bottomLeft].map { CGPoint(x: $0.x, y: 1 - $0.y) }
        }
    }
}
