# U1 AI Windows x64 portable development build

The Windows native CI workflow builds and smoke-tests the same U1 workspace in Electron. This is a separate Windows artifact, not a browser launcher, Mac DMG, Store submission, or signed installer.

## Build and verify

1. Open the **Windows native package and smoke** workflow in GitHub Actions.
2. Select a successful exact-commit run and download the `U1-AI-windows-x64-ci` artifact. It includes the portable ZIP and SHA-256 text file.
3. Extract the ZIP into its own folder, keep the files together, and open `U1 AI.exe` only after verifying the checksum and source. This development build is unsigned; do not disable Windows security.
4. Windows profiles live under the user's roaming AppData folder; Mac profiles continue to use the original Aether directory. Updating the portable program does not move or erase the profile.

The build uses the pinned, hash-verified official Electron x64 distribution and production Node dependencies. CI starts the assembled executable with an isolated profile, verifies the main window, authenticated local state, and rejection of unauthenticated state access. It is not a substitute for testing the operator's physical Windows machine.

## Current platform boundaries

- A compatible model engine such as Ollama must be installed separately for local inference. Free-only mode remains the default.
- Remote authorized HTTP connectors are supported; shell commands, executable MCP connectors and code hooks remain unavailable on Windows pending a verified Windows sandbox. This is deliberate.
- Mac-only desktop control, local macOS voice services, the Mac updater and Mac installation paths are not Windows implementations.
- Windows signing, MSI/install/upgrade acceptance, Windows ARM64 and dedicated mobile builds are separate follow-up work.
