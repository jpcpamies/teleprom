// TeleProm — a teleprompter that works like a karaoke.
//
// The whole interface is a local web app (src/web) shown in a WKWebView. This file is
// the native shell around it:
// - window, menus and full screen;
// - the bridge the web app calls (`webkit.messageHandlers.native.postMessage({cmd, …})`):
//   the library file (JSON in Application Support), folder picking and scanning,
//   reading scripts (HTML, text, Markdown, PDF, Word, RTF), saving the bundled skills,
//   the texts typed or pasted into the app and the adapted copies of a script;
// - Claude: the app never talks to Anthropic itself and never sees credentials. It runs
//   the Claude Code command (`claude -p`) that the user has installed and signed in to,
//   to put the musicality marks on a plain script;
// - speech recognition (Speech framework), streamed to the web app so the text
//   advances with the voice;
// - updates (Sparkle, in Contents/Frameworks): looks for a new version at launch and once
//   a day, and installs it from its own window. Feed and public key are in Info.plist.
//
// Development helpers:
//   TeleProm --snapshot out.png [--delay 2.5] [--eval "js"] [--state file.json] [--appearance dark]   (prints window.__out)
// loads the app, optionally runs some JavaScript, writes a PNG of the web view and quits.
//   TELEPROM_CLAUDE_BIN=/path/to/fake-claude   uses that executable instead of the real `claude`.
import AppKit
import WebKit
import Speech
import AVFoundation
import PDFKit
import Sparkle

// MARK: - Paths and arguments

let fm = FileManager.default

func argument(_ name: String) -> String? {
    let args = CommandLine.arguments
    guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
    return args[i + 1]
}

let supportDir: URL = {
    let dir = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("TeleProm")
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
}()

/// The library: folders, categories, tags, completed marks and settings. One small JSON file.
let stateURL: URL = argument("--state").map { URL(fileURLWithPath: $0) } ?? supportDir.appendingPathComponent("library.json")

/// Texts added with the "+" of the library: plain .txt files next to the library file
/// (so a `--state` run keeps its own). Created the first time one is saved.
let textsDir = stateURL.deletingLastPathComponent().appendingPathComponent("Textos")

/// Claude runs here, away from any project, so no project instructions leak into its answers.
let claudeWorkDir: URL = {
    let dir = supportDir.appendingPathComponent("claude")
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
}()

let webDir = Bundle.main.resourceURL!.appendingPathComponent("web")
let skillsDir = Bundle.main.resourceURL!.appendingPathComponent("skills")

let scriptExtensions: Set<String> = ["html", "htm", "txt", "md", "markdown", "pdf", "docx", "doc", "rtf", "odt"]

// MARK: - Reading scripts

func readText(_ url: URL) throws -> String {
    let data = try Data(contentsOf: url)
    if let s = String(data: data, encoding: .utf8) { return s }
    var converted: NSString?
    let enc = NSString.stringEncoding(for: data, encodingOptions: nil, convertedString: &converted, usedLossyConversion: nil)
    if enc != 0, let s = converted { return s as String }
    return String(decoding: data, as: UTF8.self)
}

func escapeHTML(_ s: String) -> String {
    s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
}

/// Word, RTF and PDF come in as attributed text. The web app only needs the paragraphs
/// and which words are emphasised (the words to lean on), so that is all that is kept.
/// Emphasis is bold. In a document set entirely in bold (the Word export of the
/// musicality skill), it is the words in a colour other than the body text's.
func simpleHTML(_ text: NSAttributedString) -> String {
    let s = text.string as NSString
    let whole = NSRange(location: 0, length: s.length)

    func isBold(_ value: Any?) -> Bool {
        guard let font = value as? NSFont else { return false }
        let name = font.fontName.lowercased()
        return font.fontDescriptor.symbolicTraits.contains(.bold) || name.contains("bold") || name.contains("black") || name.contains("heavy")
    }
    /// Colour as a coarse key, plus whether it is a real colour (not black, grey or white).
    func colour(_ value: Any?) -> (key: String, vivid: Bool) {
        guard let c = (value as? NSColor)?.usingColorSpace(.sRGB) else { return ("default", false) }
        let key = String(format: "%02x%02x%02x", Int(c.redComponent * 15), Int(c.greenComponent * 15), Int(c.blueComponent * 15))
        return (key, c.saturationComponent > 0.3 && c.brightnessComponent > 0.2)
    }

    var boldCount = 0
    var byColour: [String: Int] = [:]
    text.enumerateAttributes(in: whole) { attrs, r, _ in
        if isBold(attrs[.font]) { boldCount += r.length }
        byColour[colour(attrs[.foregroundColor]).key, default: 0] += r.length
    }
    let allBold = s.length > 0 && Double(boldCount) / Double(s.length) > 0.6
    let bodyColour = byColour.max { $0.value < $1.value }?.key ?? "default"

    var out = ""
    s.enumerateSubstrings(in: whole, options: [.byParagraphs, .substringNotRequired]) { _, range, _, _ in
        guard range.length > 0 else { out += "<p></p>\n"; return }
        var line = ""
        text.enumerateAttributes(in: range) { attrs, r, _ in
            let piece = escapeHTML(s.substring(with: r))
            let emphasis: Bool
            if allBold {
                let c = colour(attrs[.foregroundColor])
                emphasis = c.vivid && c.key != bodyColour
            } else {
                emphasis = isBold(attrs[.font])
            }
            line += emphasis ? "<b>\(piece)</b>" : piece
        }
        out += "<p>\(line)</p>\n"
    }
    return out
}

