<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/u1-ai-horizontal-dark-background.svg">
    <img src="docs/images/u1-ai-horizontal-light-background.svg" width="280" alt="U1 AI">
  </picture>
</h1>

<p align="center">
  <strong>Local-first AI workspace for macOS &amp; web.</strong><br>
  Talk naturally with Chatbot models, auto-switch into project-aware Code mode for engineering jobs, discover &amp; compare models across sources, build custom web-researched bots, and run portable self-improving Brains.
</p>

<p align="center">
  <a href="https://github.com/U1-AU/U1-AI/releases/tag/latest"><strong>Download macOS App (.dmg)</strong></a> ·
  <a href="#features">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="docs/guide.md">User Guide</a> ·
  <a href="#privacy--security">Privacy &amp; Security</a> ·
  <a href="SECURITY.md">Security Policy</a>
</p>

![U1 AI workspace home screen](docs/images/home.webp)
![Reviewed coding work and test result](docs/images/approved.webp)

---

## Features

### Intelligent Chat, Auto Chat ↔ Code & Self-Improving Brain
- **Chatbot + Auto Project Switching** — Ask everyday questions on fast conversational **Chatbot** models; when a prompt requires a coding or project job, U1 AI detects your workspace stack (`TypeScript/React`, `Python`, `Rust`, `Go`, `Swift`, `Flutter`, etc.), switches into **Code** mode, and selects the best available coding model.
- **Portable Brains (`Settings → Brain`)** — Build custom Brains with your own instructions and Chatbot/Coding model pairs, export/download as secret-redacted `.u1brain.json` bundles (SHA-256 verified), import presets, and sync Brain state.
- **Continuous Self-Improvement** — Learns from real local outcomes (thumbs up/down, kept vs. rejected edits, passing vs. failing tests, and measured token throughput) to continuously improve routing decisions, paired with test-gated upkeep and live online GitHub update checks.

### Unified Pull Models & Performance Comparison
- **One Search for Everything (`Models → Pull Models`)** — Search **Ollama**, **Hugging Face**, **X / xAI**, and **Open** models in a single hub with **Chatbot / Coding / Reasoning / Vision** role filters, RAM-fit badges, and **1 Day · 7 Days · 30 Days** trending windows.
- **Model Comparison & Similar Performance (`Models → Compare`)** — Compare 2–4 models side-by-side on overall, coding, reasoning, speed, vision, context, and local RAM fit, plus cosine-similarity recommendations for models with similar performance.

### Dynamic Bots, Coding Assistant & Full-App Optimizer
- **Grok-Style Dynamic Bot Builder** — No rigid pre-selected bot jobs. Describe any goal in the **Bots** tab — or type `build a bot to …` in any chat — and U1 AI researches the web, designs a custom autonomous bot with safety/risk guardrails, and saves it ready to launch.
- **Project-Aware Coding Assistant** — Inspects repository stack, config files, and real `package.json` verify/test/build scripts, generates step-by-step engineering plans and risk checklists, and recommends your highest-performing coding model.
- **Built-In Full-App Optimizer** — Measures real local hardware fit, response throughput, `dist/` bundle/chunk sizes, and runtime settings, offering 1-click reversible safe optimizations without touching spend or privacy limits.

### Mission Control, Studio & Companion Experience
- **Mission Control Operations Hub** — Security & Adversarial Guard Self-Test, CycloneDX 1.5 SBOM, Studio & Research Provenance (APA 7/BibTeX zero-fabrication citations, Mermaid repo diagrams), Workflows & Time Machine snapshots, Life/SM-2 Learning, Business/Stats/Legal tools, Enterprise RBAC/Sovereignty, Media Studio (`.cube` 3D LUTs, WAV/MIDI synth, procedural worlds), Live Workspace (floating mini-window, live annotation canvas, adaptive media ladder), and Local Vision Analyzer.
- **Installable Phone Companion PWA** — Pair over your local network with offline shell support (`phone-manifest.webmanifest` + `phone-sw.js`).

---

## Install

### Option 1: Standalone macOS App (Recommended)
Download the latest standalone Apple Silicon (`arm64`) or Intel (`x64`) disk image directly from **[GitHub Releases (`latest`)](https://github.com/U1-AU/U1-AI/releases/tag/latest)**, open the `.dmg`, and drag **U1 Ai.app** into **Applications** (or Desktop).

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

## Privacy & Security

- **Local-First by Default** — The local server binds to `127.0.0.1` only. Conversation history, settings, Brains, and learned stats stay on your machine.
- **Explicit Network & Approval Controls** — Toggle **Block outside connections** anytime to stay strictly offline; proposed edits, terminal commands, and sensitive actions use reviewed-scope approval gates and fail-closed dry-run defaults.
- **Zero-Secret Exports** — Portable `.u1brain.json` exports, forensic bundles, and release notifications automatically strip API keys, tokens, and credentials.
- **Vulnerability Disclosure** — See [SECURITY.md](SECURITY.md) and `public/.well-known/security.txt`.

Model availability and capabilities depend on your configured provider, installed models, and hardware. Cloud providers process requests sent to them under their own terms.

---

## Development & Verification

```bash
npm ci
npm run dev:all       # Vite UI (127.0.0.1:5173) + Express API (127.0.0.1:4321)
npm run verify        # typecheck + production build + full test suite + npm audit
```

**Architecture:** React 19 + Vite 6 + TypeScript (`src/`), Express 5 + `node:sqlite` (`server/`), shared contracts (`shared/`), and macOS Electron shell (`electron/`).

Found a bug or have a feature idea? [Open an issue](https://github.com/U1-AU/U1-AI/issues).
