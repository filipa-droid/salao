import UIKit
import WebKit

/// Owns the WKWebView that runs the salon web app and bridges the bits a browser
/// would normally do itself: sharing the backup file, downloads, phone links.
final class WebController: NSObject, ObservableObject {
    let webView: WKWebView
    private var offsetObserver: NSKeyValueObservation?
    private var keyboardObservers: [NSObjectProtocol] = []
    private var keyboardShown = false

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default() // persistent: IndexedDB survives relaunches
        config.setURLSchemeHandler(LocalSchemeHandler(), forURLScheme: LocalSchemeHandler.scheme)
        config.allowsInlineMediaPlayback = true
        config.dataDetectorTypes = []

        let shim = WKUserScript(source: Self.shareShim, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        config.userContentController.addUserScript(shim)

        webView = WKWebView(frame: .zero, configuration: config)
        super.init()

        config.userContentController.add(WeakHandler(self), name: "share")
        config.userContentController.addScriptMessageHandler(NasHandler(), contentWorld: .page, name: "nas")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.isOpaque = false
        let bg = UIColor(named: "LaunchBackground")
        webView.backgroundColor = bg
        webView.scrollView.backgroundColor = bg
        webView.scrollView.bounces = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never // the CSS handles safe areas itself
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        webView.load(URLRequest(url: LocalSchemeHandler.startURL))
        keepPageAtTop()
    }