func readScript(path: String) throws -> [String: Any] {
    if path.hasPrefix("builtin:") {
        let name = String(path.dropFirst("builtin:".count))
        let url = webDir.appendingPathComponent("builtin").appendingPathComponent(name)
        return ["kind": "html", "content": try readText(url)]
    }
    let url = URL(fileURLWithPath: path)
    switch url.pathExtension.lowercased() {
    case "html", "htm":
        return ["kind": "html", "content": try readText(url)]
    case "pdf":
        guard let doc = PDFDocument(url: url) else { throw NSError(domain: "TeleProm", code: 1, userInfo: [NSLocalizedDescriptionKey: "No se puede abrir el PDF."]) }
        var html = ""
        for i in 0..<doc.pageCount {
            if let page = doc.page(at: i), let text = page.attributedString { html += simpleHTML(text) }
        }
        return ["kind": "html", "content": html, "converted": true]
    case "docx", "doc", "rtf", "odt":
        let text = try NSAttributedString(url: url, options: [:], documentAttributes: nil)
        return ["kind": "html", "content": simpleHTML(text), "converted": true]
    default:
        return ["kind": "text", "content": try readText(url)]
    }
}

/// One script as the library lists it.
func fileEntry(_ url: URL, folder: String) -> [String: Any] {
    let values = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
    return [
        "path": url.path,
        "name": url.deletingPathExtension().lastPathComponent,
        "ext": url.pathExtension.lowercased(),
        "folder": folder,
        "dir": url.deletingLastPathComponent().path,
        "mtime": (values?.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000,
        "size": values?.fileSize ?? 0,
    ]
}

/// Every script inside the given folders (recursive, hidden files skipped).
func scanFolders(_ folders: [String]) -> [[String: Any]] {
    var found: [[String: Any]] = []
    var seen = Set<String>()
    for folder in folders {
        let root = URL(fileURLWithPath: folder)
        let keys: [URLResourceKey] = [.isRegularFileKey, .contentModificationDateKey, .fileSizeKey]
        guard let walker = fm.enumerator(at: root, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles, .skipsPackageDescendants]) else { continue }
        for case let url as URL in walker {
            if walker.level > 6 { walker.skipDescendants(); continue }
            let ext = url.pathExtension.lowercased()
            guard scriptExtensions.contains(ext), !url.lastPathComponent.hasPrefix("~$") else { continue }
            guard let values = try? url.resourceValues(forKeys: Set(keys)), values.isRegularFile == true else { continue }
            guard seen.insert(url.path).inserted else { continue }
            found.append(fileEntry(url, folder: folder))
            if found.count >= 5000 { return found }
        }
    }
    return found
}

/// Folders that exist but macOS will not let the app list (access to Documents, Desktop,
/// Downloads or an external disk was refused): they look empty unless the user is told.
func blockedFolders(_ folders: [String]) -> [String] {
    folders.filter { fm.fileExists(atPath: $0) && (try? fm.contentsOfDirectory(atPath: $0)) == nil }
}

// MARK: - Writing (new files only: nothing the user has is ever changed)

/// A title as a file name: no path separators, no leading dot, not too long.
func safeFileName(_ title: String, fallback: String) -> String {
    var name = title.components(separatedBy: CharacterSet(charactersIn: "/:\\").union(.newlines).union(.controlCharacters)).joined(separator: " ")
    name = name.split(separator: " ", omittingEmptySubsequences: true).joined(separator: " ")
    while name.hasPrefix(".") { name.removeFirst() }
    if name.count > 80 { name = String(name.prefix(80)).trimmingCharacters(in: .whitespaces) }
    return name.isEmpty ? fallback : name
}

/// A name nothing has yet in that folder: "Name.ext", "Name 2.ext", "Name 3.ext"…
func freeURL(in dir: URL, name: String, ext: String) -> URL {
    var url = dir.appendingPathComponent("\(name).\(ext)")
    var n = 2
    while fm.fileExists(atPath: url.path) {
        url = dir.appendingPathComponent("\(name) \(n).\(ext)")
        n += 1
    }
    return url
}

/// Saves a text typed or pasted into the app as a .txt of its own.
func saveText(title: String, text: String) throws -> [String: Any] {
    try fm.createDirectory(at: textsDir, withIntermediateDirectories: true)
    let url = freeURL(in: textsDir, name: safeFileName(title, fallback: "Texto"), ext: "txt")
    try text.write(to: url, atomically: true, encoding: .utf8)
    return fileEntry(url, folder: textsDir.path)
}

/// Where the adapted versions go, inside a folder of scripts: one place for all of them.
let adaptedFolderName = "Adaptados con Claude"

/// Saves the adapted version of a script as a new HTML in «Adaptados con Claude», inside the
/// folder of scripts the app was given (`into`): the original is never touched and an existing
/// file is never replaced. When that folder cannot be written (none given, gone, or kept
/// read-only by macOS), it goes with the app's own texts.
func saveAdapted(source: String, html: String, into dest: String?) throws -> [String: Any] {
    let original = URL(fileURLWithPath: source)
    var name = "Guion"
    if !source.hasPrefix("builtin:"), source.hasPrefix("/"), scriptExtensions.contains(original.pathExtension.lowercased()) {
        name = original.deletingPathExtension().lastPathComponent
    }
    var roots: [URL] = []
    var isDir: ObjCBool = false
    if let dest = dest, dest.hasPrefix("/"), fm.fileExists(atPath: dest, isDirectory: &isDir), isDir.boolValue, fm.isWritableFile(atPath: dest) {
        roots.append(URL(fileURLWithPath: dest))
    }
    roots.append(textsDir)
    var lastError: Error?
    for root in roots {
        do {
            let dir = root.appendingPathComponent(adaptedFolderName)
            try fm.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = freeURL(in: dir, name: safeFileName(name, fallback: "Guion"), ext: "html")
            try html.write(to: url, atomically: true, encoding: .utf8)
            return fileEntry(url, folder: root.path)
        } catch {
            lastError = error
        }
    }
    throw lastError ?? NSError(domain: "TeleProm", code: 2, userInfo: [NSLocalizedDescriptionKey: "No se ha podido guardar."])
}

/// Only the app's own texts can be sent to the Trash from the app.
func isOwnText(_ path: String) -> Bool {
    let file = URL(fileURLWithPath: path).standardizedFileURL.path
    return file.hasPrefix(textsDir.standardizedFileURL.path + "/")
}

// MARK: - Claude (through the user's own Claude Code)

