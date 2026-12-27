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
git clone https://github.com/U1-AU/U1-Ai.git
cd U1-Ai
npm ci
./install-app.sh
```

This builds **U1 AI** and puts it in your Applications folder. The first start looks at your Mac and suggests models that fit it. To try U1 in your browser instead, run `./start.sh`.

Keep the folder: U1 updates itself from it.

## Privacy

- Models on your computer answer without the internet. Chats, pictures, memory and statistics are saved on your computer, and U1 has no account and sends no statistics.
- Claude, ChatGPT, Gemini and OpenRouter models use your own API key, and that company bills you. A Claude, ChatGPT or Gemini subscription does not cover it. Your messages go to that company only when you pick its model.
- A project can be set to *Never leaves this Mac*. Its chats then use only models on your computer, without the web.
- A monthly limit stops cloud models before they cost more than you want.
- Settings lists every address U1 contacted, and has one switch to block them all.
- On a Mac, approved commands run in a sandbox that can only write to your project.

Chats and keys are not encrypted by U1. Keys are in a file that only your user account can read. More in the [guide](docs/guide.md#data-and-permissions).

## Status

Version 3 is new. Its automatic tests pass on Linux, and it was built and tested on an Intel Mac, where the command sandbox works. These parts still need a run on a real Mac: the installer, the menu bar, notifications and voice. The pictures above show sample data.

Found a problem? [Open an issue](https://github.com/U1-AU/U1-Ai/issues).

## Development

```bash
npm ci
npm run dev:all     # the app with live reload
npm run typecheck
npm test
npm run build
```

React and Vite in `src`, an Express server in `server`, shared code in `shared`, and the Mac window in `electron`. The server listens on 127.0.0.1 only.
