import Foundation
import Security
import CryptoKit

/// Copies the salon data to the WebDAV share on the NAS (reached through a Tailscale Funnel).
/// The login is typed once in Definições and kept in the iPhone Keychain; the web app never
/// stores it. One file per day (salao-yyyy-MM-dd.json), overwritten during the day, so the
/// server keeps a history of one copy per day.
final class NasBackup {
    static let shared = NasBackup()
    /// Default server; can be changed in Definições when connecting.
    static let defaultFolder = "https://salao-backup.airplane-fence.ts.net/salao-backups/"
    /// The WebDAV folder the copies go to (always ends in «/»).
    var folder: URL { URL(string: defaults.string(forKey: "nas.url") ?? Self.defaultFolder)! }

    /// Accepts what she types («servidor.com/pasta», with or without https://) and
    /// returns a clean https folder URL, or nil if it is not usable.
    static func normalise(_ raw: String) -> URL? {
        var t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty { t = defaultFolder }
        if !t.lowercased().hasPrefix("http://") && !t.lowercased().hasPrefix("https://") { t = "https://" + t }
        if !t.hasSuffix("/") { t += "/" }
        #if DEBUG
        let okScheme: Set<String> = ["https", "http"]
        #else
        let okScheme: Set<String> = ["https"]
        #endif
        guard let u = URL(string: t), okScheme.contains(u.scheme?.lowercased() ?? ""), u.host?.isEmpty == false else { return nil }
        #if DEBUG
        if u.scheme?.lowercased() == "http", !["localhost", "127.0.0.1"].contains(u.host ?? "") { return nil }
        #endif
        return u
    }

    private let defaults = UserDefaults.standard

    #if DEBUG
    /// Só para testes automáticos: SALAO_TEST_NAS="utilizador|palavra|http://127.0.0.1:porta/pasta/"
    /// liga a cópia no servidor sem escrever nada no ecrã. Nunca usado no dia a dia.
    private init() {
        if let t = ProcessInfo.processInfo.environment["SALAO_TEST_NAS"] {
            let p = t.components(separatedBy: "|")
            if p.count == 3, let u = Self.normalise(p[2]), ["localhost", "127.0.0.1"].contains(u.host ?? "") {
                defaults.set(u.absoluteString, forKey: "nas.url")
                savePassword(p[1], user: p[0])
                defaults.set(p[0], forKey: "nas.user")
                defaults.set(false, forKey: "nas.authBroken")
            }
        }
    }
    #endif
    private let keychainService = "pt.salao.agenda.nas"

    enum Failure: LocalizedError {
        case notConnected, auth, offline, server(Int), badURL, conflict
        var errorDescription: String? {
            switch self {
            case .notConnected: return "A cópia no servidor não está ligada."
            case .auth: return "Utilizador ou palavra-passe errados."
            case .offline: return "Sem ligação ao servidor. Verifica a internet e tenta outra vez."
            case .server(404): return "Não encontrei a pasta no servidor. Confirma o endereço."
            case .server(let c): return "O servidor respondeu com um erro (\(c)). Tenta mais tarde."
            case .badURL: return "O endereço do servidor tem de começar por https://"
            case .conflict: return "CONFLITO"
            }
        }
    }

    // MARK: State

    var user: String? { defaults.string(forKey: "nas.user") }
    var isConnected: Bool { user != nil && password() != nil }
    var lastUpload: Date? { defaults.object(forKey: "nas.last") as? Date }
    /// Last automatic-upload problem, shown in Definições. Cleared by any successful upload.
    var lastError: String? { defaults.string(forKey: "nas.error") }
    /// After a wrong password the automatic uploads stop, so the NAS does not block the address.
    private var authBroken: Bool { defaults.bool(forKey: "nas.authBroken") }

    func status() -> [String: Any] {
        var s: [String: Any] = ["ligado": isConnected, "servidor": folder.absoluteString, "servidorPadrao": Self.defaultFolder,
                                "mac": ProcessInfo.processInfo.isMacCatalystApp || ProcessInfo.processInfo.isiOSAppOnMac]
        if let u = user { s["utilizador"] = u }
        if let d = lastUpload { s["ultima"] = d.timeIntervalSince1970 * 1000 }
        if let e = lastError { s["erro"] = e }
        return s
    }

    // MARK: Connect / disconnect

    func connect(user: String, password: String, server: String) async throws {
        guard let url = Self.normalise(server) else { throw Failure.badURL }
        _ = try await send("PROPFIND", url, user: user, password: password,
                           headers: ["Depth": "0"], ok: [207])
        defaults.set(url.absoluteString, forKey: "nas.url")
        savePassword(password, user: user)
        defaults.set(user, forKey: "nas.user")
        defaults.removeObject(forKey: "nas.error")
        defaults.set(false, forKey: "nas.authBroken")
    }

