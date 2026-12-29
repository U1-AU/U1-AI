# U1 AI — Architecture Decisions & Threat Model (Phase 0)

**Baseline:** `U1-AU/U1-AI` `main` @ `6e0fd61` (2026-12-29)

---

## 1. Current Architecture & Data Flow

```mermaid
flowchart LR
  subgraph Client["Client Surfaces"]
    Browser["Browser / Vite Dev UI\n127.0.0.1:5173 (dev)"]
    Electron["Electron Renderer\ncontextIsolation=true, sandbox=true"]
    Phone["Phone Companion\nsrc/phone/Phone.tsx"]
  end

  subgraph LocalServer["Express 5 Local Server (127.0.0.1:4321)"]
    Guard["Security & Door Middleware\nHost/Origin/Sec-Fetch-Site + X-U1-Key"]
    Routes["REST & SSE Routes\nchat, conversations, workspace, studio, plugins, backup"]
    Agent["Agent & Tool Runtime\nserver/agent.ts + workspace.ts + hooks.ts"]
    ConnGuard["Outbound Connection Guard\nserver/connections.ts"]
  end

  subgraph Persistence["Local Persistence (data/)"]
    SQLite["chats.sqlite\n(WAL, 0o600, UNENCRYPTED)"]
    State["state.json\n(0o600, UNENCRYPTED)"]
    Secrets["SecretFile\n(AES-256-GCM via macOS Keychain only)"]
    DoorKey["door.key\n(0o600 per-launch secret)"]
  end

  subgraph External["External / Execution Boundaries"]
    Ollama["Local Ollama\n127.0.0.1:11434"]
    Cloud["Cloud LLM APIs\nOpenAI / Anthropic / Gemini / OpenRouter"]
    MCP["MCP Servers & Web Fetch"]
    Shell["Shell Commands\nmacOS Seatbelt (Darwin only) / Unsandboxed (Linux)"]
  end

  Browser -->|"/api proxy + X-U1-Key"| Guard
  Electron -->|"httpOnly cookie / header"| Guard
  Phone -->|"Paired phone token"| Guard
  Guard --> Routes
  Routes --> Agent
  Routes --> Persistence
  Agent --> ConnGuard
  Agent --> Shell
  ConnGuard --> Ollama
  ConnGuard --> Cloud
  ConnGuard --> MCP
```

---

## 2. Key Architecture Decisions (ADRs)

| ADR | Decision | Rationale |
|---|---|---|
| **ADR-001** | Evolve the existing TypeScript / React 19 / Vite 6 / Express 5 / Node `node:sqlite` / Electron stack incrementally rather than rewriting. | Preserves 58.8k LOC of working functionality and 188 passing tests (`U1-0207`, Section 13). |
| **ADR-002** | Enforce encrypted-at-rest storage (`U1-0639`) with authenticated encryption (AES-256-GCM), OS secure key storage (macOS Keychain, Linux `libsecret`/Secret Service fallback with explicit passphrase/recovery key), and atomic reversible migrations. | Currently `chats.sqlite` and `state.json` are plaintext on disk, and `SecretFile` falls back to plaintext outside macOS `~/Library/Application Support`. |
| **ADR-003** | Fail closed on unattended/plugin execution when no OS sandbox is available, and add Linux (`bwrap`/namespace) sandbox support alongside macOS Seatbelt. | `server/sandbox.ts` currently returns `false` on non-macOS, leaving approved commands unsandboxed and blocking plugin hooks on Linux. |
| **ADR-004** | Require encrypted backups by default and explicit user confirmation for plaintext export; never silently discard corrupt or unrecoverable credentials. | `server/backup.ts` currently allows passwordless ZIP exports of `chats.sqlite` and `state.json`. |
| **ADR-005** | Keep `docs/phase0/traceability-ledger.json` (and `.tsv`) as the canonical, test-validated requirement ledger covering all 646 IDs (`U1-0001`–`U1-0646`). | Prevents silent omissions and ensures every PR maps to concrete requirement IDs and test evidence (`U1-0646`). |

---

## 3. Threat Model & Concrete Security Findings (U1-0640)