/// A GUI app starts with a bare PATH. The user's shell knows where `claude` and `node` live.
/// Worked out once, the first time Claude is needed, and never on the main thread.
enum Shell {
    static let path: String = {
        let home = NSHomeDirectory()
        let fallback = ["\(home)/.npm-global/bin", "\(home)/.local/bin", "\(home)/.claude/local", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].joined(separator: ":")
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/zsh")
        p.arguments = ["-ilc", "printf '\\n__PATH__%s__END__\\n' \"$PATH\""]
        let out = Pipe()
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        p.standardInput = FileHandle.nullDevice
        do { try p.run() } catch { return fallback }
        let deadline = Date().addingTimeInterval(4)
        while p.isRunning && Date() < deadline { usleep(30_000) }
        if p.isRunning { p.terminate(); return fallback }
        let text = String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        if let a = text.range(of: "__PATH__"), let b = text.range(of: "__END__", range: a.upperBound..<text.endIndex) {
            let found = String(text[a.upperBound..<b.lowerBound])
            if !found.isEmpty { return found + ":" + fallback }
        }
        return fallback
    }()
}

func locateClaude() -> String? {
    if let forced = ProcessInfo.processInfo.environment["TELEPROM_CLAUDE_BIN"], fm.isExecutableFile(atPath: forced) { return forced }
    for dir in Shell.path.split(separator: ":") {
        let candidate = String(dir) + "/claude"
        if fm.isExecutableFile(atPath: candidate) { return candidate }
    }
    return nil
}

func claudeEnvironment() -> [String: String] {
    var env = ProcessInfo.processInfo.environment
    env["PATH"] = Shell.path
    // The app uses the user's subscription login, never an API key that happens to be around.
    env.removeValue(forKey: "ANTHROPIC_API_KEY")
    env.removeValue(forKey: "CLAUDECODE")
    return env
}

/// Runs a short command of the claude CLI and returns what it printed.
func runClaude(_ args: [String], timeout: TimeInterval = 20) -> (code: Int32, out: String)? {
    guard let bin = locateClaude() else { return nil }
    let p = Process()
    p.executableURL = URL(fileURLWithPath: bin)
    p.arguments = args
    p.environment = claudeEnvironment()
    p.currentDirectoryURL = claudeWorkDir
    let out = Pipe()
    p.standardOutput = out
    p.standardError = out
    p.standardInput = FileHandle.nullDevice
    do { try p.run() } catch { return nil }
    let deadline = Date().addingTimeInterval(timeout)
    DispatchQueue.global().async { while p.isRunning && Date() < deadline { usleep(50_000) }; if p.isRunning { p.terminate() } }
    let data = out.fileHandleForReading.readDataToEndOfFile()
    p.waitUntilExit()
    return (p.terminationStatus, String(decoding: data, as: UTF8.self))
}

/// Whether Claude Code is there and signed in. Only what the app needs to explain itself:
/// never the email or the organisation.
func claudeStatus() -> [String: Any] {
    guard locateClaude() != nil else { return ["installed": false] }
    var result: [String: Any] = ["installed": true]
    if let status = runClaude(["auth", "status"]), let start = status.out.firstIndex(of: "{"),
       let json = try? JSONSerialization.jsonObject(with: Data(status.out[start...].utf8)) as? [String: Any] {
        result["loggedIn"] = json["loggedIn"] as? Bool ?? false
        result["plan"] = json["subscriptionType"] as? String ?? ""
    }
    return result
}

/// Signing in, out of sight: Claude Code's own `auth login`, started by the app. It opens the
/// browser, waits there for the user and stores the session itself. The app never sees it:
/// it only learns whether the command ended well.
final class ClaudeLogin {
    private let process = Process()
    private let input = Pipe()   // kept open: the command waits on it while the browser works
    private var output = Data()
    private(set) var cancelled = false

    func start(done: @escaping ([String: Any]) -> Void) {
        guard let bin = locateClaude() else { done(["ok": false, "error": "no-cli"]); return }
        process.executableURL = URL(fileURLWithPath: bin)
        process.arguments = ["auth", "login"]
        process.environment = claudeEnvironment()
        process.currentDirectoryURL = claudeWorkDir
        let out = Pipe()
        process.standardOutput = out
        process.standardError = out
        process.standardInput = input
        out.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            if !data.isEmpty { DispatchQueue.main.async { self?.output.append(data) } }
        }
        process.terminationHandler = { [weak self] p in
            DispatchQueue.main.async {
                out.fileHandleForReading.readabilityHandler = nil
                guard let self else { return }
                if self.cancelled { done(["ok": false, "error": "cancelled"]); return }
                // What the command said, without the sign-in address.
                let said = String(decoding: self.output, as: UTF8.self).split(separator: "\n").filter { !$0.contains("http") }.suffix(3).joined(separator: " ")
                done(["ok": p.terminationStatus == 0, "error": p.terminationStatus == 0 ? "" : "failed", "detail": String(said.prefix(300))])
            }
        }
        do { try process.run() } catch { done(["ok": false, "error": "failed", "detail": error.localizedDescription]); return }
        // Nobody signs in after ten minutes: let go of the command.
        DispatchQueue.main.asyncAfter(deadline: .now() + 600) { [weak self] in self?.cancel() }
    }

    func cancel() {
        guard process.isRunning else { return }
        cancelled = true
        process.terminate()
    }
}

/// One request to Claude. The text arrives in pieces through `onText` (a few times a
/// second, each call carrying what is new); `done` gets the whole answer.
final class ClaudeRun {
    private let process = Process()
    private var buffer = Data()
    private var streamed = ""
    private var unsent = ""
    private var flushing = false
    private var final: [String: Any]?
    private var errText = ""
    private var finished = false
    private var cancelled = false
    private let lock = NSLock()

