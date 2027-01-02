import Foundation
import Security

func expectRejected(_ work: () throws -> Void) throws {
    do { try work() } catch { return }
    fatalError("Accepted invalid trust input")
}
let valid = try MobilePolicy.origin("https://192.168.1.20:4322/")
precondition(valid == "https://192.168.1.20:4322")
for bad in ["http://192.168.1.20:4322","https://example.com:4322","https://127.0.0.1:4322","https://8.8.8.8:4322","https://172.32.0.1:4322", "https://192.168.1.20:4322/path","https://evil@192.168.1.20:4322","https://192.168.1.20:4322/#code","https://192.168.1.20","https://192.168.1.020:4322","https://[::1]:4322","https://192.168.1.20:4322?x=y"] {
    try expectRejected { _ = try MobilePolicy.origin(bad) }
}
let code = try MobilePolicy.code("1234 5678")
precondition(code == "12345678")
try expectRejected { _ = try MobilePolicy.code("1234a5678") }
try expectRejected { _ = try MobilePolicy.fingerprint("aa:bb") }
try expectRejected { _ = try MobilePolicy.cookie("u1-phone=fake; Secure") }
let cookie = try MobilePolicy.cookie("u1-phone=" + String(repeating: "A", count: 43) + "; Secure; HttpOnly")
precondition(cookie == "u1-phone=" + String(repeating: "A", count: 43))

let der = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
guard let certificate = SecCertificateCreateWithData(nil, der as CFData) else { fatalError("Unable to parse test certificate") }
let pin = MobilePolicy.certificateFingerprint(certificate)
precondition(MobilePolicy.validity(der)?.contains(Date()) == true)
precondition(MobilePolicy.validity(der.prefix(10)) == nil)
func trust(_ host: String, date: Date? = nil) -> SecTrust {
    var trust: SecTrust?
    precondition(SecTrustCreateWithCertificates(certificate, SecPolicyCreateSSL(true, host as CFString), &trust) == errSecSuccess)
    if let date = date { precondition(SecTrustSetVerifyDate(trust!, date as CFDate) == errSecSuccess) }
    return trust!
}
let validTrust = trust("192.168.1.20")
if !MobilePolicy.validate(validTrust, host: "192.168.1.20", pin: pin) {
    var error: CFError?
    _ = SecTrustEvaluateWithError(validTrust, &error)
    fatalError("Pinned TLS certificate rejected: \(String(describing: error)); \(String(describing: SecTrustCopyResult(validTrust)))")
}
precondition(!MobilePolicy.validate(trust("192.168.1.21"), host: "192.168.1.21", pin: pin))
precondition(!MobilePolicy.validate(trust("192.168.1.20"), host: "192.168.1.20", pin: String(repeating: "0", count: 64)))
let future = Date().addingTimeInterval(400*86400)
precondition(!MobilePolicy.validate(trust("192.168.1.20", date: future), host: "192.168.1.20", pin: pin, at: future), "Expired desktop certificate must not be accepted")
print("Native iOS origin, cookie, exact certificate pin, hostname and expiry tests passed")
