import Cocoa
import WebKit

// A background menu bar app otherwise gets success even while the arrow stays visible.
func enableBackgroundCursor() -> Bool {
  let handle = dlopen(nil, 0)
  guard let get = dlsym(handle, "CGSMainConnectionID"),
    let set = dlsym(handle, "CGSSetConnectionProperty")
  else { return false }
  let id = unsafeBitCast(get, to: (@convention(c) () -> Int32).self)()
  let property = unsafeBitCast(
    set, to: (@convention(c) (Int32, Int32, CFString, CFTypeRef) -> Int32).self)
  return property(id, id, "SetsCursorInBackground" as CFString, kCFBooleanTrue) == 0
}

// Inspect only the sender of mouse input. A running remote application by
// itself is not evidence that a person is controlling this Mac.
struct RemoteInput {
  private var lastPID: pid_t = -1
  private var lastName = ""
  private var remoteSender = false
  private(set) var awaitingInput = true
  private var lastRemote = -Double.infinity
  private var uuOverlay = false
  private(set) var active = false

  static func isRemote(_ name: String) -> Bool {
    let source = name.lowercased()
    let names = [
      "uuremoteserver", "uuremoteservice", "uuremote", "sunlogin", "rustdesk",
      "todesk", "teamviewer", "anydesk", "screensharingd", "screensharingagent",
      "ardagent", "remoting_host", "parsecd", "splashtop", "srserver", "jumpdesktopconnect",
    ]
    return names.contains { source.hasPrefix($0) }
  }

  mutating func inspect(_ event: NSEvent) {
    guard let cg = event.cgEvent else { return }
    let pid = pid_t(truncatingIfNeeded: cg.getIntegerValueField(.eventSourceUnixProcessID))
    if lastPID != pid {
      lastPID = pid
      lastName = ""
      if pid > 0 {
        var buffer = [CChar](repeating: 0, count: 1024)
        let count = proc_name(pid, &buffer, UInt32(buffer.count))
        if count > 0 {
          lastName = String(cString: buffer)
        } else {
          lastName =
            NSRunningApplication(processIdentifier: pid)?.executableURL?.lastPathComponent ?? ""
        }
      }
      remoteSender = pid > 0 && Self.isRemote(lastName)
    }
    let hardware =
      !remoteSender && (active || awaitingInput)
      && (pid == 0 || lastName == "WindowServer"
        || CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: .mouseMoved) < 0.1)
      && (event.type == .mouseMoved || event.type == .leftMouseDragged)
      && (event.deltaX != 0 || event.deltaY != 0)
    input(remote: remoteSender, local: hardware, now: event.timestamp)
  }

  mutating func input(remote: Bool, local: Bool, now: TimeInterval) {
    if remote || local { awaitingInput = false }
    if remote {
      active = true
      lastRemote = now
    } else if local && now - lastRemote > 0.5 {
      active = false
    }
  }

  // UU's host overlay appears on connection, even before the first mouse event.
  // Only react to its rising edge so a physical mouse can take over again.
  mutating func checkUU() {
    guard
      let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], 0)
        as? [[String: Any]]
    else { return }
    let present = windows.contains { w in
      guard w[kCGWindowOwnerName as String] as? String == "UURemoteServer",
        let level = w[kCGWindowLayer as String] as? Int,
        level >= Int(CGWindowLevelForKey(.cursorWindow)),
        let bounds = w[kCGWindowBounds as String] as? [String: CGFloat],
        let width = bounds["Width"], let height = bounds["Height"]
      else { return false }
      return NSScreen.screens.contains {
        width >= $0.frame.width - 1 && height >= $0.frame.height - 1
      }
    }
    if present && !uuOverlay { active = true }
    uuOverlay = present
  }
}

