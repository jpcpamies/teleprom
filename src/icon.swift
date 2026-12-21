// Builds the app icon as an .iconset:  swiftc icon.swift -o icon && ./icon AppIcon.iconset
// Style (same family as Cafeína): white tile; main shape filled with a vertical
// lilac → periwinkle → strong blue gradient, no shadow behind it; details in translucent white "glass".
// TeleProm: the shape is a prompter screen, the glass details are the word "Tele"
// and a karaoke bar under it (the left part already "read").
import AppKit
import CoreText

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: a)
}

/// Outline of a string set in the rounded system font, with its bounding box centred on `center`.
func textPath(_ s: String, size: CGFloat, center: CGPoint) -> CGPath {
    var font = NSFont.systemFont(ofSize: size, weight: .heavy)
    if let d = font.fontDescriptor.withDesign(.rounded), let f = NSFont(descriptor: d, size: size) { font = f }
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: s, attributes: [.font: font, .kern: -size * 0.02]))
    let raw = CGMutablePath()
    for run in CTLineGetGlyphRuns(line) as! [CTRun] {
        let n = CTRunGetGlyphCount(run)
        var glyphs = [CGGlyph](repeating: 0, count: n)
        var pos = [CGPoint](repeating: .zero, count: n)
        CTRunGetGlyphs(run, CFRange(location: 0, length: 0), &glyphs)
        CTRunGetPositions(run, CFRange(location: 0, length: 0), &pos)
        let runFont = (CTRunGetAttributes(run) as NSDictionary)[kCTFontAttributeName as String] as! CTFont
        for i in 0..<n {
            if let g = CTFontCreatePathForGlyph(runFont, glyphs[i], nil) {
                raw.addPath(g, transform: CGAffineTransform(translationX: pos[i].x, y: pos[i].y))
            }
        }
    }
    let b = raw.boundingBoxOfPath
    var t = CGAffineTransform(translationX: center.x - b.midX, y: center.y - b.midY)
    return raw.copy(using: &t)!
}

