<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/u1-ai-horizontal-dark-background.svg">
    <img src="docs/images/u1-ai-horizontal-light-background.svg" width="260" alt="U1 AI">
  </picture>
</h1>

<p align="center">
  A private AI workspace for your Mac. Chat, code, research and create with local models<br>
  or AI providers you choose.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="docs/guide.md">User guide</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#status">Status</a>
</p>

![U1 AI workspace home screen](docs/images/home.webp)
![Reviewed coding work and test result](docs/images/approved.webp)

## Features

- Chat, model selection and response comparison
- Project folders, project instructions and reference documents
- A coding workspace for file browsing, edits, Git changes and checkpoints
- Reviewable proposed edits and approval-gated terminal commands
- Web research, custom agent profiles and scheduled tasks
- Canvas for documents, SVG and sandboxed HTML previews
- Image and voice features where a compatible provider or local engine is available
- Local conversation storage, memory and knowledge management

Model availability and capabilities depend on your provider, installed models and hardware. Cloud providers process requests sent to them under their own terms. U1 AI does not include paid provider subscriptions.

See the [user guide](docs/guide.md), [installation](#install), [privacy](#privacy) and [project status](#status).

## Install

You need a Mac with [Node.js](https://nodejs.org) 22.13 or newer, and [Ollama](https://ollama.com/download) for models on your computer.

```bash
git clone https://github.com/U1-AU/U1-AI.git
cd U1-AI
npm ci
./install-app.sh
```

This builds **U1 AI** and puts it in your Applications folder. The first start looks at your Mac and suggests models that fit it. To try U1 in your browser instead, run `./start.sh`.

Keep the project folder available for development and desktop updates.

## Privacy

U1 AI supports local models and configured cloud providers. Choose the provider and model for each task. Requests sent to a cloud provider are handled under that provider’s terms and may be billed to your account.

Conversation data, settings and local knowledge are stored on your Mac. Connected services and optional features may access the network. The System panel shows outside connections and provides a control to block them. Review provider settings before sending confidential material.

Workspace changes and agent commands use the app’s review and approval controls. The exact isolation available depends on the feature and operating system. The installed Mac app encrypts live chat contents with a key in macOS Keychain. Settings and other local data rely on disk protection, such as FileVault.

For details, see [data and permissions](docs/guide.md#data-and-permissions).

## Status

U1 AI 3.0 is under active development. The repository includes automated tests and a macOS desktop app. Features depend on the connected provider, installed models, hardware and operating system. Screenshots use sample content.

Found a problem? [Open an issue](https://github.com/U1-AU/U1-AI/issues).

## Development

```bash
npm ci
npm run dev:all     # the app with live reload
npm run typecheck
npm test
npm run build
```

React and Vite in `src`, an Express server in `server`, shared code in `shared`, and the Mac window in `electron`. The local server binds to 127.0.0.1.
