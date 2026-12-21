// Draws the background of the install disk image: one arrow from the app (left) to the
// Applications folder (right) and, below, the three steps that get the app past the
// notice macOS shows on first launch (the app is not notarized, and its own guide
// cannot help before it is allowed to start).
// Usage: dmg-background out.png scale        (window is 640×570 points)
import AppKit

let out = CommandLine.arguments[1]
let scale = CGFloat(Double(CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "1") ?? 1)
let W: CGFloat = 640, H: CGFloat = 570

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

// Arrow between the two icons (their centres sit 120 pt from the top).
let y = H - 120
let x0: CGFloat = 262, x1: CGFloat = 378
let arrow = CGMutablePath()
arrow.move(to: CGPoint(x: x0, y: y))
arrow.addLine(to: CGPoint(x: x1, y: y))
arrow.move(to: CGPoint(x: x1 - 22, y: y + 20))
arrow.addLine(to: CGPoint(x: x1, y: y))
arrow.addLine(to: CGPoint(x: x1 - 22, y: y - 20))
ctx.saveGState()
ctx.addPath(arrow.copy(strokingWithWidth: 11, lineCap: .round, lineJoin: .round, miterLimit: 10))
ctx.clip()
let lilac = CGGradient(colorsSpace: space, colors: [
    NSColor(srgbRed: 0.72, green: 0.62, blue: 1, alpha: 1).cgColor,
    NSColor(srgbRed: 0.36, green: 0.33, blue: 0.95, alpha: 1).cgColor,
] as CFArray, locations: [0, 1])!
ctx.drawLinearGradient(lilac, start: CGPoint(x: x0, y: y), end: CGPoint(x: x1, y: y), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
ctx.restoreGState()

// ---- First launch: what to do with the macOS notice ----
// Helpers take `top` measured from the top edge, like the icon positions in dmg-settings.py.

let ink = NSColor(srgbRed: 0.05, green: 0.05, blue: 0.07, alpha: 1)
let muted = NSColor(srgbRed: 0.38, green: 0.38, blue: 0.43, alpha: 1)
let accent = NSColor(srgbRed: 0.43, green: 0.36, blue: 0.96, alpha: 1)

func box(_ x: CGFloat, _ top: CGFloat, _ w: CGFloat, _ h: CGFloat, radius: CGFloat, fill: NSColor? = nil, stroke: NSColor? = nil, line: CGFloat = 1) {
    let path = NSBezierPath(roundedRect: NSRect(x: x, y: H - top - h, width: w, height: h), xRadius: radius, yRadius: radius)
    if let fill = fill { fill.setFill(); path.fill() }
    if let stroke = stroke { stroke.setStroke(); path.lineWidth = line; path.stroke() }
}

func text(_ string: String, _ x: CGFloat, _ top: CGFloat, _ w: CGFloat, size: CGFloat, weight: NSFont.Weight = .regular, color: NSColor = ink, center: Bool = false) {
    let style = NSMutableParagraphStyle()
    style.alignment = center ? .center : .left
    style.lineSpacing = 1.5
    let attributed = NSAttributedString(string: string, attributes: [
        .font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .paragraphStyle: style,
    ])
    attributed.draw(in: NSRect(x: x, y: H - top - 60, width: w, height: 60))
}

box(28, 212, 584, 204, radius: 16, fill: NSColor(white: 1, alpha: 0.86), stroke: NSColor(srgbRed: 0.87, green: 0.85, blue: 0.98, alpha: 1))
text("La primera vez, macOS mostrará un aviso. Es normal: haz esto una sola vez.", 46, 227, 548, size: 12.5, weight: .semibold)

let columns: [CGFloat] = [46, 236, 426]
let titles = ["Pulsa «Aceptar»", "Abre Ajustes", "«Abrir igualmente»"]
let notes = ["No «Trasladar a la Papelera»: eso borra la app.", "Ajustes del Sistema › Privacidad y seguridad; baja hasta «Seguridad».", "Púlsalo y confirma con tu contraseña o Touch ID. Ya se abre siempre."]
let soft = NSColor(srgbRed: 0.93, green: 0.93, blue: 0.95, alpha: 1)
for (i, x) in columns.enumerated() {
    box(x, 256, 20, 20, radius: 10, fill: accent)
    text("\(i + 1)", x, 259, 20, size: 11.5, weight: .bold, color: .white, center: true)
    text(titles[i], x + 27, 258, 150, size: 12.5, weight: .semibold)
    box(x, 286, 168, 62, radius: 10, fill: .white, stroke: NSColor(srgbRed: 0.9, green: 0.9, blue: 0.93, alpha: 1))
    text(notes[i], x, 358, 168, size: 11, color: muted)
    switch i {
    case 0: // the two buttons of the notice; the one to press is ringed
        box(x + 14, 294, 140, 20, radius: 6, fill: soft)
        text("Trasladar a la Papelera", x + 14, 298, 140, size: 9.5, color: muted, center: true)
        box(x + 14, 320, 140, 20, radius: 6, fill: accent)
        text("Aceptar", x + 14, 324, 140, size: 9.5, weight: .semibold, color: .white, center: true)
        box(x + 10, 316, 148, 28, radius: 9, stroke: accent, line: 1.5)
    case 1: // the sidebar row to pick
        box(x + 14, 294, 140, 20, radius: 6, fill: soft)
        box(x + 20, 299, 10, 10, radius: 3, fill: NSColor(white: 0.8, alpha: 1))
        box(x + 36, 302, 60, 5, radius: 2.5, fill: NSColor(white: 0.82, alpha: 1))
        box(x + 14, 320, 140, 20, radius: 6, fill: accent)
        box(x + 20, 325, 10, 10, radius: 3, fill: NSColor(white: 1, alpha: 0.9))
        text("Privacidad y seguridad", x + 36, 324, 116, size: 9.5, weight: .semibold, color: .white)
    default: // the line macOS adds, with its button ringed
        text("Se ha bloqueado «TeleProm»", x + 12, 296, 150, size: 9.5, color: muted)
        box(x + 44, 318, 110, 20, radius: 6, fill: soft)
        text("Abrir igualmente", x + 44, 322, 110, size: 9.5, weight: .semibold, center: true)
        box(x + 40, 314, 118, 28, radius: 9, stroke: accent, line: 1.5)
    }
}

// Next to the "Primeros pasos" file (its icon sits at 112, 478).
text("¿Dudas? Abre «Primeros pasos»", 196, 452, 400, size: 13, weight: .semibold)
text("Los mismos pasos con un botón que abre Ajustes del Sistema por ti.", 196, 472, 400, size: 11.5, color: muted)

try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
