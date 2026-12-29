# Desktop consent (AUD-02)

Renderer sandboxing, context isolation and disabled Node integration were already set on the desktop windows. This slice adds a separate deny-by-default permission policy.

- Require trusted top-level local origin and request details; reject missing or foreign frames and camera/video-device/device permissions.
- Ask for native confirmation for each microphone request, without a permanent grant in the policy.
- Screen requests are video-only; use the system picker where available. The fallback asks separately for explicit primary-screen sharing and rejects unavailable/ambiguous display sources. Recheck the frame after consent.
- Screen capture in the UI cancels late results, stops pending tracks when the feature is disabled or the view closes, and refuses to take an image when disabled.
- Five isolated policy tests passed on Node 26.15.1 macOS x64. Real Electron runtime, operating-system permission dialogs, renderer isolation, IPC and end-to-end revocation still require verification. No actual microphone or screen was accessed.
