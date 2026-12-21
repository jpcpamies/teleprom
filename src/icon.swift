// Builds the app icon as an .iconset:  swiftc icon.swift -o icon && ./icon AppIcon.iconset
// Style (same family as Cafeína): white tile, lilac → periwinkle → strong blue gradient.
// TeleProm: the word "Tele" is the whole icon, caught mid-karaoke: "Tel" already sung
// (gradient), the last "e" still waiting (pale lilac) with the karaoke ball over it.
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

    // 2. The word is the icon: "Tele" being sung. "Tel" is already lit with the
    //    lilac → blue gradient, the last "e" is still waiting, and the karaoke ball sits over it.
    let word = textPath("Tele", size: 372, center: CGPoint(x: 512, y: 468))
    let wb = word.boundingBoxOfPath
    let sung = textPath("Tel", size: 372, center: .zero).boundingBoxOfPath.width
    let sweep = wb.minX + sung + 9
    // waiting letters
    c.addPath(word); c.setFillColor(rgb(0xE3DCFA)); c.fillPath()
    // sung letters
    c.saveGState()
    c.clip(to: CGRect(x: 0, y: 0, width: sweep, height: 1024))
    c.addPath(word); c.clip()
    c.drawLinearGradient(gradient([rgb(0xC3A8FF), rgb(0xA590FC), rgb(0x7F8AF9), rgb(0x4A4FF6), rgb(0x3328F4)], [0, 0.25, 0.5, 0.8, 1]),
                         start: CGPoint(x: 512, y: wb.maxY), end: CGPoint(x: 512, y: wb.minY), options: [])
    c.drawRadialGradient(gradient([rgb(0xD2BBFF, 0.85), rgb(0xD2BBFF, 0)], [0, 1]), startCenter: CGPoint(x: wb.minX + 150, y: wb.maxY - 20),
                         startRadius: 0, endCenter: CGPoint(x: wb.minX + 150, y: wb.maxY - 20), endRadius: 260, options: [])
    c.restoreGState()
    // karaoke ball over the next letter
    let ball = CGRect(x: (sweep + wb.maxX) / 2 - 36, y: wb.maxY + 34, width: 76, height: 76)
    c.saveGState(); c.addEllipse(in: ball); c.clip()
    c.drawLinearGradient(gradient([rgb(0xC3A8FF), rgb(0x5A5CF7)], [0, 1]), start: CGPoint(x: ball.midX, y: ball.maxY), end: CGPoint(x: ball.midX, y: ball.minY), options: [])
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