    func start(prompt: String, system: String, model: String, timeout: TimeInterval, onText: @escaping (String) -> Void, done: @escaping ([String: Any]) -> Void) {
        guard let bin = locateClaude() else { done(["ok": false, "error": "no-cli"]); return }
        process.executableURL = URL(fileURLWithPath: bin)
        // No tools, no MCP servers, none of the user's customisations: text in, text out.
        process.arguments = ["-p", "--model", model, "--safe-mode", "--strict-mcp-config", "--tools", "", "--no-session-persistence",
                             "--system-prompt", system, "--output-format", "stream-json", "--verbose", "--include-partial-messages"]
        process.environment = claudeEnvironment()
        process.currentDirectoryURL = claudeWorkDir
        let stdin = Pipe(), stdout = Pipe(), stderr = Pipe()
        process.standardInput = stdin
        process.standardOutput = stdout
        process.standardError = stderr

        stdout.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard let self, !data.isEmpty else { return }
            self.lock.lock()
            self.buffer.append(data)
            var lines: [Data] = []
            while let nl = self.buffer.firstIndex(of: 0x0A) {
                lines.append(self.buffer.subdata(in: self.buffer.startIndex..<nl))
                self.buffer.removeSubrange(self.buffer.startIndex...nl)
            }
            self.lock.unlock()
            for line in lines { self.handle(line: line, onText: onText) }
        }
        stderr.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard let self, !data.isEmpty else { return }
            self.lock.lock(); self.errText += String(decoding: data, as: UTF8.self); self.lock.unlock()
        }
        process.terminationHandler = { [weak self] p in
            guard let self else { return }
            stdout.fileHandleForReading.readabilityHandler = nil
            stderr.fileHandleForReading.readabilityHandler = nil
            let rest = stdout.fileHandleForReading.readDataToEndOfFile()
            self.lock.lock(); self.buffer.append(rest); let tail = self.buffer; self.buffer = Data(); self.lock.unlock()
            for line in tail.split(separator: 0x0A) { self.handle(line: Data(line), onText: onText) }
            self.lock.lock()
            let already = self.finished; self.finished = true
            let final = self.final, streamed = self.streamed, err = self.errText, cancelled = self.cancelled
            self.lock.unlock()
            if already { return }
            var reply: [String: Any]
            if cancelled {
                reply = ["ok": false, "error": "cancelled"]
            } else if let final {
                let text = (final["result"] as? String) ?? streamed
                let isError = (final["is_error"] as? Bool) ?? false
                reply = ["ok": !isError, "text": isError ? "" : text]
                if isError { reply["error"] = classifyClaudeError(text); reply["detail"] = String(text.suffix(600)) }
            } else if p.terminationReason == .uncaughtSignal {
                reply = ["ok": false, "error": "cancelled"]
            } else {
                let detail = err.isEmpty ? streamed : err
                reply = ["ok": false, "error": classifyClaudeError(detail), "detail": String(detail.suffix(600))]
            }
            DispatchQueue.main.async { done(reply) }
        }
        do { try process.run() } catch {
            lock.lock(); finished = true; lock.unlock()
            done(["ok": false, "error": "no-cli", "detail": error.localizedDescription]); return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            stdin.fileHandleForWriting.write(prompt.data(using: .utf8) ?? Data())
            try? stdin.fileHandleForWriting.close()
        }
        // No answer should take this long: stop it rather than leave it hanging.
        DispatchQueue.global().asyncAfter(deadline: .now() + timeout) { [weak self] in self?.cancel(timedOut: true) }
    }

    private func handle(line: Data, onText: @escaping (String) -> Void) {
        guard !line.isEmpty, let obj = try? JSONSerialization.jsonObject(with: line) as? [String: Any], let type = obj["type"] as? String else { return }
        if type == "stream_event", let event = obj["event"] as? [String: Any], let delta = event["delta"] as? [String: Any],
           delta["type"] as? String == "text_delta", let text = delta["text"] as? String {
            lock.lock()
            streamed += text
            unsent += text
            let schedule = !flushing
            flushing = true
            lock.unlock()
            guard schedule else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
                guard let self else { return }
                self.lock.lock(); let piece = self.unsent; self.unsent = ""; self.flushing = false; self.lock.unlock()
                if !piece.isEmpty { onText(piece) }
            }
        } else if type == "result" {
            lock.lock(); final = obj; lock.unlock()
        }
    }

    func cancel(timedOut: Bool = false) {
        guard process.isRunning else { return }
        if timedOut {
            lock.lock(); errText = "timeout"; lock.unlock()
        } else {
            lock.lock(); cancelled = true; lock.unlock()
        }
        process.interrupt()
        DispatchQueue.global().asyncAfter(deadline: .now() + 1.5) { if self.process.isRunning { self.process.terminate() } }
    }
}

/// Turns the CLI's error text into the few cases the web app explains to the user.
func classifyClaudeError(_ text: String) -> String {
    let t = text.lowercased()
    if t == "timeout" { return "timeout" }
    if t.contains("unknown option") || t.contains("unknown argument") { return "old-cli" }
    if t.contains("authenticate") || t.contains("auth login") || t.contains("not logged in") || t.contains("/login") || t.contains("oauth") || t.contains("sign in") { return "login" }
    if t.contains("usage limit") || t.contains("rate limit") || t.contains("limit reached") { return "limit" }
    if t.contains("model") && (t.contains("not found") || t.contains("not available") || t.contains("invalid")) { return "model" }
    return "failed"
}

// MARK: - Permissions (what the voice mode needs)

func microphonePermission() -> String {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: return "granted"
    case .denied: return "denied"
    case .restricted: return "restricted"
    default: return "undetermined"
    }
}

func speechPermission() -> String {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: return "granted"
    case .denied: return "denied"
    case .restricted: return "restricted"
    default: return "undetermined"
    }
}

func permissions() -> [String: Any] { ["mic": microphonePermission(), "speech": speechPermission()] }

// MARK: - Skills bundled with the app

func listSkills() -> [[String: Any]] {
    guard let dirs = try? fm.contentsOfDirectory(at: skillsDir, includingPropertiesForKeys: nil) else { return [] }
    var skills: [[String: Any]] = []
    for dir in dirs.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
        guard let text = try? readText(dir.appendingPathComponent("SKILL.md")) else { continue }
        var name = dir.lastPathComponent, description = ""
        for line in text.components(separatedBy: "\n").prefix(12) {
            if line.hasPrefix("name:") { name = line.dropFirst(5).trimmingCharacters(in: .whitespaces) }
            if line.hasPrefix("description:") { description = line.dropFirst(12).trimmingCharacters(in: .whitespaces) }
        }
        let files = (try? fm.contentsOfDirectory(atPath: dir.path))?.filter { !$0.hasPrefix(".") }.sorted() ?? []
        skills.append(["id": dir.lastPathComponent, "name": name, "description": description, "files": files, "content": text])
    }
    return skills
}