    func disconnect() {
        deletePassword()
        for k in ["nas.url", "nas.user", "nas.last", "nas.error", "nas.authBroken", "nas.sig"] { defaults.removeObject(forKey: k) }
    }

    // MARK: Upload / list / download

    func upload(_ json: String) async throws {
        let (u, p) = try login()
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; f.locale = Locale(identifier: "en_US_POSIX")
        // o Mac guarda com outro nome, para nunca escrever por cima da cópia do iPhone
        let quem = ProcessInfo.processInfo.isMacCatalystApp ? "salao-mac-" : "salao-"
        let url = folder.appendingPathComponent("\(quem)\(f.string(from: Date())).json")
        do {
            _ = try await send("PUT", url, user: u, password: p, body: Data(json.utf8),
                               headers: ["Content-Type": "application/json"], ok: [200, 201, 204])
            defaults.set(Date(), forKey: "nas.last")
            defaults.removeObject(forKey: "nas.error")
        } catch {
            remember(error)
            throw error
        }
    }

    /// Automatic upload when the app goes to the background: only if connected, the password
    /// still works and the data changed since the last automatic upload.
    func autoUpload(json: String, signature: String) async -> Bool {
        guard isConnected, !authBroken else { return false }
        let sig = SHA256.hash(data: Data(signature.utf8)).map { String(format: "%02x", $0) }.joined()
        guard sig != defaults.string(forKey: "nas.sig") else { return false }
        do {
            try await upload(json)
            defaults.set(sig, forKey: "nas.sig")
            return true
        } catch { return false }
    }

    struct Copy { let name: String; let date: Date?; let size: Int }

    func list() async throws -> [Copy] {
        let (u, p) = try login()
        let body = #"<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/><d:getcontentlength/></d:prop></d:propfind>"#
        let data = try await send("PROPFIND", folder, user: u, password: p, body: Data(body.utf8),
                                  headers: ["Depth": "1", "Content-Type": "application/xml"], ok: [207])
        return PropfindParser.parse(data)
            .filter { $0.name.hasPrefix("salao-") && $0.name.hasSuffix(".json") }
            .sorted { $0.name > $1.name }
    }

    func download(_ name: String) async throws -> String {
        let (u, p) = try login()
        let safe = (name as NSString).lastPathComponent
        let data = try await send("GET", folder.appendingPathComponent(safe), user: u, password: p, ok: [200])
        return String(decoding: data, as: UTF8.self)
    }

    // MARK: Sync (one shared file that both apps read, merge and write back)

    static let syncFile = "agenda-sync.json"

    /// Reads the sync file. With `knownTag`, answers `["igual": true]` if it did not change.
    /// A missing file answers no `texto`. `etag` is the server's ETag or, if it gives none, a hash.
    func syncRead(knownTag: String?) async throws -> [String: Any] {
        let (u, p) = try syncLogin()
        do { return try await syncReadInner(knownTag: knownTag, u, p) } catch { if case Failure.auth = error { remember(error) }; throw error }
    }

    private func syncReadInner(knownTag: String?, _ u: String, _ p: String) async throws -> [String: Any] {
        let url = folder.appendingPathComponent(Self.syncFile)
        var h: [String: String] = [:]
        if let k = knownTag, !k.hasPrefix("h:") { h["If-None-Match"] = k }
        let (data, code, tag) = try await sendFull("GET", url, user: u, password: p, headers: h, ok: [200, 304, 404])
        if code == 304 { return ["igual": true] }
        if code == 404 { return ["etag": NSNull()] }
        let etag = tag ?? ("h:" + Self.hash(data))
        if let k = knownTag, k == etag { return ["igual": true] }
        return ["texto": String(decoding: data, as: UTF8.self), "etag": etag]
    }

    /// Writes the sync file only if nobody changed it since `etag` was read (nil = it did not exist).
    /// Throws `.conflict` if someone did.
    func syncWrite(_ json: String, etag: String?) async throws -> String {
        let (u, p) = try syncLogin()
        do { return try await syncWriteInner(json, etag: etag, u, p) } catch { if case Failure.auth = error { remember(error) }; throw error }
    }

    private func syncWriteInner(_ json: String, etag: String?, _ u: String, _ p: String) async throws -> String {
        let url = folder.appendingPathComponent(Self.syncFile)
        let body = Data(json.utf8)
        var h = ["Content-Type": "application/json"]
        if let e = etag, !e.hasPrefix("h:") { h["If-Match"] = e }
        else if etag == nil { h["If-None-Match"] = "*" }
        else if let e = etag {
            // the server gives no ETag: check by hand that the file is still the one that was read
            let (cur, code, _) = try await sendFull("GET", url, user: u, password: p, ok: [200, 404])
            if code == 404 || "h:" + Self.hash(cur) != e { throw Failure.conflict }
        }
        let (_, code, tag) = try await sendFull("PUT", url, user: u, password: p, body: body, headers: h, ok: [200, 201, 204, 412])
        if code == 412 { throw Failure.conflict }
        return tag ?? ("h:" + Self.hash(body))
    }

