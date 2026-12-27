<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/u1-ai-horizontal-dark-background.svg">
    <img src="docs/images/u1-ai-horizontal-light-background.svg" width="260" alt="U1 AI">
  </picture>
</h1>

<p align="center">
  An AI workspace for your Mac. Chat, write code, make pictures and automate work,<br>
  with free models on your own computer or with your own keys for Claude, OpenAI, Gemini or OpenRouter.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="docs/guide.md">Guide</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#status">Status</a>
</p>

![The home screen: models in orbit, what needs you and what runs now](docs/images/home.webp)

![A finished coding task: the plan, the change and the test that passed](docs/images/approved.webp)

## Why U1

U1 puts free, Claude and ChatGPT models in one window, and shows what happens with your words.

- **Your choice of model, in every chat.** Pick a model on this computer, a Claude model or a ChatGPT model, and how hard it should think. *Auto* picks a local one for you.
- **You see where it ran.** Each answer says "On this computer" or names the company it was sent to. One switch blocks the outside world.
- **It proves its work.** After a coding task, U1 shows which files changed and which checks passed, or says that nothing was tested.
- **It works while you are away.** Give it a task for tonight. It works in a copy of your project, runs your tests, corrects its own mistakes, and shows you the result in the morning.
- **Nothing changes without you.** Edits, commands, connectors and U1's own updates wait for your approval.

## What it does

| | |
| --- | --- |
| ![Reviewing a change before it is made](docs/images/code.webp) | **Code.** Give it a folder and a task. It plans, edits, runs commands and tests. You approve all at once or one by one, comment on lines, and commit. Two models can race on the same task. |
| ![A picture made in a chat](docs/images/pictures.webp) | **Pictures.** Describe one in a chat, then change it in words. Uses OpenAI's image models, or a free app such as Draw Things on your Mac. |
| ![Models from Hugging Face, with their tags explained](docs/images/models.webp) | **Models.** Search Hugging Face, see what each tag means and which size fits your computer, and pull any version with one click. *Try it on a small job* tests a model with real files. |
| ![Two models answering the same question](docs/images/compare.webp) | **Compare.** Ask two models the same thing, keep the better answer, or combine them. |
| ![Answers, tokens, speed and cost](docs/images/analytics.webp) | **Analytics.** Answers, tokens, speed and cost for each model. Counted and kept on your computer. |

Also in the box:

- **A live home screen.** Your models move in orbit, and the ones at work light up. Beside them: what waits for you, what runs now, and what comes next.
- **Deep research.** U1 splits a question into parts, searches the web in rounds, reads the pages, and writes a report with sources. It looks up each figure in the source it cites.
- **A browser and your Mac.** Let a model open sites, fill in forms and use your apps, while a sign with Stop stays on screen. Off until you switch it on.
- **Recommended models.** By what you want to do, with what each is good and not good at.
- **Voice.** Talk and listen, with speech recognition on your Mac. Option+Shift+Space writes what you say into any app.
- **Helpers.** On big questions, up to four helpers read and search side by side.
- **Plugins made for Claude and Codex.** Install them with their skills, commands, scripts and connectors. Nothing in them runs by itself until you allow it.
- **Plugins, skills and bots.** Switch abilities on, save a way of working, or give a chat a personality. Pull them from public lists or any GitHub link, read them before you add them, and update or remove them later.
- **Files.** Save any answer as a Word, Excel, PowerPoint, PDF or Markdown file.
- **Backup.** One file with your chats, settings and pictures, with a password if you want. Using it can be undone.
- **Connectors.** Tools from other apps, over the Model Context Protocol. About 50 are ready to add, many with a normal sign-in in your browser, and you can search the public directory for more. U1 can bring over the ones you already have in Claude and Codex.
- **Canvas and Library.** Pages, drawings and documents open beside the chat. 14 small tools work offline.
- **Bring your chats.** Pick the ones you want from a ChatGPT or Claude export, and carry on with any model.
- **Pull requests.** Send finished work to GitHub on its own branch.
- **Scheduled tasks, memory, documents and projects.** Each answer shows the memories it used.
- **The next step.** When an answer is done, U1 suggests what to ask next. Press Tab to use it.
- **Self-care.** U1 looks for updates and unsafe packages, and can write improvements to itself. It tests each change in a separate copy. You press Install.
- **Menu bar, desktop widget, notifications and sounds.**

## Install

You need a Mac with [Node.js](https://nodejs.org) 22.13 or newer, and [Ollama](https://ollama.com/download) for models on your computer.

```bash
git clone https://github.com/U1-AU/U1-Ai.git
cd U1-Ai
npm ci
./install-app.sh
```

This builds **U1 Ai** and puts it in your Applications folder. The first start looks at your Mac and suggests models that fit it. To try U1 in your browser instead, run `./start.sh`.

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

## Develop

```bash
npm ci
npm run dev:all     # the app with live reload
npm run typecheck
npm test
npm run build
```

React and Vite in `src`, an Express server in `server`, shared code in `shared`, and the Mac window in `electron`. The server listens on 127.0.0.1 only.