| ID | Surface | Severity | Observed Code Location | Finding / Attack Vector | Required Mitigation |
|---|---|---|---|---|---|
| **SEC-01** | Local Data at Rest | **High** | `server/chats.ts`, `server/store.ts`, `server/secrets.ts:43-46` | Conversations (`chats.sqlite`) and application state (`state.json`) are stored unencrypted; `SecretFile` skips Keychain encryption outside macOS `~/Library/Application Support` (including Linux/dev checkouts). | Implement envelope encryption (AES-256-GCM) for sensitive tables/state and cross-platform OS keychain integration with tested migration & recovery (`U1-0639`). |
| **SEC-02** | Backup Export | **Medium** | `server/backup.ts:54` | `makeBackup()` produces an unencrypted ZIP containing full chat history and state whenever `password` is omitted. | Require password-encrypted backup (`U1-BACKUP-LOCKED-1`) by default; gate plaintext export behind explicit consent (partially addressed in draft PR #7). |
| **SEC-03** | Supply Chain (`npm audit`) | **High** | `package-lock.json` (`pptxgenjs@4.0.0` → `image-size@1.2.1`) | High-severity DoS in `image-size@1.2.1` (infinite loops on crafted JXL/HEIF/ICNS inputs). | Upgrade/override `image-size` to patched release or isolate/validate image inputs before passing to `pptxgenjs`, then verify `npm audit` returns 0 high/critical. |
| **SEC-04** | Command Sandbox (Non-macOS) | **High** | `server/sandbox.ts:10-12`, `server/workspace.ts:551` | `sandboxAvailable()` checks only macOS `/usr/bin/sandbox-exec`. On Linux/Windows, approved commands execute with full user-account privileges. | Add Linux `bwrap`/container sandbox provider, fail closed for unattended execution without a verified sandbox, and surface explicit warning when running unsandboxed. |
| **SEC-05** | HTTP CSP Tightening | **Medium** | `server/security.ts:66` | `Content-Security-Policy` sets `frame-src`, `object-src 'none'`, `base-uri 'self'`, but omits `default-src`, `script-src`, `connect-src`, and `frame-ancestors 'none'`. | Add strict `default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`, and scoped `connect-src` (keeping Vite HMR dev exception strictly gated to `U1_DEV_UI=1`). |
| **SEC-06** | Electron Permission & Capture Consent | **Medium** | `electron/main.cjs:270-289` | `setPermissionRequestHandler` auto-approves `media`, `notifications`, and `display-capture` for `isLocalPage(url)` without an explicit per-request user consent prompt; fallback screen capture grabs primary screen when system picker is unavailable. | Require explicit user consent prompt before enabling camera/mic/screen capture and show persistent capture indicator (partially addressed in draft PR #9). |
| **SEC-07** | SSRF & DNS Rebinding | **Medium** | `server/security.ts:22-37`, `server/web.ts` | `isSafeMcpUrl()` checks string hostname against `isPrivateAddress()`, which protects literal private IPs but does not prevent DNS rebinding (a public hostname resolving to `169.254.169.254` or `127.0.0.1`) or unsafe HTTP redirect chains. | Resolve DNS before connecting, reject private resolved IPs at socket/connect time, and validate every redirect hop. |
| **SEC-08** | Updater PATH Hardening | **Low** | `apply-update.sh:13` | Hardcoded `PATH` excludes nvm-installed Node/npm on Linux, causing update/rollback scripts to fail with `npm: command not found`. | Preserve verified Node/npm bin dir or pass explicit Node path safely without allowing untrusted relative `PATH` injection. |
| **SEC-09** | Existing Verified Controls (Keep!) | **Verified** | `server/door.ts`, `server/security.ts`, `electron/main.cjs:256-260` | Loopback-only binding (`127.0.0.1`), timing-safe per-launch `door.key`, `Sec-Fetch-Site` + Host/Origin validation, Electron `contextIsolation: true` + `nodeIntegration: false` + `sandbox: true`, and `will-navigate` allowlist are already well implemented. | Protect with regression tests; never weaken during UI or feature refactors. |
