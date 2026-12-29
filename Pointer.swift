import AppKit

final class FoodPointer: NSView {
  static let frameSize = NSSize(width: 44, height: 44)
  var flat = true { didSet { needsDisplay = true } }
  var festive = false { didSet { needsDisplay = true } }
  var bowl = false { didSet { needsDisplay = true } }

  override func draw(_ dirtyRect: NSRect) {
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    var transform = AffineTransform()
    transform.translate(x: bounds.midX, y: bounds.midY)
    transform.scale(0.83)
    if !bowl && !festive { transform.rotate(byDegrees: 45) }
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

    if festive && bowl {
      drawFirecrackerStick(ink: ink, border: border)
    } else if festive {
      drawGoldIngot(ink: ink, border: border)
    } else if bowl && !flat {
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

  // 新年贺岁常规指针：金元宝（居中热点，带白贴纸描边与暖金立体高光）
  private func drawGoldIngot(ink: NSColor, border: (NSBezierPath) -> Void) {
    let dome = oval(0, 4.2, 8.6, 6.2)
    let boat = NSBezierPath()
    boat.lineJoinStyle = .round
    boat.move(to: NSPoint(x: -17.0, y: 5.5))
    boat.curve(to: NSPoint(x: 17.0, y: 5.5), controlPoint1: NSPoint(x: -9.0, y: -1.8),
               controlPoint2: NSPoint(x: 9.0, y: -1.8))
    boat.curve(to: NSPoint(x: 12.2, y: -8.8), controlPoint1: NSPoint(x: 17.6, y: -1.5),
               controlPoint2: NSPoint(x: 15.6, y: -7.6))
    boat.curve(to: NSPoint(x: -12.2, y: -8.8), controlPoint1: NSPoint(x: 5.0, y: -11.6),
               controlPoint2: NSPoint(x: -5.0, y: -11.6))
    boat.curve(to: NSPoint(x: -17.0, y: 5.5), controlPoint1: NSPoint(x: -15.6, y: -7.6),
               controlPoint2: NSPoint(x: -17.6, y: -1.5))
    boat.close()

    border(dome)
    border(boat)

    // 元宝芯圆顶（亮金渐变）
    NSGradient(colors: [rgb(0xE89B10), rgb(0xFFD54F), rgb(0xFFF3B0)])!.draw(in: dome, angle: 85)
    ink.setStroke()
    dome.lineWidth = 1.65
    dome.stroke()

    // 元宝船身（暖金渐变）
    NSGradient(colors: [rgb(0xC97A0A), rgb(0xF6B724), rgb(0xFFE073)])!.draw(in: boat, angle: 88)
    ink.setStroke()
    boat.lineWidth = 1.75
    boat.stroke()

    // 腹部暗金凹弧与顶面高光
    let belly = NSBezierPath()
    belly.move(to: NSPoint(x: -10.5, y: -4.2))
    belly.curve(to: NSPoint(x: 10.5, y: -4.2), controlPoint1: NSPoint(x: -4.5, y: -7.6),
                controlPoint2: NSPoint(x: 4.5, y: -7.6))
    rgb(0xB86A08).withAlphaComponent(0.65).setStroke()
    belly.lineWidth = 1.4
    belly.lineCapStyle = .round
    belly.stroke()

    NSColor.white.withAlphaComponent(0.85).setFill()
    oval(-2.2, 7.2, 3.6, 1.35).fill()
    oval(-11.0, 1.2, 2.2, 0.9).fill()
  }

  // 新年贺岁拖动指针：一根竹竿串着一串小红鞭炮（顶端引线火花）
  private func drawFirecrackerStick(ink: NSColor, border: (NSBezierPath) -> Void) {
    // 1. 斜挑竹竿（左下 -> 右上）
    let stick = NSBezierPath()
    stick.move(to: NSPoint(x: -16.2, y: -13.5))
    stick.line(to: NSPoint(x: 11.8, y: 14.5))
    stick.lineCapStyle = .round

    // 2. 鞭炮挂绳（从竹竿顶端附近垂直垂下）
    let cord = NSBezierPath()
    cord.move(to: NSPoint(x: 6.2, y: 9.0))
    cord.curve(to: NSPoint(x: 6.2, y: -15.5), controlPoint1: NSPoint(x: 5.5, y: 1.0),
               controlPoint2: NSPoint(x: 7.0, y: -7.0))
    cord.lineCapStyle = .round

    // 3. 5 颗交错悬挂的小红鞭炮
    struct Cracker { let cx: CGFloat; let cy: CGFloat; let deg: CGFloat }
    let crackers = [
      Cracker(cx: 1.6, cy: 4.8, deg: 26),
      Cracker(cx: 10.6, cy: 1.2, deg: -26),
      Cracker(cx: 1.6, cy: -2.6, deg: 24),
      Cracker(cx: 10.6, cy: -6.2, deg: -24),
      Cracker(cx: 2.0, cy: -9.8, deg: 22),
    ]
    func crackerPath(_ c: Cracker, _ w: CGFloat, _ h: CGFloat) -> NSBezierPath {
      let p = NSBezierPath(roundedRect: NSRect(x: -w/2, y: -h/2, width: w, height: h),
                           xRadius: 1.4, yRadius: 1.4)
      var t = AffineTransform()
      t.translate(x: c.cx, y: c.cy)
      t.rotate(byDegrees: c.deg)
      p.transform(using: t)
      return p
    }
    let bodies = crackers.map { crackerPath($0, 8.2, 3.6) }

    // 4. 底端引线闪烁火星
    let spark = NSBezierPath()
    let sx: CGFloat = 6.2, sy: CGFloat = -16.4
    for i in 0..<8 {
      let ang = CGFloat(i) * .pi / 4
      let r: CGFloat = (i % 2 == 0) ? 4.4 : 1.7
      let pt = NSPoint(x: sx + cos(ang) * r, y: sy + sin(ang) * r)
      if i == 0 { spark.move(to: pt) } else { spark.line(to: pt) }
    }
    spark.close()

    // 统一贴纸白边
    NSColor.white.setStroke()
    stick.lineWidth = 7.4
    stick.stroke()
    cord.lineWidth = 4.6
    cord.stroke()
    bodies.forEach(border)
    border(spark)

    // 竹竿描边与竹节
    ink.setStroke()
    stick.lineWidth = 4.4
    stick.stroke()
    rgb(0xC68843).setStroke()
    stick.lineWidth = 2.4
    stick.stroke()
    rgb(0xE8BA78).setStroke()
    let stickHi = NSBezierPath()
    stickHi.move(to: NSPoint(x: -14.8, y: -11.4))
    stickHi.line(to: NSPoint(x: 10.6, y: 14.0))
    stickHi.lineCapStyle = .round
    stickHi.lineWidth = 0.85
    stickHi.stroke()

    // 红绳
    rgb(0x7A1212).setStroke()
    cord.lineWidth = 1.6
    cord.stroke()

    // 鞭炮筒身（亮中国红 + 两端金圈）
    for (idx, body) in bodies.enumerated() {
      rgb(0xE52525).setFill()
      body.fill()
      // 金色炮头装饰
      let c = crackers[idx]
      let goldBand = crackerPath(c, 2.2, 3.3)
      rgb(0xFFD24C).setFill()
      goldBand.fill()
      ink.setStroke()
      body.lineWidth = 1.25
      body.stroke()
    }

    // 引线火花（外橙红、内亮黄）
    rgb(0xFF6B1A).setFill()
    spark.fill()
    ink.setStroke()
    spark.lineWidth = 0.9
    spark.stroke()
    rgb(0xFFF078).setFill()
    oval(sx, sy, 1.5, 1.5).fill()
  }
}
