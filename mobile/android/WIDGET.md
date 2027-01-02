# U1 AI · Quick Chat (Android native widget)

Long-press the Android home screen, choose **Widgets**, then add **U1 AI · Quick Chat** after installing the updated companion. It is a real AppWidgetProvider, built into the Android APK, not an in-app card.

- Open returns to the native companion.
- New chat selects the new-chat view if the app is paired and no draft/answer is active. It opens the app first; you still type and send messages there. Existing drafts/active work are not cleared.
- The widget contains static U1 branding only. It never reads the secure pairing store, transcript, account data, microphone or network and doesn't start a background service. It uses immutable direct Activity intents.
- Android CI verifies lint, native APK assembly and signature, the registered widget receiver, and all 16 safe-navigation decision combinations. Physical launcher/widget placement and pairing still need a device test.

Reference: Android Developers [App widgets overview](https://developer.android.com/develop/ui/views/appwidgets/overview).