    /// After a wrong password nothing is tried again (the NAS blocks addresses that fail too often).
    private func syncLogin() throws -> (String, String) {
        if authBroken { throw Failure.auth }
        return try login()
    }

    private static func hash(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }

    // MARK: HTTP

    private func login() throws -> (String, String) {
        guard let u = user, let p = password() else { throw Failure.notConnected }
        return (u, p)
    }

    private func remember(_ error: Error) {
        if let f = error as? Failure, case .auth = f {
            defaults.set(true, forKey: "nas.authBroken")
            defaults.set("A palavra-passe do servidor deixou de funcionar. Desliga e volta a ligar.", forKey: "nas.error")
        } else {
            defaults.set((error as? LocalizedError)?.errorDescription ?? Failure.offline.errorDescription, forKey: "nas.error")
        }
    }

    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 30
        c.timeoutIntervalForResource = 120
        c.waitsForConnectivity = false
        return URLSession(configuration: c, delegate: NoAuthRetry(), delegateQueue: nil)
    }()

    private func send(_ method: String, _ url: URL, user: String, password: String, body: Data? = nil,
                      headers: [String: String] = [:], ok: Set<Int>) async throws -> Data {
        try await sendFull(method, url, user: user, password: password, body: body, headers: headers, ok: ok).0
    }

    private func sendFull(_ method: String, _ url: URL, user: String, password: String, body: Data? = nil,
                          headers: [String: String] = [:], ok: Set<Int>) async throws -> (Data, Int, String?) {
        var r = URLRequest(url: url)
        r.httpMethod = method
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.httpBody = body
        r.setValue("Basic " + Data("\(user):\(password)".utf8).base64EncodedString(), forHTTPHeaderField: "Authorization")
        for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
        let data: Data, resp: URLResponse
        do { (data, resp) = try await session.data(for: r) } catch { throw Failure.offline }
        let http = resp as? HTTPURLResponse
        let code = http?.statusCode ?? 0
        if ok.contains(code) { return (data, code, http?.value(forHTTPHeaderField: "ETag")) }
        if code == 401 || code == 403 { throw Failure.auth }
        throw Failure.server(code)
    }

    // MARK: Keychain

    private func kc(_ q: [String: Any]) -> CFDictionary { q as CFDictionary }

    private func password() -> String? {
        guard let u = user else { return nil }
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                                kSecAttrAccount as String: u, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(kc(q), &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    private func savePassword(_ password: String, user: String) {
        deletePassword()
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService,
                                kSecAttrAccount as String: user, kSecValueData as String: Data(password.utf8)]
        #if !targetEnvironment(macCatalyst)
        // readable while locked after the first unlock, so background uploads work
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        #endif // no Mac fica no porta-chaves normal da sessão
        SecItemAdd(kc(q), nil)
    }

    private func deletePassword() {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: keychainService]
        SecItemDelete(kc(q))
    }
}

/// We always send the login ourselves. Without this, iOS answers a 401 by sending the same
/// request again, so one wrong password would count twice towards the NAS auto-block.
private final class NoAuthRetry: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
            completionHandler(.performDefaultHandling, nil) // normal certificate check
        } else {
            completionHandler(.rejectProtectionSpace, nil)
        }
    }
}

/// Reads file names, dates and sizes out of a WebDAV PROPFIND (multistatus) reply.
private final class PropfindParser: NSObject, XMLParserDelegate {
    private var items: [NasBackup.Copy] = []
    private var text = ""
    private var href = "", modified: String?, length = 0

    static func parse(_ data: Data) -> [NasBackup.Copy] {
        let p = PropfindParser(); let x = XMLParser(data: data)
        x.shouldProcessNamespaces = true; x.delegate = p; x.parse()
        return p.items
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
        text = ""
        if name == "response" { href = ""; modified = nil; length = 0 }
    }
    func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }
    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        switch name {
        case "href": href = t
        case "getlastmodified": modified = t
        case "getcontentlength": length = Int(t) ?? 0
        case "response":
            let file = (href.removingPercentEncoding ?? href).split(separator: "/").last.map(String.init) ?? ""
            let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "EEE, dd MMM yyyy HH:mm:ss zzz"
            items.append(.init(name: file, date: modified.flatMap { f.date(from: $0) }, size: length))
        default: break
        }
        text = ""
    }
}
