import Foundation
import Security

struct Pairing: Codable {
    let origin: String
    let fingerprint: String
    let cookie: String
}

struct ChatSummary: Decodable, Identifiable { let id: String; let title: String }
struct ChatMessage: Decodable, Identifiable {
    let id: String; let role: String; let text: String; let error: String?
}
struct ChatDetail: Decodable {
    let id: String; let title: String; let working: Bool; let messages: [ChatMessage]
}
struct PhoneView: Decodable {
    let pairingId: String; let computer: String; let chats: [ChatSummary]; let chat: ChatDetail?
}
private struct Sent: Decodable { let chat: String }
private struct OK: Decodable { let ok: Bool }

private final class PinnedDelegate: NSObject, URLSessionDelegate, URLSessionTaskDelegate {
    let host: String
    let port: Int
    let pin: String
    init(host: String, port: Int, pin: String) {
        self.host = host; self.port = port; self.pin = pin
    }
    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let space = challenge.protectionSpace
        guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              space.host == host, space.port == port, let trust = space.serverTrust,
              MobilePolicy.validate(trust, host: host, pin: pin) else {
            completionHandler(.cancelAuthenticationChallenge, nil)
            return
        }
        completionHandler(.useCredential, URLCredential(trust: trust))
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct PhoneClient {
    let origin: String
    let pin: String
    let cookie: String?

    init(origin: String, pin: String, cookie: String? = nil) throws {
        self.origin = try MobilePolicy.origin(origin)
        self.pin = try MobilePolicy.fingerprint(pin)
        self.cookie = try cookie.map { try MobilePolicy.cookie($0) }
    }
    init(pairing: Pairing) throws { try self.init(origin: pairing.origin, pin: pairing.fingerprint, cookie: pairing.cookie) }

    func pair(code: String) async throws -> Pairing {
        let (data, response) = try await request("/phone/pair", body: ["code": try MobilePolicy.code(code)], isPairing: true)
        guard try JSONDecoder().decode(OK.self, from: data).ok else { throw MobileError.invalid }
        return Pairing(origin: origin, fingerprint: pin, cookie: try MobilePolicy.cookie(response.value(forHTTPHeaderField: "Set-Cookie")))
    }

    func view(chat: String?) async throws -> PhoneView {
        let (data, _) = try await request("/phone/view", chat: chat)
        return try JSONDecoder().decode(PhoneView.self, from: data)
    }
    func ask(pairingId: String, chat: String?, text: String) async throws -> String {
        var body = ["pairingId": pairingId, "text": text]
        if let chat = chat { body["chat"] = chat }
        let (data, _) = try await request("/phone/ask", body: body)
        return try JSONDecoder().decode(Sent.self, from: data).chat
    }
    func stop(chat: String) async throws { _ = try await request("/phone/stop", body: ["chat": chat]) }
    func leave() async throws { _ = try await request("/phone/leave", body: [:]) }

    private func request(_ path: String, body: [String:String]? = nil, chat: String? = nil,
                         isPairing: Bool = false) async throws -> (Data, HTTPURLResponse) {
        guard var url = URLComponents(string: origin), let host = url.host, let port = url.port else { throw MobileError.invalid }
        url.path = path
        if let chat = chat { url.queryItems = [URLQueryItem(name: "chat", value: chat)] }
        guard let endpoint = url.url else { throw MobileError.invalid }
        var request = URLRequest(url: endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("U1 AI Companion iPhone", forHTTPHeaderField: "User-Agent")
        if !isPairing {
            guard let cookie = cookie else { throw MobileError.refused(401) }
            request.setValue(cookie, forHTTPHeaderField: "Cookie")
        }
        if let body = body {
            request.httpMethod = "POST"
            request.setValue(origin, forHTTPHeaderField: "Origin")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false; config.httpCookieAcceptPolicy = .never
        config.httpCookieStorage = nil; config.urlCredentialStorage = nil; config.urlCache = nil
        config.timeoutIntervalForRequest = 20; config.timeoutIntervalForResource = 30
        let session = URLSession(configuration: config, delegate: PinnedDelegate(host: host, port: port, pin: pin), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        // Bounded response accumulation; no automatic outbound fallback or redirect.
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse else { throw MobileError.invalid }
        guard (200..<300).contains(http.statusCode) else { throw MobileError.refused(http.statusCode) }
        var data = Data()
        for try await byte in bytes {
            guard data.count < 5 * 1024 * 1024 else { throw MobileError.invalid }
            data.append(byte)
        }
        return (data, http)
    }
}