// MARK: - Speech recognition

/// Listens to the microphone and streams what it hears to the web app, which matches it
/// against the script. Recognition tasks are short-lived, so a new one starts whenever
/// the current one ends; the web app only looks at the last few words of each.
/// Invisible band along the top edge that behaves like the title bar the window hides:
/// drag to move the window (to another screen too), double-click to zoom or minimise as the
/// user set in System Settings. The web page keeps its buttons below it.
final class TitleStrip: NSView {
    static let height: CGFloat = 28

    override var mouseDownCanMoveWindow: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func mouseDown(with event: NSEvent) {
        guard let window = window else { return }
        if event.clickCount == 2 {
            switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize" {
            case "Minimize": window.performMiniaturize(nil)
            case "None": break
            default: window.performZoom(nil)
            }
            return
        }
        window.performDrag(with: event)
    }
}

final class SpeechListener {
    var emit: (([String: Any]) -> Void)?
    private let engine = AVAudioEngine()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private let lock = NSLock()
    private var running = false
    private var generation = 0
    private var segmentStart = Date()
    private var quickFailures = 0
    private var onDevice = false
    private var hints: [String] = []
    private var level: Float = 0
    private var timer: Timer?

    func start(locale: String, hints: [String], reply: @escaping ([String: Any]) -> Void) {
        stop()
        SFSpeechRecognizer.requestAuthorization { status in
            DispatchQueue.main.async {
                guard status == .authorized else { reply(["ok": false, "error": "speech-denied"]); return }
                AVCaptureDevice.requestAccess(for: .audio) { granted in
                    DispatchQueue.main.async {
                        guard granted else { reply(["ok": false, "error": "mic-denied"]); return }
                        do {
                            try self.begin(locale: locale, hints: hints)
                            reply(["ok": true, "onDevice": self.onDevice])
                        } catch {
                            self.stop()
                            reply(["ok": false, "error": error.localizedDescription])
                        }
                    }
                }
            }
        }
    }

