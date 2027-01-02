# Native iPhone companion (development simulator target)

A native SwiftUI iOS target using the same nearby desktop phone API as U1 AI's Android companion. It requires a desktop build showing its active SHA-256 certificate fingerprint in Settings → Phone. Enter an exact private IPv4 HTTPS origin, pairing code and fingerprint from the desktop. Desktop certificates generated before Apple-compatible server-auth EKU support are upgraded on the next phone listener start; re-pair and compare the new desktop fingerprint. There is no online fallback or certificate/hostname override; the exact user-confirmed certificate is the only anchor in the TLS trust evaluation.

The Keychain credential is device-specific, accessible only while unlocked, and not synced. Conversations stay in memory only; the UI hides them when inactive. Disconnect revokes the pairing on the computer. Forget locally is available if the computer has been removed or its certificate rotated; revoke the old phone on the computer too. The app supports chat list, read, send, refresh and stop; tool approvals, local models, offline messages and background notifications are not yet included.

CI builds for **iOS Simulator**, not physical installation, and runs trust policy tests. An unsigned simulator .app is not an IPA and cannot be installed on an iPhone. The owner can open the Xcode project on a Mac, select legitimate development signing/team and an eligible connected iPhone, and test using Apple's supported provisioning. No Apple Developer purchase or signing bypass is required for the simulator build, and no paid membership or device installation is claimed. Physical-device Wi-Fi, permissions, certificate validation, Keychain and revoke acceptance remain mandatory before distribution.

Build on a Mac with Xcode and an installed iOS simulator SDK:

    bash mobile/ios/tests/check.sh
    xcodebuild -project mobile/ios/U1AICompanion.xcodeproj -target U1AICompanion -configuration Debug -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build