    /// The page itself never scrolls (only the lists and the agenda grid inside it). iOS sometimes shifts the
    /// whole web view (keyboard, focus, layout changes) and doesn't shift it back, which hid the header under the
    /// status bar. Outside the keyboard, put it back at the top straight away.
    private func keepPageAtTop() {
        let nc = NotificationCenter.default
        keyboardObservers.append(nc.addObserver(forName: UIResponder.keyboardWillShowNotification, object: nil, queue: .main) { [weak self] _ in
            self?.keyboardShown = true
        })
        keyboardObservers.append(nc.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { [weak self] _ in
            self?.keyboardShown = false
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { self?.resetScroll() }
        })
        keyboardObservers.append(nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.resetScroll()
        })
        offsetObserver = webView.scrollView.observe(\.contentOffset, options: [.new]) { [weak self] sv, _ in
            guard let self = self, !self.keyboardShown, sv.contentOffset != .zero else { return }
            DispatchQueue.main.async { if !self.keyboardShown { sv.setContentOffset(.zero, animated: false) } }
        }
    }

    private func resetScroll() {
        guard !keyboardShown, webView.scrollView.contentOffset != .zero else { return }
        webView.scrollView.setContentOffset(.zero, animated: false)
    }

    // MARK: Share sheet (used by «Exportar cópia»)

    /// The web app calls navigator.share({files}) to save its backup. WKWebView's own
    /// support for sharing files is patchy, so route it to the native share sheet.
    private static let shareShim = """
    (() => {
      const pending = {}; let next = 0;
      window.__nativeShareDone = (id, err) => {
        const p = pending[id]; delete pending[id]; if (!p) return;
        if (err) p.reject(new DOMException(err, err)); else p.resolve();
      };
      const def = (k, v) => Object.defineProperty(Navigator.prototype, k, { value: v, configurable: true, writable: true });
      def('canShare', d => !!(d && ((d.files && d.files.length) || d.text || d.url)));
      def('share', async d => {
        d = d || {};
        const files = await Promise.all((d.files || []).map(async f => ({ name: f.name, text: await f.text() })));
        const id = ++next;
        return new Promise((resolve, reject) => {
          pending[id] = { resolve, reject };
          window.webkit.messageHandlers.share.postMessage({ id, title: d.title || '', text: d.text || '', url: d.url || '', files });
        });
      });
    })();
    """

    fileprivate func handleShare(_ body: [String: Any]) {
        let id = body["id"] as? Int ?? 0
        var items: [Any] = []
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("share-\(id)-\(UUID().uuidString)")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        for f in body["files"] as? [[String: Any]] ?? [] {
            let name = (f["name"] as? String).map { ($0 as NSString).lastPathComponent } ?? "ficheiro.json"
            let url = dir.appendingPathComponent(name)
            if (try? (f["text"] as? String ?? "").write(to: url, atomically: true, encoding: .utf8)) != nil { items.append(url) }
        }
        if let t = body["text"] as? String, !t.isEmpty { items.append(t) }
        if let u = body["url"] as? String, let url = URL(string: u) { items.append(url) }

        guard !items.isEmpty else { finishShare(id, error: "DataError"); return }
        #if targetEnvironment(macCatalyst)
        // On the Mac a file is saved with the normal «Save in…» panel (the share sheet has no save option there)
        let files = items.compactMap { $0 as? URL }.filter(\.isFileURL)
        if !files.isEmpty, files.count == items.count {
            exportFiles(files) { [weak self] saved in
                self?.finishShare(id, error: saved ? nil : "AbortError")
                try? FileManager.default.removeItem(at: dir)
            }
            return
        }
        #endif
        presentShareSheet(items) { [weak self] completed in
            self?.finishShare(id, error: completed ? nil : "AbortError")
            try? FileManager.default.removeItem(at: dir)
        }
    }

    #if targetEnvironment(macCatalyst)
    private var exporter: ExportDelegate? // the picker keeps its delegate weak
    private func exportFiles(_ files: [URL], completion: @escaping (Bool) -> Void) {
        guard let top = topViewController() else { completion(false); return }
        let picker = UIDocumentPickerViewController(forExporting: files, asCopy: true)
        let d = ExportDelegate { [weak self] saved in self?.exporter = nil; completion(saved) }
        exporter = d
        picker.delegate = d
        top.present(picker, animated: true)
    }
    #endif

    private func finishShare(_ id: Int, error: String?) {
        let arg = error.map { "'\($0)'" } ?? "null"
        webView.evaluateJavaScript("window.__nativeShareDone && window.__nativeShareDone(\(id), \(arg))")
    }

    private func presentShareSheet(_ items: [Any], completion: @escaping (Bool) -> Void) {
        guard let top = topViewController() else { completion(false); return }
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.completionWithItemsHandler = { _, completed, _, _ in completion(completed) }
        if let pop = vc.popoverPresentationController { // iPad
            pop.sourceView = webView
            pop.sourceRect = CGRect(x: webView.bounds.midX, y: webView.bounds.midY, width: 1, height: 1)
        }
        top.present(vc, animated: true)
    }

    private func topViewController() -> UIViewController? {
        var vc = webView.window?.rootViewController
        while let p = vc?.presentedViewController { vc = p }
        return vc
    }

    // MARK: Automatic backups

    /// Writes today's copy of all data to Documents/Cópias automáticas (visible in the Files app).
    /// One file per day, last 30 days kept. Skipped while the app has no data, so an empty
    /// app never overwrites a good copy.
    func autoBackup() {
        let app = UIApplication.shared
        var task: UIBackgroundTaskIdentifier = .invalid
        task = app.beginBackgroundTask { app.endBackgroundTask(task); task = .invalid }
        let finish = { if task != .invalid { app.endBackgroundTask(task); task = .invalid } }
        // json: the full copy. sig: the same data without the «last copy» date, to tell whether
        // anything really changed since the last upload to the server.
        let js = """
        (() => { const a = window.__app; if (!a) return null;
          const d = a.db.exportData(); const n = (d.dados.clients || []).length + (d.dados.bookings || []).length; // sem clientes nem marcações não há cópia
          if (!n) return null;
          const sig = JSON.stringify(Object.assign({}, d.dados, { settings: (d.dados.settings || []).map(s => Object.assign({}, s, { ultimaCopia: 0 })) }));
          return { json: JSON.stringify(d), sig }; })()
        """
        webView.evaluateJavaScript(js) { [weak self] result, _ in
            guard let r = result as? [String: Any], let json = r["json"] as? String, let sig = r["sig"] as? String else { finish(); return }
            Self.writeLocalCopy(json)
            Task { @MainActor in
                if await NasBackup.shared.autoUpload(json: json, signature: sig) {
                    try? await self?.webView.evaluateJavaScript("window.__app && window.__app.db.saveSettings({ ultimaCopia: Date.now() }); 0")
                }
                finish()
            }
        }
    }

    private static func writeLocalCopy(_ json: String) {
        let fm = FileManager.default
        guard let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
        #if targetEnvironment(macCatalyst)
        let dir = docs.appendingPathComponent("Agenda/Cópias automáticas", isDirectory: true) // no Mac: Documentos › Agenda
        #else
        let dir = docs.appendingPathComponent("Cópias automáticas", isDirectory: true)
        #endif
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX")
        let file = dir.appendingPathComponent("salao-auto-\(f.string(from: Date())).json")
        try? json.write(to: file, atomically: true, encoding: .utf8)

        let old = ((try? fm.contentsOfDirectory(atPath: dir.path)) ?? [])
            .filter { $0.hasPrefix("salao-auto-") && $0.hasSuffix(".json") }
            .sorted(by: >)
            .dropFirst(30)
        for name in old { try? fm.removeItem(at: dir.appendingPathComponent(name)) }
    }
}