func overlay(_ rect: NSRect, level: Int) -> NSPanel {
  let panel = NSPanel(
    contentRect: rect, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered,
    defer: false)
  panel.backgroundColor = .clear
  panel.isOpaque = false
  panel.hasShadow = false
  panel.hidesOnDeactivate = false
  panel.ignoresMouseEvents = true
  panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
  panel.level = .init(rawValue: Int(CGWindowLevelForKey(.cursorWindow)) + level)
  panel.animationBehavior = .none
  return panel
}

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
  let dot = overlay(NSRect(origin: .zero, size: FoodPointer.frameSize), level: 0)
  let panel = overlay(.zero, level: -1)
  let web: WKWebView = {
    let config = WKWebViewConfiguration()
    // WebKit otherwise limits canvas requestAnimationFrame to about 60 Hz.
    // This preference belongs to this WKWebView only.
    let prefs = config.preferences
    let api = WKPreferences.self as AnyObject
    let features = NSSelectorFromString("_features")
    let setter = NSSelectorFromString("_setEnabled:forFeature:")
    if api.responds(to: features), prefs.responds(to: setter),
      let list = api.perform(features)?.takeUnretainedValue() as? [NSObject],
      let cap = list.first(where: {
        $0.responds(to: NSSelectorFromString("key"))
          && $0.value(forKey: "key") as? String == "PreferPageRenderingUpdatesNear60FPSEnabled"
      })
    {
      typealias SetFeature = @convention(c) (NSObject, Selector, Bool, NSObject) -> Void
      unsafeBitCast(prefs.method(for: setter), to: SetFeature.self)(prefs, setter, false, cap)
    }
    return WKWebView(frame: .zero, configuration: config)
  }()
  lazy var supported = enableBackgroundCursor()
  var remote = RemoteInput()
  var sessionTimer: Timer?
  // Wait for the first physical movement rather than hiding an already
  // remote user's pointer during launch, before the first event arrives.
  var keepPointer: Bool { alwaysKeep || remote.active || remote.awaitingInput }
  lazy var alwaysKeep = defaults.bool(forKey: "keepPointer")
  lazy var lowPower =
    defaults.bool(forKey: "lowPower") || CommandLine.arguments.contains("--low-power")
  var lastRefresh = -Double.infinity
  var lastMode = false

  func updatePointerMode() {
    guard keepPointer != lastMode else { return }
    lastMode = keepPointer
    if keepPointer {
      dot.orderOut(nil)
      releaseCursor()
    }
    previous = nil
    menu()
  }

  func releaseCursor() {
    if hidden {
      CGDisplayShowCursor(0)
      hidden = false
    }
  }

  func configureRate() {
    timer?.preferredFrameRateRange =
      lowPower
      ? CAFrameRateRange(minimum: 30, maximum: 60, preferred: 60)
      : CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
    if ready { web.evaluateJavaScript("setLowPower(\(lowPower))") }
    lastRefresh = -Double.infinity
  }

  @objc func toggleRate() {
    lowPower.toggle()
    defaults.set(lowPower, forKey: "lowPower")
    configureRate()
    menu()
  }
  @objc func togglePointer() {
    alwaysKeep.toggle()
    defaults.set(alwaysKeep, forKey: "keepPointer")
    updatePointerMode()
    menu()
  }
  let visible = dlsym(dlopen(nil, 0), "CGCursorIsVisible").map {
    unsafeBitCast($0, to: (@convention(c) () -> Bool).self)
  }
  var nextCheck: TimeInterval = 0
  var hidden = false, paused = false, ready = false, drawn = false
  var screen: NSRect?
  var previous: NSPoint?
  var pressOrigin: NSPoint?
  var dragging = false
  var timer: CADisplayLink?
  var monitors = [Any]()
  let defaults = UserDefaults.standard
  let food = FoodPointer(frame: NSRect(origin: .zero, size: FoodPointer.frameSize))
  var skin: Int {
    let saved = defaults.integer(forKey: "skin")
    return (saved == 0 || saved == 3) ? saved : 2
  }
  let breeds = ["柯基", "哈士奇", "边牧", "金毛"]
  var breed: Int {
    let index = defaults.integer(forKey: "breed")
    return breeds.indices.contains(index) ? index : 0
  }
  var scale: Double { defaults.double(forKey: "scale") }
  func applicationDidFinishLaunching(_ note: Notification) {
    defaults.register(defaults: ["scale": 0.78, "skin": 2])
    status.button?.image =
      NSImage(systemSymbolName: "dog.fill", accessibilityDescription: "狗狗光标")
      ?? NSImage(systemSymbolName: "pawprint.fill", accessibilityDescription: "狗狗光标")
    remote.checkUU()
    lastMode = keepPointer
    sessionTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
      guard let self, !self.paused, !self.keepPointer,
        !NSRunningApplication.runningApplications(withBundleIdentifier: "com.netease.uuremote")
          .isEmpty
      else { return }
      self.remote.checkUU()
      self.updatePointerMode()
    }
    menu()
    food.flat = skin != 0
    food.festive = skin == 3
    dot.contentView = food
    web.setValue(false, forKey: "drawsBackground")
    web.configuration.userContentController.add(self, name: "status")
    web.navigationDelegate = self
    panel.contentView = web
    let url = Bundle.main.url(forResource: "index", withExtension: "html")!
    web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
    let mask: NSEvent.EventTypeMask = [
      .mouseMoved, .leftMouseDown, .leftMouseDragged, .leftMouseUp, .rightMouseDown,
      .otherMouseDown,
      .scrollWheel,
    ]
    if let global = NSEvent.addGlobalMonitorForEvents(
      matching: mask, handler: { [weak self] e in self?.event(e) })
    {
      monitors.append(global)
    }
    if let local = NSEvent.addLocalMonitorForEvents(
      matching: mask,
      handler: { [weak self] e in
        self?.event(e)
        return e
      })
    {
      monitors.append(local)
    }
    let clock = panel.displayLink(target: self, selector: #selector(refresh(_:)))
    timer = clock
    configureRate()
    clock.add(to: .main, forMode: .common)
  }
  let benchmarkDrag = CommandLine.arguments.contains("--benchmark-drag")
  @objc func refresh(_ clock: CADisplayLink) {
    if lowPower && clock.timestamp - lastRefresh < 1.0 / 60 - 0.002 { return }
    lastRefresh = clock.timestamp
    if benchmarkDrag {
      let t = clock.timestamp
      move(testPoint: NSPoint(x: 650 + 220 * sin(t * 3), y: 480 + 100 * cos(t * 2)), testLeft: true)
    } else {
      move()
    }
  }
  func menu() {
    let m = NSMenu()
    func item(_ title: String, _ action: Selector, _ tag: Int = 0, _ checked: Bool = false) {
      let i = m.addItem(withTitle: title, action: action, keyEquivalent: "")
      i.target = self
      i.tag = tag
      i.state = checked ? .on : .off
    }
    item(paused ? "恢复狗狗光标" : "暂停并恢复系统光标", #selector(toggle))
    item("低占用模式（60 帧）", #selector(toggleRate), 0, lowPower)
    item("始终保留系统指针", #selector(togglePointer), 0, defaults.bool(forKey: "keepPointer"))
    if remote.active {
      m.addItem(withTitle: "远程输入 · 已保留系统指针", action: nil, keyEquivalent: "")
    }
    if !keepPointer && !supported {
      m.addItem(withTitle: "此系统保留原指针", action: nil, keyEquivalent: "")
    }
    m.addItem(.separator())
    item("Q版", #selector(chooseSkin(_:)), 2, skin == 2)
    item("Q版 · 新年贺岁", #selector(chooseSkin(_:)), 3, skin == 3)
    item("毛绒写实 · 原贴图", #selector(chooseSkin(_:)), 0, skin == 0)
    m.addItem(.separator())
    for (index, name) in breeds.enumerated() {
      item(name, #selector(chooseBreed(_:)), index, breed == index)
    }
    m.addItem(.separator())
    for (n, title) in [(55, "小"), (78, "中"), (116, "大")] {
      item(title, #selector(size(_:)), n, scale == Double(n) / 100)
    }
    m.addItem(.separator())
    item("退出狗狗光标", #selector(quit))
    status.menu = m
  }
  @objc func quit() { NSApp.terminate(nil) }
  @objc func chooseSkin(_ item: NSMenuItem) {
    defaults.set(item.tag, forKey: "skin")
    food.flat = skin != 0
    food.festive = skin == 3
    if ready {
      web.evaluateJavaScript("chooseRenderer(\(skin))")
      previous = nil
      move()
    }
    menu()
  }
  @objc func chooseBreed(_ item: NSMenuItem) {
    defaults.set(item.tag, forKey: "breed")
    previous = nil
    menu()
  }
  @objc func size(_ item: NSMenuItem) {
    defaults.set(Double(item.tag) / 100, forKey: "scale")
    previous = nil
    menu()
  }
  @objc func toggle() {
    paused.toggle()
    timer?.isPaused = paused
    if paused {
      restore()
    } else {
      remote.checkUU()
      updatePointerMode()
      move()
    }
    menu()
  }
  func restore() {
    releaseCursor()
    dot.orderOut(nil)
    panel.orderOut(nil)
    previous = nil
    pressOrigin = nil
    dragging = false
    screen = nil
    if ready { web.evaluateJavaScript("stopDog()") }
  }
  func applicationWillTerminate(_ notification: Notification) {
    sessionTimer?.invalidate()
    timer?.invalidate()
    monitors.forEach(NSEvent.removeMonitor)
    restore()
  }
  func applicationDidChangeScreenParameters(_ notification: Notification) {
    screen = nil
    previous = nil
  }
  func event(_ e: NSEvent) {
    let before = remote.active
    remote.inspect(e)
    if keepPointer != lastMode { updatePointerMode() } else if before != remote.active { menu() }
    guard !paused else { return }
    switch e.type {
    case .mouseMoved, .leftMouseDragged: return  // coalesce movement on the display link
    case .scrollWheel: move("scroll", e.scrollingDeltaX, -e.scrollingDeltaY)
    case .leftMouseUp: move()
    case .leftMouseDown: move(e.modifierFlags.contains(.control) ? "right" : "left")
    case .rightMouseDown: move("right")
    default: move("both")
    }
  }
  func move(
    _ action: String = "", _ dx: CGFloat = 0, _ dy: CGFloat = 0, testPoint: NSPoint? = nil,
    testLeft: Bool? = nil
  ) {
    guard ready, !paused else { return }
    // Other apps can reveal the system cursor when changing its shape.
    // Release our previous hide before renewing it to keep counts balanced.
    let now = ProcessInfo.processInfo.systemUptime
    if !keepPointer && hidden && now >= nextCheck {
      nextCheck = now + 0.008
      if visible?() == true {
        CGDisplayShowCursor(0)
        hidden = CGDisplayHideCursor(0) == .success
      }
    }
    let p = testPoint ?? NSEvent.mouseLocation
    let left = testLeft ?? (NSEvent.pressedMouseButtons & 1 != 0)
    let wasDragging = dragging
    if left {
      if let start = pressOrigin {
        if hypot(p.x - start.x, p.y - start.y) >= 3 { dragging = true }
      } else {
        pressOrigin = p
      }
    } else {
      dragging = false
      pressOrigin = nil
    }
    guard p != previous || !action.isEmpty || dragging != wasDragging else { return }
    previous = p
    if drawn && !keepPointer && supported && !hidden { hidden = CGDisplayHideCursor(0) == .success }
    // Only draw a replacement while we own the cursor hide. Keep forwarding
    // movement and drag events to the dog in either pointer mode.
    if hidden && !keepPointer {
      dot.setFrameOrigin(NSPoint(x: p.x - dot.frame.width / 2, y: p.y - dot.frame.height / 2))
      if food.bowl != dragging { food.bowl = dragging }
      if !dot.isVisible { dot.orderFrontRegardless() }
    } else if dot.isVisible {
      dot.orderOut(nil)
    }
    guard
      let frame = NSScreen.screens.first(where: { $0.frame.contains(p) })?.frame ?? screen
        ?? NSScreen.main?.frame
    else { return }
    if screen != frame {
      screen = frame
      panel.setFrame(frame, display: true)
      panel.orderFrontRegardless()
      web.evaluateJavaScript("stopDog()")
    }
    let command = dragging ? "drag" : (wasDragging ? "drop" : action)
    web.evaluateJavaScript(
      "input(\(p.x-frame.minX),\(frame.maxY-p.y),\(breed),\(scale),'\(command)',\(dx),\(dy))"
    ) { [weak self] _, error in
      if let error { self?.fail(error.localizedDescription) }
    }
  }
  func fail(_ error: String) {
    NSLog("DogCursor: %@", error)
    paused = true
    restore()
    menu()
    status.button?.toolTip = error
  }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    if let info = message.body as? String, info.hasPrefix("fps ") {
      status.button?.toolTip =
        "小狗动画 · " + info.replacingOccurrences(of: "worstMs", with: "最长帧间隔 (ms)")
      if benchmarkDrag || CommandLine.arguments.contains("--benchmark") {
        print(info)
        quit()
      }
      return
    }
    switch message.body as? String {
    case "ready":
      web.evaluateJavaScript("chooseRenderer(\(skin))")
      ready = true
      configureRate()
      move()
    case "drawn":
      drawn = true
      previous = nil
      move()
      if CommandLine.arguments.contains("--self-test") {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
          self.timer?.invalidate()
          let p = NSPoint(x: 400, y: 480)
          let q = NSPoint(x: 450, y: 480)
          // Simulate a local device without writing the user's preferences.
          self.remote.input(remote: false, local: true, now: ProcessInfo.processInfo.systemUptime)
          for keep in [false, true] {
            self.alwaysKeep = keep
            self.updatePointerMode()
            self.move(testPoint: p, testLeft: false)
            let custom = !self.keepPointer && self.supported
            func matchesMode() -> Bool {
              self.dot.isVisible == custom && self.hidden == custom && self.panel.isVisible
            }
            let move = matchesMode() && (!custom || !self.food.bowl)
            self.move("left", testPoint: p, testLeft: true)
            self.move(testPoint: q, testLeft: true)
            let drag = matchesMode() && self.dragging && (!custom || self.food.bowl)
            self.move(testPoint: q, testLeft: false)
            let drop = matchesMode() && !self.dragging && (!custom || !self.food.bowl)
            self.toggle()
            let pause = !self.dot.isVisible && !self.panel.isVisible && !self.hidden
            self.toggle()
            print("custom", custom, "move", move, "drag", drag, "drop", drop,
                  "pause", pause, "resume", matchesMode())
          }
          self.quit()
        }
      }
    default: fail(String(describing: message.body))
    }
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    ready = false
    drawn = false
    restore()
    webView.reload()
  }
}
let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.run()