/// Draws the icon on a 1024×1024 canvas (y up).
func drawIcon(_ c: CGContext) {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    func gradient(_ colors: [CGColor], _ locs: [CGFloat]) -> CGGradient {
        CGGradient(colorsSpace: space, colors: colors as CFArray, locations: locs)!
    }

    // 1. Tile: macOS grid (824 px square, 100 px margin), white → very light gray, hairline edge, faint shadow.
    let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
    let tilePath = CGPath(roundedRect: tile, cornerWidth: 185, cornerHeight: 185, transform: nil)
    c.saveGState()
    c.setShadow(offset: CGSize(width: 0, height: -6), blur: 18, color: rgb(0x000000, 0.18))
    c.addPath(tilePath); c.setFillColor(rgb(0xFFFFFF)); c.fillPath()
    c.restoreGState()
    c.saveGState(); c.addPath(tilePath); c.clip()
    c.drawLinearGradient(gradient([rgb(0xFFFEFF), rgb(0xF3F3F4)], [0, 1]),
                         start: CGPoint(x: 512, y: 924), end: CGPoint(x: 512, y: 100), options: [])
    c.restoreGState()
    c.addPath(CGPath(roundedRect: tile.insetBy(dx: 1, dy: 1), cornerWidth: 184, cornerHeight: 184, transform: nil))
    c.setStrokeColor(rgb(0x000000, 0.07)); c.setLineWidth(2); c.strokePath()

    // 2. Main shape: the prompter screen (wide rounded rectangle). No shadow behind it.
    let body = CGRect(x: 172, y: 262, width: 680, height: 500)
    let bodyPath = CGPath(roundedRect: body, cornerWidth: 128, cornerHeight: 128, transform: nil)
    c.saveGState(); c.addPath(bodyPath); c.clip()
    // Saturated vertical gradient: lilac at the top, periwinkle in the middle, deep violet-blue at the bottom.
    c.drawLinearGradient(gradient([rgb(0xC3A8FF), rgb(0xAE95FC), rgb(0x8C8CF9), rgb(0x6F86F9), rgb(0x4A4FF6), rgb(0x3328F4)],
                                  [0, 0.22, 0.45, 0.62, 0.82, 1]),
                         start: CGPoint(x: 512, y: body.maxY), end: CGPoint(x: 512, y: body.minY), options: [])
    // Three colour blooms: lilac top centre, periwinkle left, deep violet-blue bottom.
    func bloom(_ hex: UInt32, _ a: CGFloat, _ p: CGPoint, _ r: CGFloat) {
        c.drawRadialGradient(gradient([rgb(hex, a), rgb(hex, 0)], [0, 1]), startCenter: p, startRadius: 0, endCenter: p, endRadius: r, options: [])
    }
    bloom(0xC2A4FF, 0.9, CGPoint(x: body.midX + 60, y: body.maxY - body.height * 0.18), 320)
    bloom(0x7FA4FB, 0.8, CGPoint(x: body.minX + body.width * 0.16, y: body.minY + body.height * 0.52), 260)
    bloom(0x2C1FF2, 0.7, CGPoint(x: body.midX + 80, y: body.minY + 20), 300)
    // Soft rim light just inside the outline (clipped, so it only glows inwards).
    c.saveGState(); c.setShadow(offset: .zero, blur: 18, color: rgb(0xDCE4FF, 0.9))
    c.addPath(bodyPath); c.setStrokeColor(rgb(0xDCE4FF, 0.55)); c.setLineWidth(10); c.strokePath(); c.restoreGState()
    c.restoreGState()

    // 3. Details in frosted "glass".
    func glass(_ path: CGPath, top: CGFloat = 0.92, bottom: CGFloat = 0.78, halo: CGFloat = 0.5) {
        let r = path.boundingBoxOfPath
        c.saveGState()
        c.setShadow(offset: .zero, blur: 16, color: rgb(0xF0F4FF, 0.55))
        c.addPath(path); c.setFillColor(rgb(0xEEF2FE, halo)); c.fillPath()
        c.restoreGState()
        c.saveGState(); c.addPath(path); c.clip()
        c.drawLinearGradient(gradient([rgb(0xF4F6FF, top), rgb(0xE6ECFE, bottom)], [0, 1]),
                             start: CGPoint(x: r.midX, y: r.maxY), end: CGPoint(x: r.midX, y: r.minY), options: [])
        c.restoreGState()
        c.addPath(path); c.setStrokeColor(rgb(0xFFFFFF, 0.6)); c.setLineWidth(2); c.strokePath()
    }
    c.saveGState(); c.addPath(bodyPath); c.clip()
    // 3a. The word.
    glass(textPath("Tele", size: 250, center: CGPoint(x: 512, y: 556)))
    // 3b. Karaoke bar: the whole line faint, the part already read bright.
    let bar = CGRect(x: 292, y: 372, width: 440, height: 34)
    glass(CGPath(roundedRect: bar, cornerWidth: 17, cornerHeight: 17, transform: nil), top: 0.34, bottom: 0.26, halo: 0.12)
    let read = CGRect(x: bar.minX, y: bar.minY, width: bar.width * 0.58, height: bar.height)
    glass(CGPath(roundedRect: read, cornerWidth: 17, cornerHeight: 17, transform: nil))
    c.restoreGState()
}

let out = CommandLine.arguments[1]
for (px, name) in [(16,"16x16"),(32,"16x16@2x"),(32,"32x32"),(64,"32x32@2x"),(128,"128x128"),(256,"128x128@2x"),(256,"256x256"),(512,"256x256@2x"),(512,"512x512"),(1024,"512x512@2x")] {
    let c = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0,
                      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.interpolationQuality = .high
    c.scaleBy(x: CGFloat(px) / 1024, y: CGFloat(px) / 1024)
    drawIcon(c)
    let rep = NSBitmapImageRep(cgImage: c.makeImage()!)
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(out)/icon_\(name).png"))
}