#if targetEnvironment(macCatalyst)
private final class ExportDelegate: NSObject, UIDocumentPickerDelegate {
    private let done: (Bool) -> Void
    init(_ done: @escaping (Bool) -> Void) { self.done = done }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { done(!urls.isEmpty) }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { done(false) }
}
#endif

// MARK: - Navigation (phone links, downloads)

extension WebController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { decisionHandler(.download); return }
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { decisionHandler(.allow); return }
        if scheme == LocalSchemeHandler.scheme || scheme == "blob" || scheme == "data" || scheme == "about" {
            decisionHandler(.allow)
        } else {
            // tel:, mailto:, sms:, https: links etc. open in the right iPhone app
            Self.openExternal(url)
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

extension WebController: WKDownloadDelegate {
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let dest = dir.appendingPathComponent(suggestedFilename)
        pendingDownloads[ObjectIdentifier(download)] = dest
        completionHandler(dest)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let url = pendingDownloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
        presentShareSheet([url]) { _ in }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        pendingDownloads.removeValue(forKey: ObjectIdentifier(download))
    }
}

private var pendingDownloads: [ObjectIdentifier: URL] = [:]

// MARK: - External links (WhatsApp)

extension WebController {
    /// Opens a link outside the app. WhatsApp links (whatsapp-business://, whatsapp://) fall back to
    /// https://wa.me/ when that app is not installed.
    /// On the Mac the salon's number is in the normal WhatsApp app (there is no WhatsApp Business for Mac),
    /// so whatsapp-business:// and wa.me links open the normal WhatsApp there.
    static func openExternal(_ url: URL) {
        var url = url
        var scheme = url.scheme?.lowercased() ?? ""
        #if targetEnvironment(macCatalyst)
        if scheme == "whatsapp-business", var c = URLComponents(url: url, resolvingAgainstBaseURL: false) {
            c.scheme = "whatsapp"; if let u = c.url { url = u; scheme = "whatsapp" }
        } else if (scheme == "https" || scheme == "http") && url.host?.lowercased() == "wa.me", let u = whatsappSend(fromWaMe: url) {
            url = u; scheme = "whatsapp"
        }
        #endif
        let target = url // constante: o fecho abaixo não pode apanhar uma variável
        guard scheme == "whatsapp-business" || scheme == "whatsapp" else { UIApplication.shared.open(target); return }
        let fallback = waMe(from: target)
        UIApplication.shared.open(target, options: [:]) { ok in
            guard !ok, let wa = fallback else { return }
            UIApplication.shared.open(wa)
        }
    }

