<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/branding/u1-ai-banner.png">
    <img src="docs/branding/u1-ai-banner.gif" width="100%" alt="U1-AU Business &amp; IT — U1 AI">
  </picture>
</p>
<p align="center"><a href="docs/branding/u1-ai-banner.png">Static banner</a> · <a href="docs/branding/README.md">Brand identity</a></p>

<h3 align="center">Your local-first AI workspace for chat, code, research, images, models and specialist agents.</h3>

<p align="center">
  <a href="https://github.com/U1-AU/U1-AI/releases/download/latest/U1-Ai-macos-arm64.dmg"><img alt="Download for Apple Silicon" src="https://img.shields.io/badge/%E2%AC%87%20Download-Apple%20Silicon-0F304A?style=for-the-badge&logo=apple&logoColor=white"></a>
  <a href="https://github.com/U1-AU/U1-AI/releases/download/latest/U1-Ai-macos-x64.dmg"><img alt="Download for Intel Macs" src="https://img.shields.io/badge/%E2%AC%87%20Download-Intel%20Mac-0F304A?style=for-the-badge&logo=apple&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://github.com/U1-AU/U1-AI/actions/workflows/tests.yml"><img alt="Tests" src="https://img.shields.io/github/actions/workflow/status/U1-AU/U1-AI/tests.yml?branch=main&style=for-the-badge&label=Tests&logo=githubactions&logoColor=white"></a>
  <img alt="Local first" src="https://img.shields.io/badge/Local--first-Free%20by%20default-17627A?style=for-the-badge&logo=lock&logoColor=white">
</p>

<p align="center">
  <img alt="Electron" src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white">
  <img alt="Node" src="https://img.shields.io/badge/Node-22%2B-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="Ollama" src="https://img.shields.io/badge/Ollama-ready-000000?logo=ollama&logoColor=white">
  <img alt="Platform" src="https://img.shields.io/badge/Desktop-macOS%20%7C%20Windows-132B42">
</p>

<p align="center">
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-screenshots"><b>Screenshots</b></a> ·
  <a href="#install"><b>Install</b></a> ·
  <a href="docs/guide.md"><b>User Guide</b></a> ·
  <a href="#privacy--security"><b>Privacy</b></a> ·
  <a href="SECURITY.md"><b>Security</b></a>
</p>

<p align="center">
  <img src="docs/redesign/dark-01-home.png" alt="U1 AI home screen with the model orbit" width="900">
</p>

---

## ✨ Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>💬 Smart chat and code, on your terms</h3>
      Talk naturally in Chat or Code. Start a voice call from the phone icon in the conversation composer; it uses the same conversation, project, model and approval rules. U1 recommends a compatible model for the task and asks before switching, with scoped approval options. Voice input requires a local Whisper CLI, ffmpeg and a model in <code>~/.local/share/whisper</code>; when unavailable, the call offers typed input instead. Local macOS voice playback works independently through Apple’s installed voices and native audio converter; choose language/region, preview a voice and set the supported speed in the call. No remote or cloned celebrity voices. Reminders, memory, briefing and notifications remain under More → Personal activity.
    </td>
    <td width="50%" valign="top">
      <h3>🧠 Portable Brains</h3>
      Build your own Brains with instructions and chat/coding model pairs. Export them as secret-free <code>.u1brain.json</code> files, checked by SHA-256, and import them anywhere.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🛰️ Every model in one search</h3>
      Search <b>Ollama</b>, <b>Hugging Face</b>, <b>xAI</b> and open models together, filter by role, see what fits your RAM, and compare 2 to 4 models side by side.
    </td>
    <td valign="top">
      <h3>🤖 Bots you describe</h3>
      Type <i>"build a bot to…"</i> (or ask about ongoing work) and U1 AI shows a proposal first. Approve to create a reviewed native bot; public specialty research is optional and requires explicit permission. No schedule or execution starts automatically.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🛡️ Safety you can see</h3>
      An emergency stop that really stops answers and commands, a secret filter for outgoing text, a network guard against local-address tricks, and approval before risky steps.
    </td>
    <td valign="top">
      <h3>🚀 Mission Control</h3>
      Security self-tests, SBOMs, research with real citations, workflows and snapshots, media tools, analytics and a phone companion you pair over your own Wi-Fi.
    </td>
  </tr>
