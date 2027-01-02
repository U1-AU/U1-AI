import Foundation
import Security

enum PairingStore {
    private static var query: [String:Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "au.u1ai.companion.ios.pairing",
         kSecAttrAccount as String: "nearby-phone-v1",
         kSecAttrSynchronizable as String: false]
    }
    static func save(_ pairing: Pairing) throws {
        let data = try JSONEncoder().encode(pairing)
        let changed = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly] as CFDictionary)
        if changed == errSecSuccess { return }
        guard changed == errSecItemNotFound else { throw MobileError.secureStore }
        var add = query
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(add as CFDictionary, nil) == errSecSuccess else { throw MobileError.secureStore }
    }
    static func read() throws -> Pairing? {
        var find = query
        find[kSecMatchLimit as String] = kSecMatchLimitOne
        find[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(find as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw MobileError.secureStore }
        return try JSONDecoder().decode(Pairing.self, from: data)
    }
    static func clear() throws {
        let result = SecItemDelete(query as CFDictionary)
        guard result == errSecSuccess || result == errSecItemNotFound else { throw MobileError.secureStore }
    }
}