    /// https://wa.me/351…?text=… → whatsapp://send?phone=351…&text=…
    static func whatsappSend(fromWaMe url: URL) -> URL? {
        let phone = url.path.filter(\.isNumber)
        guard !phone.isEmpty else { return nil }
        var c = URLComponents(string: "whatsapp://send")
        var items = [URLQueryItem(name: "phone", value: phone)]
        if let text = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "text" })?.value { items.append(URLQueryItem(name: "text", value: text)) }
        c?.queryItems = items
        let q2 = c?.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B") // «+» would read as a space
        c?.percentEncodedQuery = q2
        return c?.url
    }

    /// whatsapp-business://send?phone=351…&text=… → https://wa.me/351…?text=…
    static func waMe(from url: URL) -> URL? {
        let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let phone = (q.first { $0.name == "phone" }?.value ?? "").filter(\.isNumber)
        var c = URLComponents(string: "https://wa.me/" + phone)
        if let text = q.first(where: { $0.name == "text" })?.value, !text.isEmpty { c?.queryItems = [URLQueryItem(name: "text", value: text)] }
        let q2 = c?.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B") // «+» would read as a space
        c?.percentEncodedQuery = q2
        return c?.url
    }
}

// MARK: - JS alert / confirm / prompt (in case the web app ever uses them)

extension WebController: WKUIDelegate {
    /// Links with target="_blank" (e.g. the WhatsApp buttons) would otherwise do nothing in a WKWebView.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { Self.openExternal(url) }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        guard let top = topViewController() else { completionHandler(); return }
        top.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        guard let top = topViewController() else { completionHandler(false); return }
        top.present(a, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText }
        a.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        guard let top = topViewController() else { completionHandler(nil); return }
        top.present(a, animated: true)
    }
}

// MARK: - Script message bridge

/// WKUserContentController retains its handlers; this avoids a retain cycle.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WebController?
    init(_ target: WebController) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "share", let body = message.body as? [String: Any] else { return }
        target?.handleShare(body)
    }
}

/// Bridge for «Cópia no servidor» in Definições. The page calls
/// webkit.messageHandlers.nas.postMessage({cmd, ...}) and gets a Promise back.
private final class NasHandler: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let b = message.body as? [String: Any] ?? [:]
        let nas = NasBackup.shared
        Task { @MainActor in
            do {
                switch b["cmd"] as? String {
                case "estado":
                    replyHandler(nas.status(), nil)
                case "ligar":
                    let u = (b["utilizador"] as? String ?? "").trimmingCharacters(in: .whitespaces)
                    let p = b["palavra"] as? String ?? ""
                    guard !u.isEmpty, !p.isEmpty else { replyHandler(nil, "Escreve o utilizador e a palavra-passe."); return }
                    try await nas.connect(user: u, password: p, server: b["servidor"] as? String ?? "")
                    replyHandler(nas.status(), nil)
                case "copiar":
                    try await nas.upload(b["texto"] as? String ?? "")
                    replyHandler(nas.status(), nil)
                case "lista":
                    let f = ISO8601DateFormatter()
                    replyHandler(try await nas.list().map { ["nome": $0.name, "data": $0.date.map { f.string(from: $0) } ?? "", "tamanho": $0.size] }, nil)
                case "abrir":
                    replyHandler(try await nas.download(b["nome"] as? String ?? ""), nil)
                case "syncLer":
                    replyHandler(try await nas.syncRead(knownTag: b["etag"] as? String), nil)
                case "syncGravar":
                    let tag = try await nas.syncWrite(b["texto"] as? String ?? "", etag: b["etag"] as? String)
                    replyHandler(["etag": tag], nil)
                case "desligar":
                    nas.disconnect()
                    replyHandler(nas.status(), nil)
                default:
                    replyHandler(nil, "Pedido desconhecido")
                }
            } catch {
                replyHandler(nil, (error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
            }
        }
    }
}
