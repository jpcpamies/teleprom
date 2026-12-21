// Draws the background of the install disk image: a soft tile with one arrow
// pointing from the app (left) to the Applications folder (right).
// Usage: dmg-background out.png scale        (window is 640×400 points)
import AppKit

let out = CommandLine.arguments[1]
let scale = CGFloat(Double(CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "1") ?? 1)
let W: CGFloat = 640, H: CGFloat = 400

let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(W * scale), pixelsHigh: Int(H * scale),
                           bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                           colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
rep.size = NSSize(width: W, height: H)
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let ctx = NSGraphicsContext.current!.cgContext

// Background: white to a very light lilac, the app icon's family.
let space = CGColorSpaceCreateDeviceRGB()
let bg = CGGradient(colorsSpace: space, colors: [
    NSColor(srgbRed: 1, green: 1, blue: 1, alpha: 1).cgColor,
    NSColor(srgbRed: 0.945, green: 0.933, blue: 1, alpha: 1).cgColor,
] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(bg, start: CGPoint(x: 0, y: H), end: CGPoint(x: 0, y: 0), options: [])

// Arrow between the two icons (their centres sit 190 pt from the top).
let y = H - 190
let x0: CGFloat = 262, x1: CGFloat = 378
let arrow = CGMutablePath()
arrow.move(to: CGPoint(x: x0, y: y))
arrow.addLine(to: CGPoint(x: x1, y: y))
arrow.move(to: CGPoint(x: x1 - 22, y: y + 20))
arrow.addLine(to: CGPoint(x: x1, y: y))
arrow.addLine(to: CGPoint(x: x1 - 22, y: y - 20))
ctx.addPath(arrow.copy(strokingWithWidth: 11, lineCap: .round, lineJoin: .round, miterLimit: 10))
ctx.clip()
let lilac = CGGradient(colorsSpace: space, colors: [
    NSColor(srgbRed: 0.72, green: 0.62, blue: 1, alpha: 1).cgColor,
    NSColor(srgbRed: 0.36, green: 0.33, blue: 0.95, alpha: 1).cgColor,
] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(lilac, start: CGPoint(x: x0, y: y), end: CGPoint(x: x1, y: y), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])

try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
