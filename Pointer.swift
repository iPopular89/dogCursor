import AppKit

final class FoodPointer: NSView {
  static let frameSize = NSSize(width: 44, height: 44)
  var flat = true { didSet { needsDisplay = true } }
  var bowl = false { didSet { needsDisplay = true } }

  override func draw(_ dirtyRect: NSRect) {
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    var transform = AffineTransform()
    transform.translate(x: bounds.midX, y: bounds.midY)
    transform.scale(0.83)
    if !bowl { transform.rotate(byDegrees: 45) }
    (transform as NSAffineTransform).concat()

    let ink = NSColor(srgbRed: 0.16, green: 0.13, blue: 0.16, alpha: 1)
    let coral = NSColor(srgbRed: 1, green: 0.32, blue: 0.24, alpha: 1)
    func circle(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat) -> NSBezierPath {
      NSBezierPath(ovalIn: NSRect(x: x-radius, y: y-radius, width: 2*radius, height: 2*radius))
    }
    func border(_ path: NSBezierPath) {
      path.lineJoinStyle = .round
      NSColor.white.setStroke()
      path.lineWidth = 4
      path.stroke()
    }
    func paint(_ path: NSBezierPath, _ fill: NSColor) {
      fill.setFill()
      path.fill()
      ink.setStroke()
      path.lineWidth = 1.8
      path.stroke()
    }

    if bowl && !flat {
      drawCeramicBowl()
    } else if bowl {
      // Three pieces of kibble sit behind a single flat rim.
      let kibble = NSColor(srgbRed: 0.94, green: 0.62, blue: 0.24, alpha: 1)
      let pieces = [circle(-7, 5, 4), circle(7, 5, 4), circle(0, 7, 4)]
      let dish = NSBezierPath()
      dish.move(to: NSPoint(x: -10.5, y: 4))
      dish.line(to: NSPoint(x: 10.5, y: 4))
      dish.line(to: NSPoint(x: 14, y: -7))
      dish.curve(to: NSPoint(x: 12, y: -10), controlPoint1: NSPoint(x: 14.6, y: -9),
                 controlPoint2: NSPoint(x: 14, y: -10))
      dish.line(to: NSPoint(x: -12, y: -10))
      dish.curve(to: NSPoint(x: -14, y: -7), controlPoint1: NSPoint(x: -14, y: -10),
                 controlPoint2: NSPoint(x: -14.6, y: -9))
      dish.close()
      pieces.forEach(border)
      border(dish)
      pieces.forEach { paint($0, kibble) }
      paint(dish, coral)
    } else {
      let bone = NSBezierPath()
      bone.lineJoinStyle = .round
      bone.move(to: NSPoint(x: -5.6, y: 3.3))
      // Matching tangents at the neck, lobes and notch keep the stroke smooth.
      for s: CGFloat in [1, -1] {
        func point(_ x: CGFloat, _ y: CGFloat) -> NSPoint { NSPoint(x: x*s, y: y*s) }
        bone.line(to: point(5.6, 3.3))
        bone.curve(to: point(10.8, 7.4), controlPoint1: point(7.5, 3.3), controlPoint2: point(7, 7.4))
        bone.curve(to: point(15, 3.3), controlPoint1: point(13.2, 7.4), controlPoint2: point(15, 5.6))
        bone.curve(to: point(13.4, 0), controlPoint1: point(15, 1.4), controlPoint2: point(13.4, 1))
        bone.curve(to: point(15, -3.3), controlPoint1: point(13.4, -1), controlPoint2: point(15, -1.4))
        bone.curve(to: point(10.8, -7.4), controlPoint1: point(15, -5.6), controlPoint2: point(13.2, -7.4))
        bone.curve(to: point(5.6, -3.3), controlPoint1: point(7, -7.4), controlPoint2: point(7.5, -3.3))
      }
      bone.close()
      if flat {
        border(bone)
        paint(bone, .white)
      } else {
        glaze(bone, [0xC3905D, 0xF5D6A5, 0xFFFAE7, 0xFFFDF6, 0xEECF99], 90, 0x936441)
        for x: CGFloat in [-11,11] {
          NSColor.white.withAlphaComponent(0.9).setFill()
          oval(x, 4.4, 2, 0.9).fill()
        }
      }
    }
    // Both cursors share the same centered hotspot.
    if !flat {
      NSColor.white.withAlphaComponent(0.9).setFill()
      circle(0, 0, 2).fill()
    }
    (flat ? ink : rgb(0x693D27)).setFill()
    circle(0, 0, flat ? 1.55 : 1.25).fill()
  }

  private func rgb(_ hex: Int) -> NSColor {
    func channel(_ shift: Int) -> CGFloat { CGFloat((hex >> shift) & 255) / 255 }
    return NSColor(srgbRed: channel(16), green: channel(8), blue: channel(0), alpha: 1)
  }

  private func oval(_ x: CGFloat, _ y: CGFloat, _ rx: CGFloat, _ ry: CGFloat) -> NSBezierPath {
    NSBezierPath(ovalIn: NSRect(x: x-rx, y: y-ry, width: 2*rx, height: 2*ry))
  }

  private func glaze(_ path: NSBezierPath, _ colors: [Int], _ angle: CGFloat, _ edge: Int) {
    NSGradient(colors: colors.map(rgb))!.draw(in: path, angle: angle)
    rgb(edge).setStroke()
    path.lineWidth = 0.85
    path.stroke()
  }

  private func drawCeramicBowl() {
    let wall = NSBezierPath()
    wall.move(to: NSPoint(x: -12, y: 4))
    wall.line(to: NSPoint(x: -15, y: -6))
    wall.curve(to: NSPoint(x: 15, y: -6), controlPoint1: NSPoint(x: -17, y: -13),
               controlPoint2: NSPoint(x: 17, y: -13))
    wall.line(to: NSPoint(x: 12, y: 4))
    wall.close()
    glaze(wall, [0x8C3426, 0xF47A52, 0xFFAA7C, 0xE95736, 0x9D3026], 5, 0x742F25)
    glaze(oval(0, 4, 12.6, 5.6), [0xEABF91, 0xFFFBEA], 90, 0x924C32)
    rgb(0x643820).setFill()
    oval(0, 4.4, 11, 4).fill()
    for (x,y) in [(-5,8),(0,10),(5,8),(-8,5),(-3,5),(3,5),(8,5)] {
      glaze(oval(CGFloat(x), CGFloat(y), 2.65, 2.45),
            [0x7D3C1B, 0xBF6B33, 0xF0B56C], 65, 0x68351C)
    }
    NSColor.white.withAlphaComponent(0.75).setFill()
    oval(-7, -4, 2.4, 0.75).fill()
  }
}