</table>

---

## 📸 Screenshots

<table>
  <tr>
    <td><img src="docs/redesign/dark-02-chat.png" alt="Chat"><p align="center"><b>Chat</b></p></td>
    <td><img src="docs/redesign/dark-03-models.png" alt="Models"><p align="center"><b>Models</b>: best picks for your Mac</p></td>
  </tr>
  <tr>
    <td><img src="docs/redesign/dark-04-connectors.png" alt="Connectors"><p align="center"><b>Plugins and connectors</b></p></td>
    <td><img src="docs/redesign/dark-09-mission.png" alt="Mission Control"><p align="center"><b>Mission Control</b></p></td>
  </tr>
  <tr>
    <td><img src="docs/redesign/dark-07-command.png" alt="Command palette"><p align="center"><b>Command palette</b></p></td>
    <td><img src="docs/redesign/dark-05-settings.png" alt="Settings"><p align="center"><b>Settings</b></p></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/redesign/light-01-home.png" alt="Light theme"><p align="center"><b>Light theme</b></p></td>
  </tr>
</table>

---

## Install

### Option 1: Standalone macOS App (Recommended)
Download the disk image for your Mac from **[GitHub Releases (`latest`)](https://github.com/U1-AU/U1-AI/releases/tag/latest)**:

- **Apple Silicon (M1 and later):** [U1-Ai-macos-arm64.dmg](https://github.com/U1-AU/U1-AI/releases/download/latest/U1-Ai-macos-arm64.dmg)
- **Intel:** [U1-Ai-macos-x64.dmg](https://github.com/U1-AU/U1-AI/releases/download/latest/U1-Ai-macos-x64.dmg)

Open the `.dmg` and drag **U1 Ai.app** into **Applications**. The app files are too large for the repository itself (GitHub refuses files over 100 MB), so rolling release downloads and development artifacts are stored separately on GitHub. For a newer verified Intel development build, check successful [Tests workflow runs](https://github.com/U1-AU/U1-AI/actions/workflows/tests.yml) for the <code>U1-AI-macos-x64-ci</code> artifact.

**Mac updates.** In the packaged app, open Upkeep and choose **Check now** to compare your build with GitHub. Download the matching ZIP for your processor or use the installer from a current checkout. Quit U1 first. The installer retains an existing U1 app alongside the new copy for rollback. It does not remove macOS security attributes.

**Windows native development build.** Download the <code>U1-AI-windows-x64-ci</code> portable artifact from a successful [Windows native package and smoke run](https://github.com/U1-AU/U1-AI/actions). Requires GitHub sign-in; unsigned development builds are not a signed installer. Windows terminal/MCP executable tools remain restricted.

**Windows browser preview (alternative).** With Node.js 22 LTS or newer installed, double-click **Start U1 AI.cmd** in the source folder. The first run needs internet access for npm. Leave the console open while using the app. Ctrl+C stops the server. Data is under `%LOCALAPPDATA%\U1 AI\data`. Run `npm ci` and `npm run build` again after updating the source. Native Mac controls are unavailable.

**First launch.** Until the release is signed with an Apple Developer ID and notarized, macOS blocks the first open of an app downloaded from the internet. Open **U1 Ai** once, then go to **System Settings → Privacy & Security**, scroll to the message about U1 Ai and choose **Open Anyway**. After that it opens normally. Each release build is opened and checked on a Mac in CI before it is published (`scripts/smoke-mac-app.sh`).

To sign and notarize releases, add the repository secrets `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`, `APPLE_ID`, `APPLE_TEAM_ID` and `APPLE_APP_SPECIFIC_PASSWORD`; `.github/workflows/mac-package.yml` uses them automatically.

### Option 2: Build from Source (macOS / Linux)
Requires [Node.js](https://nodejs.org) 22.13+ and optional [Ollama](https://ollama.com/download) for local models:

```bash
git clone https://github.com/U1-AU/U1-AI.git
cd U1-AI
npm ci
./install-app.sh      # macOS standalone app installer
# or run in browser:
./start.sh
```

---

## First launch: one everyday local model

On a new compatible profile, U1 prepares the reviewed **Qwen 3.5 2B Q4** model (about 1.95 GB), using a running local Ollama engine. It is free and Apache-2.0 licensed ([upstream](https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE)); U1 checks the full published manifest identity before download and the local identity plus a tiny local inference before selecting it. This is a first-launch download, not weights bundled into the installer. If Ollama is missing, install it from its official site and open it; if outside connections are blocked or resources cannot be verified, automatic setup waits.

The small starter is suitable for ordinary chat, writing, summaries, and modest code tasks. It uses one turn at a time and a conservative automatic 4,096-token context, with thinking initially off. You may cancel, retry, skip, or choose a different model. Existing choices and installed models are preserved. Actual speed and advanced task quality depend on the device; there is no automatic paid or cloud fallback.

## Privacy & Security

- **Local-First by Default** — The local server binds to `127.0.0.1` only. Conversation history, settings, Brains, and learned stats stay on your machine.
- **Explicit Network & Approval Controls** — Toggle **Block outside connections** anytime to stay strictly offline; proposed edits, terminal commands, and sensitive actions use reviewed-scope approval gates and fail-closed dry-run defaults.
- **Zero-Secret Exports** — Portable `.u1brain.json` exports, forensic bundles, and release notifications automatically strip API keys, tokens, and credentials.
- **Vulnerability Disclosure** — See [SECURITY.md](SECURITY.md) and `public/.well-known/security.txt`.

U1 is free-first: paid models require a separately enabled personal provider account and are never an automatic fallback. The skill catalog and Trend Radar live in the app; external services and executable tools still require authorization. Model availability and capabilities depend on your configured provider, installed models, and hardware. Cloud providers process requests sent to them under their own terms.

---

### Model compatibility ratings

Local model selection and downloads show an estimated device fit out of 100 when actual requirements are known: memory (60 points), model storage (25), and CPU/accelerator/runtime (15). Shortfalls cap the score. Unknown quantization, measurements or runtime stay unrated; online models are not rated using this computer's hardware. Prior measured generation speed appears separately in the rating explanation when available. A high rating does not guarantee speed, answer quality or model suitability for a particular task. Custom model storage, larger contexts and simultaneous workloads can alter available resources.

### Model cost and license tags

The model picker and download catalogs distinguish **FREE / LOCAL** (no inference-provider fee when run locally), **CLOUD**, **FREE** (verified OpenRouter free variant, with rate limits), **PAID**, and **PRICE UNKNOWN**. Filter Get Models by cost or open weights; All Models retains the full browsing catalog. A compatible loopback gateway can still forward paid requests, so a local endpoint alone is not treated as free. Open-weight license tags describe declared or reviewed published license terms, not certification of a model's full training data, exact downloaded artifact, or OSI open-source status. Unknown or restrictive licenses are marked separately. Catalog browsing changes no saved choice, paid-account permission or routing setting.

## Development & Verification

```bash
npm ci
npm run dev:all       # Vite UI (127.0.0.1:5173) + Express API (127.0.0.1:4321)
npm run verify        # typecheck + production build + full test suite + npm audit
```

**Architecture:** React 19 + Vite 6 + TypeScript (`src/`), Express 5 + `node:sqlite` (`server/`), shared contracts (`shared/`), and macOS Electron shell (`electron/`).

Found a bug or have a feature idea? [Open an issue](https://github.com/U1-AU/U1-AI/issues).

---

## U1-AU Business & IT

U1 AI is an independent Australian software project. The midnight navy, silver and electric-cyan identity is shared across project updates and business communications. See the [brand assets and usage guide](docs/branding/README.md).
