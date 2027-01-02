# U1 AI native companions

## Android (first native milestone)

This separate Android Java application uses native Android views, **not a WebView**. It pairs with the U1 AI desktop phone listener; the computer must be awake on the same Wi-Fi. Chat selection, recent messages, send, refresh, stop and revoke are supported. Tool approvals, model downloads, local inference, standalone operation, offline chat storage, and background notifications are **not** part of this milestone.

### Pair
1. Run a U1 AI desktop build containing this change. In **Settings → Phone**, enable nearby phone access and create a code.
2. Open the APK on Android after installing it from the exact CI artifact you trust. Enter a private IPv4 HTTPS origin displayed by the computer (including its port), the SHA-256 certificate fingerprint displayed there, and the eight-digit pairing code. This first build takes the fingerprint manually and does not use the browser QR code.
3. Confirm only if the fingerprint is exactly the one on the computer. The native app requires a matching unexpired server certificate **and** the standard platform hostname/IP validation. It does not accept untrusted arbitrary certificates, disable hostname checks, follow redirects, or use cleartext HTTP. If the computer's cert rotates, forget/revoke and re-pair with the fingerprint displayed there.
4. Disconnect to revoke the phone. If the computer is offline, Forget locally removes device credentials; revoke the old phone in desktop Settings too.

Credentials (origin, fingerprint and scoped phone cookie) are encrypted together with a non-exportable Android Keystore AES-GCM key. Credentials or transcripts are not included in cloud/device backups, and transcripts are never persisted by the native app. The app blocks screenshots of the chat UI. It does not have desktop API keys or access the LAN desktop control routes.

### Build/verify
The Android-native workflow runs plain Java policy tests, compiles and lints the Android app with AGP 8.13.2 / Gradle 8.13 / JDK 17 / Android API 35, and verifies the debug-signed APK. A successful run retains the APK and checksum as a seven-day GitHub Actions development artifact. A debug APK is not a Play Store release or a production-signed update; subsequent development artifacts may require reinstallation because debug keys can differ. Physical device verification, including actual TLS/hostname validation and revoke behavior, is required before calling it a finished product.

Local commands, with Android SDK 35, JDK 17 and Gradle 8.13 installed:

```sh
bash mobile/android/tests/check.sh
cd mobile/android
gradle --no-daemon lintDebug assembleDebug
```

## iPhone (native simulator target; verification pending)

A separate native SwiftUI companion is now present in [mobile/ios](ios/README.md). It uses the same desktop HTTPS phone service, exact manually confirmed SHA-256 certificate fingerprint and SSL hostname validation, with device-only Keychain credential storage. It provides the basic chat list, read, send, refresh, stop and revoke workflow. It is not a standalone model runtime.

The iOS workflow is intended to compile a simulator .app and run trust policy tests. A simulator app is not an IPA; it cannot be installed on a physical iPhone. Physical pairing tests and legitimate Apple development signing are required for device installation. No Apple Developer purchase or signing bypass is performed.
