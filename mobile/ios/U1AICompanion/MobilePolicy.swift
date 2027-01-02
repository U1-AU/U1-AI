import Foundation
import Security
import CryptoKit

enum MobileError: LocalizedError {
    case input(String), refused(Int), invalid, secureStore
    var errorDescription: String? {
        switch self {
        case .input(let message): return message
        case .refused(401): return "The computer removed this phone. Pair again."
        case .refused(409): return "This chat or pairing is no longer current. Refresh first."
        case .refused(423): return "U1 is stopped by Emergency Stop."
        case .refused(let status): return "The computer declined the request (\(status))."
        case .invalid: return "Computer unreachable or response invalid. Check Wi-Fi and U1 before retrying; a request may already have arrived."
        case .secureStore: return "The private pairing credential could not be accessed. Check the phone is unlocked or forget it explicitly."
        }
    }
}

enum MobilePolicy {
    static func origin(_ raw: String) throws -> String {
        guard let value = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)),
              value.scheme == "https", let host = value.host, let port = value.port,
              (1...65535).contains(port), value.user == nil, value.password == nil,
              value.query == nil, value.fragment == nil,
              value.percentEncodedPath.isEmpty || value.percentEncodedPath == "/",
              privateIPv4(host) else {
            throw MobileError.input("Use a private IPv4 HTTPS address and port shown in computer Settings → Phone.")
        }
        return "https://\(host):\(port)"
    }

    static func privateIPv4(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4, parts.allSatisfy({
            $0.range(of: "^(0|[1-9][0-9]{0,2})$", options: .regularExpression) != nil
        }) else { return false }
        let octets = parts.compactMap { Int($0) }
        guard octets.count == 4, octets.allSatisfy({ (0...255).contains($0) }) else { return false }
        return octets[0] == 10 || (octets[0] == 192 && octets[1] == 168)
            || (octets[0] == 172 && (16...31).contains(octets[1]))
            || (octets[0] == 169 && octets[1] == 254)
    }

    static func fingerprint(_ raw: String) throws -> String {
        let pin = raw.replacingOccurrences(of: "[:\\s]", with: "", options: .regularExpression).lowercased()
        guard pin.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else {
            throw MobileError.input("Enter the complete SHA-256 certificate fingerprint shown on your computer.")
        }
        return pin
    }

    static func code(_ raw: String) throws -> String {
        let code = raw.replacingOccurrences(of: "\\s", with: "", options: .regularExpression)
        guard code.range(of: "^[0-9]{8}$", options: .regularExpression) != nil else {
            throw MobileError.input("Enter all eight digits from the computer.")
        }
        return code
    }

    static func cookie(_ header: String?) throws -> String {
        guard let token = header?.split(separator: ";").first?.trimmingCharacters(in: .whitespaces),
              token.range(of: "^u1-phone=[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil else {
            throw MobileError.invalid
        }
        return token
    }

    static func certificateFingerprint(_ certificate: SecCertificate) -> String {
        SHA256.hash(data: SecCertificateCopyData(certificate) as Data).map { String(format: "%02x", $0) }.joined()
    }

    // Anchor only the exact user-confirmed desktop leaf; retain SSL hostname and trust validation.
    // Some trust policies treat an explicit anchor differently from a leaf, so separately verify
    // the leaf validity interval with a bounded DER reader (not a replacement for SecTrust).
    static func validate(_ trust: SecTrust, host: String, pin: String, at date: Date = Date()) -> Bool {
        guard privateIPv4(host),
              SecTrustSetNetworkFetchAllowed(trust, false) == errSecSuccess,
              SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, host as CFString)) == errSecSuccess,
              let leaf = SecTrustGetCertificateAtIndex(trust, 0), certificateFingerprint(leaf) == pin,
              let interval = validity(SecCertificateCopyData(leaf) as Data), interval.contains(date),
              SecTrustSetAnchorCertificates(trust, [leaf] as CFArray) == errSecSuccess,
              SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess else { return false }
        return SecTrustEvaluateWithError(trust, nil)
    }

    struct DERReader {
        let bytes: [UInt8]
        let end: Int
        var cursor: Int
        init(_ bytes: [UInt8], range: Range<Int>) {
            self.bytes = bytes; cursor = range.lowerBound; end = range.upperBound
        }
        mutating func next() -> (tag: UInt8, value: Range<Int>)? {
            guard cursor + 2 <= end else { return nil }
            let tag = bytes[cursor], first = Int(bytes[cursor + 1])
            cursor += 2
            guard tag & 0x1f != 0x1f else { return nil }
            var length = first
            if first & 0x80 != 0 {
                let count = first & 0x7f
                guard count > 0, count <= 4, cursor + count <= end, bytes[cursor] != 0 else { return nil }
                length = 0
                for _ in 0..<count { length = (length << 8) | Int(bytes[cursor]); cursor += 1 }
                guard length >= 128 else { return nil }
            }
            guard length <= end - cursor else { return nil }
            let start = cursor
            cursor += length
            return (tag, start..<cursor)
        }
    }

    static func validity(_ data: Data) -> ClosedRange<Date>? {
        guard data.count <= 1024 * 1024 else { return nil }
        let bytes = [UInt8](data)
        var root = DERReader(bytes, range: 0..<bytes.count)
        guard let cert = root.next(), cert.tag == 0x30, root.cursor == root.end else { return nil }
        var certificate = DERReader(bytes, range: cert.value)
        guard let tbs = certificate.next(), tbs.tag == 0x30 else { return nil }
        var fields = DERReader(bytes, range: tbs.value)
        guard var serial = fields.next() else { return nil }
        if serial.tag == 0xa0 { guard let actual = fields.next() else { return nil }; serial = actual }
        guard serial.tag == 0x02, fields.next()?.tag == 0x30, fields.next()?.tag == 0x30,
              let range = fields.next(), range.tag == 0x30 else { return nil }
        var times = DERReader(bytes, range: range.value)
        guard let first = times.next(), let second = times.next(), times.cursor == times.end,
              let begin = derDate(bytes, tag: first.tag, range: first.value),
              let end = derDate(bytes, tag: second.tag, range: second.value), begin <= end else { return nil }
        return begin...end
    }
    private static func derDate(_ bytes: [UInt8], tag: UInt8, range: Range<Int>) -> Date? {
        let yearDigits = tag == 0x17 ? 2 : tag == 0x18 ? 4 : 0
        guard yearDigits > 0, range.count == yearDigits + 11, bytes[range.upperBound - 1] == 90,
              let text = String(bytes: bytes[range.lowerBound..<(range.upperBound - 1)], encoding: .ascii),
              text.range(of: "^[0-9]+$", options: .regularExpression) != nil else { return nil }
        let digits = Array(text)
        func number(_ offset: Int, _ count: Int) -> Int? { Int(String(digits[offset..<(offset + count)])) }
        guard var year = number(0, yearDigits), let month = number(yearDigits, 2),
              let day = number(yearDigits + 2, 2), let hour = number(yearDigits + 4, 2),
              let minute = number(yearDigits + 6, 2), let second = number(yearDigits + 8, 2) else { return nil }
        if yearDigits == 2 { year += year < 50 ? 2000 : 1900 }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        let components = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute, second: second)
        guard let result = calendar.date(from: components) else { return nil }
        let verified = calendar.dateComponents([.year,.month,.day,.hour,.minute,.second], from: result)
        guard verified.year == year, verified.month == month, verified.day == day,
              verified.hour == hour, verified.minute == minute, verified.second == second else { return nil }
        return result
    }
}