    private func begin(locale: String, hints: [String]) throws {
        guard let rec = SFSpeechRecognizer(locale: Locale(identifier: locale)) else {
            throw NSError(domain: "TeleProm", code: 2, userInfo: [NSLocalizedDescriptionKey: "El reconocimiento de voz no está disponible para este idioma."])
        }
        guard rec.isAvailable else {
            throw NSError(domain: "TeleProm", code: 3, userInfo: [NSLocalizedDescriptionKey: "El reconocimiento de voz no está disponible ahora mismo."])
        }
        recognizer = rec
        onDevice = rec.supportsOnDeviceRecognition
        self.hints = hints

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else {
            throw NSError(domain: "TeleProm", code: 4, userInfo: [NSLocalizedDescriptionKey: "No se encuentra ningún micrófono."])
        }
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
            guard let self else { return }
            self.lock.lock(); let req = self.request; self.lock.unlock()
            req?.append(buffer)
            if let ch = buffer.floatChannelData?[0] {
                let n = Int(buffer.frameLength)
                var sum: Float = 0, count: Float = 0
                var i = 0
                while i < n { sum += ch[i] * ch[i]; count += 1; i += 8 }
                self.level = count > 0 ? (sum / count).squareRoot() : 0
            }
        }
        engine.prepare()
        try engine.start()
        running = true
        quickFailures = 0
        newTask()
        timer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
            guard let self, self.running else { return }
            self.emit?(["type": "level", "value": min(1, Double(self.level) * 9)])
            // Server recognition stops after about a minute: close the segment before that.
            if !self.onDevice, Date().timeIntervalSince(self.segmentStart) > 50 {
                self.segmentStart = Date()
                self.lock.lock(); let req = self.request; self.lock.unlock()
                req?.endAudio()
            }
        }
    }

    private func newTask() {
        guard running, let rec = recognizer else { return }
        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        req.taskHint = .dictation
        if onDevice { req.requiresOnDeviceRecognition = true }
        if #available(macOS 13, *) { req.addsPunctuation = false }
        if !hints.isEmpty { req.contextualStrings = hints }
        lock.lock(); request = req; lock.unlock()
        generation += 1
        let gen = generation
        segmentStart = Date()
        task = rec.recognitionTask(with: req) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, self.running, gen == self.generation else { return }
                if let result {
                    self.emit?(["type": "speech", "seg": gen, "text": result.bestTranscription.formattedString, "final": result.isFinal])
                }
                if error != nil || result?.isFinal == true { self.restart() }
            }
        }
    }

    private func restart() {
        if Date().timeIntervalSince(segmentStart) < 1 { quickFailures += 1 } else { quickFailures = 0 }
        if quickFailures > 8 {
            stop()
            emit?(["type": "speech-error", "error": "El reconocimiento de voz se ha detenido. Vuelve a pulsar reproducir."])
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak self] in self?.newTask() }
    }

    func stop() {
        guard running || engine.isRunning else { return }
        running = false
        generation += 1
        timer?.invalidate(); timer = nil
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        lock.lock(); let req = request; request = nil; lock.unlock()
        req?.endAudio()
        task?.cancel(); task = nil
    }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, SPUStandardUserDriverDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private let speech = SpeechListener()
    private var madeBackup = false
    private var claudeRuns: [String: ClaudeRun] = [:]
    private var claudeLogin: ClaudeLogin?
    private var updates: SPUStandardUpdaterController?
    private var reading = false         // a script is on screen (the page says so)
    private var updateWaiting = false   // a new version was found while reading

    /// Once the app runs from somewhere else the installer disk is no longer needed, and while it
    /// stays mounted macOS lists the copy inside it as a second app. Sparkle's own mounts are hidden.
    private func ejectInstallerDisk() {
        let own = Bundle.main.bundleURL.resolvingSymlinksInPath().path
        let name = Bundle.main.bundleURL.lastPathComponent
        guard let id = Bundle.main.bundleIdentifier else { return }
        DispatchQueue.global(qos: .utility).async {
            let volumes = FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: [.volumeIsReadOnlyKey], options: [.skipHiddenVolumes]) ?? []
            for volume in volumes where volume.path.hasPrefix("/Volumes/") && !own.hasPrefix(volume.path + "/") {
                guard (try? volume.resourceValues(forKeys: [.volumeIsReadOnlyKey]))?.volumeIsReadOnly == true,
                      Bundle(url: volume.appendingPathComponent(name))?.bundleIdentifier == id else { continue }
                try? NSWorkspace.shared.unmountAndEjectDevice(at: volume)
            }
        }
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        // The updater starts its daily check here. Snapshot runs (development) stay offline.
        if argument("--snapshot") == nil {
            ejectInstallerDisk()
            updates = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: nil, userDriverDelegate: self)
        }
        buildMenu()

        let config = WKWebViewConfiguration()
        // The plain message handler exists since macOS 10.10; replies travel back as a
        // script call (see `reply`), so nothing here needs the macOS 11 reply-handler API.
        config.userContentController.add(self, name: "native")
        if let pre = argument("--pre") {   // development: script run before the page's own
            config.userContentController.addUserScript(WKUserScript(source: pre, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        config.mediaTypesRequiringUserActionForPlayback = []
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        if #available(macOS 13.3, *) { webView.isInspectable = true }

        if webView.responds(to: NSSelectorFromString("_setDrawsBackground:")) { webView.setValue(false, forKey: "drawsBackground") }
        // Pictures are light unless asked for; the app itself follows the system.
        if argument("--snapshot") != nil { NSApp.appearance = NSAppearance(named: argument("--appearance") == "dark" ? .darkAqua : .aqua) }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 800),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                          backing: .buffered, defer: false)
        window.title = "TeleProm"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.minSize = NSSize(width: 880, height: 560)
        // The same grounds as --bg in app.css, so nothing flashes white before the page is drawn.
        window.backgroundColor = NSColor(name: nil) { look in
            look.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? NSColor(srgbRed: 33 / 255, green: 33 / 255, blue: 33 / 255, alpha: 1) : .white
        }
        window.isReleasedWhenClosed = false
        window.collectionBehavior.insert(.fullScreenPrimary)
        // The page fills the whole window, title bar included, so a web view alone would swallow
        // every drag. A thin native strip on top gives back what the hidden title bar did.
        let content = NSView(frame: NSRect(x: 0, y: 0, width: 1240, height: 800))
        webView.frame = content.bounds
        webView.autoresizingMask = [.width, .height]
        content.addSubview(webView)
        let strip = TitleStrip(frame: NSRect(x: 0, y: content.bounds.height - TitleStrip.height, width: content.bounds.width, height: TitleStrip.height))
        strip.autoresizingMask = [.width, .minYMargin]
        content.addSubview(strip)
        window.contentView = content
        // In full screen there is no window to move: the strip steps aside so clicks reach the page.
        NotificationCenter.default.addObserver(forName: NSWindow.willEnterFullScreenNotification, object: window, queue: .main) { _ in strip.isHidden = true }
        NotificationCenter.default.addObserver(forName: NSWindow.didExitFullScreenNotification, object: window, queue: .main) { _ in strip.isHidden = false }
        window.center()
        window.setFrameAutosaveName("TeleProm.main")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        speech.emit = { [weak self] message in self?.send(message) }
        webView.loadFileURL(webDir.appendingPathComponent("index.html"), allowingReadAccessTo: webDir)

        if let out = argument("--snapshot") { scheduleSnapshot(to: out) }
        // Besides the daily check, look for a new version at every launch. Silent unless there is one.
        updates?.updater.checkForUpdatesInBackground()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        speech.stop()
        claudeRuns.values.forEach { $0.cancel() }
        claudeLogin?.cancel()
    }
    func applicationDidBecomeActive(_ notification: Notification) { send(["type": "app-active"]) }

    // MARK: Web → native

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        // Every call carries an id; the answer goes back to the page under the same id.
        let id = body["id"] as? Int ?? -1
        let replyHandler: (Any?, String?) -> Void = { [weak self] value, error in
            self?.reply(id: id, value: value, error: error)
        }
        switch cmd {
        case "state.load":
            replyHandler((try? String(contentsOf: stateURL, encoding: .utf8)) ?? "", nil)

        case "state.save":
            guard let json = body["json"] as? String else { replyHandler(nil, "missing json"); return }
            if !madeBackup, fm.fileExists(atPath: stateURL.path) {
                let backup = stateURL.deletingLastPathComponent().appendingPathComponent("library.backup.json")
                try? fm.removeItem(at: backup)
                try? fm.copyItem(at: stateURL, to: backup)
            }
            madeBackup = true
            do { try json.write(to: stateURL, atomically: true, encoding: .utf8); replyHandler(true, nil) }
            catch { replyHandler(nil, error.localizedDescription) }

        case "folder.pick":
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.allowsMultipleSelection = true
            panel.canCreateDirectories = true
            panel.prompt = "Añadir"
            panel.message = "Elige la carpeta donde guardas los guiones"
            panel.beginSheetModal(for: window) { response in
                replyHandler(response == .OK ? panel.urls.map { $0.path } : [String](), nil)
            }

        case "library.scan":
            let folders = body["folders"] as? [String] ?? []
            DispatchQueue.global(qos: .userInitiated).async {
                let files = scanFolders(folders)
                let missing = folders.filter { !fm.fileExists(atPath: $0) }
                let blocked = blockedFolders(folders)
                DispatchQueue.main.async { replyHandler(["files": files, "missing": missing, "blocked": blocked], nil) }
            }

        case "script.read":
            let path = body["path"] as? String ?? ""
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let result = try readScript(path: path)
                    DispatchQueue.main.async { replyHandler(result, nil) }
                } catch {
                    DispatchQueue.main.async { replyHandler(nil, error.localizedDescription) }
                }
            }

        case "file.reveal":
            if let path = body["path"] as? String {
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
            }
            replyHandler(true, nil)

        case "text.save":
            guard let text = body["text"] as? String, !text.isEmpty, text.utf8.count < 5_000_000 else { replyHandler(nil, "missing text"); return }
            do { replyHandler(try saveText(title: body["title"] as? String ?? "", text: text), nil) }
            catch { replyHandler(nil, error.localizedDescription) }

        case "text.trash":
            guard let path = body["path"] as? String, isOwnText(path) else { replyHandler(nil, "not a text of the app"); return }
            do { try fm.trashItem(at: URL(fileURLWithPath: path), resultingItemURL: nil); replyHandler(true, nil) }
            catch { replyHandler(nil, error.localizedDescription) }

        case "script.saveAdapted":
            guard let html = body["html"] as? String, !html.isEmpty, html.utf8.count < 5_000_000 else { replyHandler(nil, "missing html"); return }
            do { replyHandler(try saveAdapted(source: body["source"] as? String ?? "", html: html, into: body["folder"] as? String), nil) }
            catch { replyHandler(nil, error.localizedDescription) }

        case "claude.status":
            DispatchQueue.global(qos: .userInitiated).async {
                let status = claudeStatus()
                DispatchQueue.main.async { replyHandler(status, nil) }
            }

        case "claude.login":
            // Signing in happens in Claude Code itself: the browser is all the user sees.
            claudeLogin?.cancel()
            let attempt = ClaudeLogin()
            claudeLogin = attempt
            DispatchQueue.global(qos: .userInitiated).async {
                _ = Shell.path   // the first use may take a moment: keep it off the main thread
                DispatchQueue.main.async {
                    attempt.start { [weak self] reply in
                        if self?.claudeLogin === attempt { self?.claudeLogin = nil }
                        replyHandler(reply, nil)
                    }
                }
            }

        case "claude.login.cancel":
            claudeLogin?.cancel()
            replyHandler(true, nil)

        case "claude.run":
            guard let run = body["run"] as? String, let prompt = body["prompt"] as? String else { replyHandler(nil, "missing prompt"); return }
            let system = body["system"] as? String ?? ""
            let model = body["model"] as? String ?? "claude-sonnet-5-5"
            let timeout = min(900, max(60, body["timeout"] as? Double ?? 300))
            let job = ClaudeRun()
            claudeRuns[run] = job
            DispatchQueue.global(qos: .userInitiated).async {
                _ = Shell.path
                DispatchQueue.main.async {
                    job.start(prompt: prompt, system: system, model: model, timeout: timeout,
                              onText: { [weak self] text in self?.send(["type": "claude-text", "run": run, "text": text]) },
                              done: { [weak self] reply in self?.claudeRuns[run] = nil; replyHandler(reply, nil) })
                }
            }

        case "claude.cancel":
            if let run = body["run"] as? String { claudeRuns[run]?.cancel() }
            replyHandler(true, nil)

        case "skills.list":
            replyHandler(listSkills(), nil)

        case "skills.save":
            guard let id = body["id"] as? String, !id.contains("/"), !id.contains("..") else { replyHandler(nil, "bad skill"); return }
            let source = skillsDir.appendingPathComponent(id)
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.canCreateDirectories = true
            panel.prompt = "Guardar aquí"
            panel.message = "Elige dónde guardar la carpeta del skill «\(id)»"
            panel.directoryURL = fm.urls(for: .downloadsDirectory, in: .userDomainMask).first
            panel.beginSheetModal(for: window) { response in
                guard response == .OK, let dir = panel.url else { replyHandler(NSNull(), nil); return }
                let target = dir.appendingPathComponent(id)
                do {
                    if fm.fileExists(atPath: target.path) {
                        // Never overwrite silently: keep the old copy next to the new one.
                        let stamp = Int(Date().timeIntervalSince1970)
                        try fm.moveItem(at: target, to: dir.appendingPathComponent("\(id)-anterior-\(stamp)"))
                    }
                    try fm.copyItem(at: source, to: target)
                    NSWorkspace.shared.activateFileViewerSelecting([target])
                    replyHandler(target.path, nil)
                } catch { replyHandler(nil, error.localizedDescription) }
            }

        case "speech.start":
            let locale = body["locale"] as? String ?? "es-ES"
            let hints = body["hints"] as? [String] ?? []
            speech.start(locale: locale, hints: hints) { replyHandler($0, nil) }

        case "permissions.status":
            replyHandler(permissions(), nil)

        case "permissions.request":
            // macOS shows its own dialog the first time; once answered, this returns at once
            // and the only way to change the answer is System Settings.
            if body["kind"] as? String == "mic" {
                AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { replyHandler(permissions(), nil) } }
            } else {
                SFSpeechRecognizer.requestAuthorization { _ in DispatchQueue.main.async { replyHandler(permissions(), nil) } }
            }

        case "speech.stop":
            speech.stop()
            replyHandler(true, nil)

        case "window.fullscreen":
            window.toggleFullScreen(nil)
            replyHandler(true, nil)

        case "window.exitFullscreen":
            // Escape leaves full screen first; the reply says whether there was one to leave.
            let full = window.styleMask.contains(.fullScreen)
            if full { window.toggleFullScreen(nil) }
            replyHandler(full, nil)

        case "app.info":
            let info = Bundle.main.infoDictionary ?? [:]
            replyHandler(["version": info["CFBundleShortVersionString"] as? String ?? "", "statePath": stateURL.path, "textsPath": textsDir.path,
                          "osMajor": ProcessInfo.processInfo.operatingSystemVersion.majorVersion], nil)

        case "clipboard.copy":
            let board = NSPasteboard.general
            board.clearContents()
            replyHandler(board.setString(body["text"] as? String ?? "", forType: .string), nil)

        case "updates.check":
            guard let updates else { replyHandler(false, nil); return }
            updates.checkForUpdates(nil)
            replyHandler(true, nil)

        case "updates.hold":
            // The page tells when a script is on screen. A version found meanwhile waits
            // (see the delegate methods below) and is shown when the script is closed.
            reading = body["on"] as? Bool ?? false
            if !reading, updateWaiting {
                updateWaiting = false
                updates?.checkForUpdates(nil)
            }
            replyHandler(true, nil)

        case "url.open":
            if let s = body["url"] as? String, let url = URL(string: s), ["https", "http", "x-apple.systempreferences"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
            replyHandler(true, nil)

        default:
            replyHandler(nil, "unknown command: \(cmd)")
        }
    }

    // MARK: Native → web

    /// JSON that is safe to paste into a script: U+2028 and U+2029 end a line in older JavaScript.
    private func scriptJSON(_ object: Any) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: object), let json = String(data: data, encoding: .utf8) else { return nil }
        return json.replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }

    private func send(_ message: [String: Any]) {
        guard let json = scriptJSON(message) else { return }
        webView?.evaluateJavaScript("window.TPNative && window.TPNative.emit(\(json))", completionHandler: nil)
    }

    private func reply(id: Int, value: Any?, error: String?) {
        var answer: [String: Any] = ["id": id]
        if let error { answer["error"] = error } else { answer["value"] = value ?? NSNull() }
        // A value JSON cannot carry must still settle the call, or the page would wait for ever.
        let json = (JSONSerialization.isValidJSONObject(answer) ? scriptJSON(answer) : nil)
            ?? "{\"id\":\(id),\"error\":\"unreadable answer\"}"
        webView?.evaluateJavaScript("window.TPNative && window.TPNative.reply(\(json))", completionHandler: nil)
    }

    // Links never navigate the app away from its own page.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.isFileURL, url.path.hasPrefix(webDir.path) { decisionHandler(.allow); return }
        if action.navigationType == .linkActivated, let url = action.request.url, ["https", "http"].contains(url.scheme ?? "") {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }

    // MARK: Updates

    // Sparkle shows a version found by a scheduled check on its own, except while a script
    // is on screen: its window must never cover a reading. Then it waits for `updates.hold`.
    var supportsGentleScheduledUpdateReminders: Bool { true }

    func standardUserDriverShouldHandleShowingScheduledUpdate(_ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool) -> Bool {
        !reading
    }

    func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        if !handleShowingUpdate { updateWaiting = true }
    }

    func standardUserDriverWillFinishUpdateSession() { updateWaiting = false }

    // MARK: Menu

    private func buildMenu() {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let item = NSMenuItem(); let menu = NSMenu(title: title)
            items.forEach { menu.addItem($0) }
            item.submenu = menu; main.addItem(item)
        }
        func item(_ title: String, _ action: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: key); i.keyEquivalentModifierMask = mods; return i
        }
        // The updater enables and disables its own menu item; without it (snapshot runs) it stays off.
        let checkForUpdates = item("Buscar actualizaciones…", #selector(SPUStandardUpdaterController.checkForUpdates(_:)))
        checkForUpdates.target = updates
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        add("TeleProm", [
            item("Acerca de TeleProm", #selector(NSApplication.orderFrontStandardAboutPanel(_:))),
            item("Versión \(version)", nil),
            checkForUpdates,
            .separator(),
            item("Ajustes…", #selector(openSettings), ","),
            .separator(),
            item("Ocultar TeleProm", #selector(NSApplication.hide(_:)), "h"),
            item("Ocultar otros", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
            .separator(),
            item("Salir de TeleProm", #selector(NSApplication.terminate(_:)), "q"),
        ])
        add("Archivo", [
            item("Nuevo texto…", #selector(newText), "n"),
            item("Añadir carpeta de guiones…", #selector(addFolder), "o"),
            item("Actualizar biblioteca", #selector(refreshLibrary), "r"),
            .separator(),
            item("Cerrar ventana", #selector(NSWindow.performClose(_:)), "w"),
        ])
        add("Edición", [
            item("Deshacer", Selector(("undo:")), "z"),
            item("Rehacer", Selector(("redo:")), "z", [.command, .shift]),
            .separator(),
            item("Cortar", #selector(NSText.cut(_:)), "x"),
            item("Copiar", #selector(NSText.copy(_:)), "c"),
            item("Pegar", #selector(NSText.paste(_:)), "v"),
            item("Seleccionar todo", #selector(NSText.selectAll(_:)), "a"),
        ])
        add("Visualización", [
            item("Pantalla completa", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        add("Ventana", [
            item("Minimizar", #selector(NSWindow.performMiniaturize(_:)), "m"),
            item("Zoom", #selector(NSWindow.performZoom(_:))),
        ])
        NSApp.mainMenu = main
    }

    @objc private func openSettings() { send(["type": "menu", "action": "settings"]) }
    @objc private func newText() { send(["type": "menu", "action": "new-text"]) }
    @objc private func addFolder() { send(["type": "menu", "action": "add-folder"]) }
    @objc private func refreshLibrary() { send(["type": "menu", "action": "refresh"]) }

    // MARK: Snapshot (development)

    private func scheduleSnapshot(to path: String) {
        let delay = Double(argument("--delay") ?? "") ?? 2.5
        let js = argument("--eval")
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) {
            if let js { self.webView.evaluateJavaScript(js) { _, error in if let error { print("eval error: \(error)") } } }
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                // Whatever the --eval script left in window.__out is printed, for scripted checks.
                self.webView.evaluateJavaScript("JSON.stringify(window.__out === undefined ? null : window.__out)") { out, _ in
                    if let out = out as? String, out != "null" { print("out: \(out)") }
                }
                self.webView.takeSnapshot(with: nil) { image, error in
                    if let tiff = image?.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                       let png = rep.representation(using: .png, properties: [:]) {
                        try? png.write(to: URL(fileURLWithPath: path))
                        print("snapshot: \(path)")
                    } else {
                        print("snapshot failed: \(String(describing: error))")
                    }
                    NSApp.terminate(nil)
                }
            }
        }
    }
}

// macOS 26 puts icons on some menu items by itself and indents the rest: menus are text only.
UserDefaults.standard.register(defaults: ["NSMenuEnableActionImages": false])
let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
