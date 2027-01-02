# Guide to U1 AI

U1 AI runs on your Mac and answers with the models you choose: models on your computer through [Ollama](https://ollama.com) or a compatible local server, and Claude and ChatGPT models with your own API keys. What a model can do, such as seeing pictures or using tools, depends on the model.

- [First start](#first-start)
- [Home](#home)
- [Chat](#chat)
- [Code](#code)
- [Pictures](#pictures)
- [Models](#models)
- [Plugins, skills, bots and connectors](#plugins-skills-bots-and-connectors)
- [Library, Canvas and scheduled prompts](#library-canvas-and-scheduled-prompts)
- [Voice](#voice)
- [Updates and improvements](#updates-and-improvements)
- [Analytics, warnings and outside connections](#analytics-warnings-and-outside-connections)
- [How answers run](#how-answers-run)
- [Terminal client](#terminal-client)
- [Development](#development)
- [Desktop installation and recovery](#desktop-installation-and-recovery)
- [Data and permissions](#data-and-permissions)

## First start

U1 looks at your processor, memory and graphics, checks that Ollama runs, and suggests models that fit. You can start with one of those, connect Claude or ChatGPT with an API key, or skip it. Each computer keeps its own choices.

## Home

The home screen shows what U1 is doing. Your models move around the centre, and a model lights up while it answers or downloads. The lists beside it show what waits for your decision, what is running, what is scheduled next, and your last results. Click one to open it. Animations slow down on a computer with little power, and stop when your Mac is set to reduce motion.

## Chat

Switch between **Chat** (⌘1) and **Code** (⌘2) at the top of the sidebar. ⌘K finds every command, screen and model.

- **Model menu**, in the message box: *Auto* picks a model on your computer for each message. Choose a model to stay with it. Models that think offer effort levels from Low to Max, and some cloud models have a fast mode at about twice the price. A ring shows how much of the model's memory is left.
- **Under each answer** you can copy it, answer again, listen to it, rate it, or save it to memory. "Answer again" keeps every version, and the arrows switch between them. The branch button continues from that point in a new chat, and the pencil under your own message lets you change it there. Your original chat stays as it was.
- **Suggested next step**: after an answer, U1 suggests what to ask next. Press Tab to put it in the message box, then Enter to send it. Turn it off in Settings.
- **Find** words in the open chat with ⌘F. **Tables** in answers sort when you click a heading, and copy into a spreadsheet.
- **Archive** a chat from its menu to take it out of the lists. It waits at the end of the sidebar, and comes back when you write in it.
- **Web searches** use a free service that can be slow. In Settings, under *Outside connections*, you can choose Brave Search or Tavily with your own key, or your own SearXNG.
- **Files**: type `@` and part of a name to point at a file of the attached folder.
- **Deep research**, in the + menu, splits your question into parts, searches in rounds, reads the pages and writes a report with numbered sources. It takes several minutes. At the end, U1 looks up each figure in the sources cited beside it, and lists the ones it did not find there. Read the sources before you rely on it.
- **Memories used**: an answer lists the memories that went into it. *Forget* removes one for good.
- **Get a second opinion** sends the last task to another model. U1 shows the exact text first, and you can change it. The other model gets that text only, and the chat keeps its own model.
- **Compare two models** (⌘K) asks both the same question. Keep either answer in the chat, or combine them. Models on your computer take turns, because two at once would compete for memory.
- **Projects** group chats and give them instructions and up to ten reference documents. A new project uses its own context only, without your shared memory and documents. *Never leaves this Mac* limits a project to models on this computer: web search and online connectors are off, and commands run without internet.
- **Memory, documents and saved prompts** are in Settings, under *What U1 knows*.
- **Chats from ChatGPT or Claude**: export your data there, then choose the ZIP file in Settings, under *What U1 knows*, and pick the chats to bring over. The file is read on your computer. Pictures and files are not brought over.
- **Temporary chat** is gone when you close it. It has no history, memory, tools or web search.

## Code

Choose a project, then describe the task. Before the first message, the project shows as a skyline: each file is a column, as high as it is large, and files changed since your last commit are lit. Click one to open it. The task is in the centre, with Changes, Preview, Files, Terminal, Race and History beside it.

- **Permissions** are in the message box. *Ask first* asks before every edit and command. *Accept edits* saves file edits without asking, and still asks before deletions, commands and hidden files such as Git hooks. *Work by itself* also runs commands without asking, in the macOS sandbox and without internet, but still asks before a command that deletes, moves or overwrites files, changes Git, or could read secrets. *Plan only* cannot change anything. The choice belongs to one task and one folder.
- **Approvals** are grouped: approve everything, approve only the edits, reject, or decide one by one.
- **Always allow in this project** lets one exact command run without asking, in that project only and without internet. It needs the macOS sandbox. Take it back in Settings, Permissions.
- **Helpers**: with a cloud model or a fast computer, U1 can send up to four helpers to look into different parts of a question at the same time. They can read files and search the web, and cannot change anything.
- **Goal**, in the message box, is a command such as `npm test`. U1 runs it when it thinks it is done, and goes on until it succeeds or the tries are used up. The check itself runs without asking.
- **Result**: a finished task lists the changed files and the checks that ran after the last change.
- **Changes** compares the folder with your last commit, including new files. Click a line to comment on it, then send all comments at once. Revert single files, or choose files and commit them. Files that often hold secrets are never shown or committed here. Outside Git, U1 compares with the text it saved before its own first edit.
- **Pull request**: when the folder belongs to a repository on GitHub and has new commits, U1 sends them to a branch of their own and opens the page where you create the pull request. It uses the GitHub sign-in that Git already has on your computer. It never sends to the main branch and never overwrites work on GitHub.
- **Files** opens and edits text files up to 180,000 bytes. If a file changed since you opened it, U1 does not overwrite it. **History** restores saved versions. It does not undo the effects of commands.
- **Terminal** runs your own commands with your own access. When one starts a web server on this computer, **Preview** shows that app.
- **Race** gives one task to two models on your computer. Each works in a temporary copy of the last commit. U1 compares the changes, time and test results, and copies a result into your project only when you choose it.
- **Worktrees**, in the folder menu, make a second copy of the project on a new branch. Edits that are not committed stay in the original folder. U1 never merges or deletes worktrees by itself.
- **Project instructions**: U1 follows `AGENTS.md` and `CLAUDE.md` in the folder, and shows which ones it read. They cannot give it more permission than you did.

## Browser and Mac control

Both are off until you switch them on, from the + menu of a chat or in Settings, Permissions. They work in the U1 AI app only.

- **Use a browser.** U1 opens sites in a window of its own, and reads, clicks, types and scrolls there while you watch. This browser is separate from yours, so it is signed in nowhere. Open it from Settings to sign in yourself.
- **Use this Mac.** U1 looks at the screen, opens apps, clicks and types. macOS asks you once to allow Accessibility and Screen Recording for U1 AI. After an update of U1 it may ask again.

Choose **Ask before each step** or **Full access**. With full access U1 still asks before it buys, sends, posts or deletes anything, and before it touches System Settings, Terminal or a password manager. It never types passwords, codes or card numbers. While it works, a sign with Stop stays on top of the screen, and Control+Escape stops it too. It waits while you move the mouse.

What a page or an app says is information for U1, not an order. A page can still try to mislead a model, so stay with Ask before each step on sites that you don't know. Pictures of your screen go to a cloud model only if you allow that in Settings. Connector programs run with your own rights, so add only those of makers that you trust.

## First launch benchmark

U1 automatically measures a short local CPU sample, memory and available storage after the first launch. It saves a privacy-minimized report and workload recommendation in System, without changing settings or contacting external services. Actual AI-model inference must be measured separately after a model is installed. Export the JSON report from System to share with your support assistant.

## Pictures

Type `/image`, or describe a picture and press *Make this as a picture*. Choose who makes it, its shape and its quality. *Change* starts a new picture from one you have. All pictures are in Library.

- **OpenAI** makes them with your API key. The price is shown under each picture.
- **Free, on your computer (default)**: open an app that offers the Stable Diffusion web UI interface, such as [Draw Things](https://drawthings.ai) with its HTTP server switched on (port 7860). Another candidate for Intel Macs is [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp), which supports CPU inference and a compatible server API. Use a suitably small checkpoint, e.g. [Stable Diffusion 1.5](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5), after reviewing its licence, disk and memory requirements. Bind the server to loopback (127.0.0.1), not your network. U1 detects the running API; the engine and checkpoint are not bundled. Actual speed varies by device. Ordinary chat image requests do not automatically use a paid image provider when the free engine is missing; choose a paid maker explicitly in Picture mode.

## Models

- **Yours** lists every model reported by your engine. Search by name or tag and filter by category. U1 keeps search models visible for inventory and offers **Save a copy** to preserve the original.
- **Pull** offers the versions of a model, with their size and whether they fit your computer. You can paste a name or a link. *Pull a model* is in the model menu too.
- **Can it do a job?** gives a model three small tasks with real files in an empty folder, and checks the files afterwards.
- **Model catalog** browses downloadable models and shows hardware-fit information. Downloads show their progress in the sidebar and continue while you chat.
- **Tags** say what a model can do and how it was made, and each tag explains itself. *Uncensored*, *Abliterated* and *Heretic* models were changed to refuse less. They can give harmful or wrong answers more easily.
- **Cloud** connects Anthropic, OpenAI, Google and OpenRouter with your own account. OpenRouter supports a one-time **Sign in with OpenRouter** authorization (or manual key) and lists live free variants first. Free variants have usage limits; paid models remain optional. Sign in and approve on OpenRouter, then return to U1. They bill you for each use. With a *monthly limit*, U1 stops using them when the estimated cost reaches your amount. The answer that crosses it is still finished. A Claude or ChatGPT subscription is separate and cannot be used here.

**Models, Pull** recommends models by what you want to do: everyday, code and hard questions, or uncensored. Each card says what the model is good for and how it should run on your computer, judged from its size. The i button adds what it is not good at and what its labels mean. Uncensored, abliterated, heretic, obliterated and jailbroken models rarely refuse, so check what they say. U1's own rules stay the same with them.

On a computer without a fast graphics chip, U1 thinks before an answer only when you ask it to, or at high effort. Deep research reads fewer notes there, so that a report takes minutes and not an hour.

## Plugins, skills, bots and connectors

- **Find** offers plugins from public lists on GitHub, or from any GitHub link. **Install** keeps a plugin for Claude or Codex as it was made, with its skills, commands, bots, scripts and connectors. You can also pull single parts and change them.
- **Plugins** shows what is installed. Plugins that Claude Code or Codex keep on this computer can be copied from there with one click.
- Some plugins **run programs by themselves**, for example when a chat begins or before a command. These are off until you read them and switch them on. They run in the macOS sandbox without internet, can only change their own folder and your project, and can stop U1 or tell it something. They can never approve anything. An update that changes a file switches them off again.
- A **small helper** that is on applies to every chat.
- Type `/` in the message box to pick a skill. Skills in `.claude/skills`, `.codex/skills` or `.agents/skills` of your project or your home folder are there too, and U1 reads one by itself when it fits.
- A **skill** is a way of working that you start when you need it. Type `/` in the message box.
- A **bot** is a chat with its own name, instructions and model.
- A **connector** gives models the tools of another app, over the Model Context Protocol (MCP). It is a web address, or a program on your computer. U1 shows the command before it runs, and asks before each use of a tool until you choose *Always allow this tool*. It can bring over connectors from Claude, Codex and other apps. Only add connectors you trust: a program runs with the access of your account, outside the command sandbox.

## Library, Canvas and scheduled prompts

- **Library** has starters for the message box, 14 small tools that work offline, your pictures, popular online apps, and GitHub projects.
- **Canvas** shows web pages, drawings and documents from a chat, live beside it. Edit the source, save versions, and download the result. A preview is in a closed frame and cannot reach U1 or your files.
- **Scheduled prompts** ask something once, every hour, every day, on weekdays or every week, and save the answer as a chat. They can search the web first. They cannot change files or use tools. U1 has to be open. If it was closed at that time, it asks once when you open it again.
- **Run history** lists recent scheduled, manual, and watch runs. If U1 restarts during a run, it recovers a reply already written to chat history or marks the run interrupted. It does not rerun the same occurrence automatically.
- **Tasks that start by themselves** watch a file or folder, a web page, or a price. U1 looks every few seconds at files and every 15 minutes at pages and prices, and gives the model only what is new. A price only tells you something. U1 never buys or sells.
- **Scheduled tasks on a folder**: choose a Git folder and a test command, and the model works in a temporary copy of the last commit. When the tests fail, it gets the output and corrects its work, at most twice. It stops after three hours. Your project changes only when you copy the result into it. The Mac stays awake during the task, but a closed lid or a sleeping Mac stops it from starting.

## Voice

Talk with the wave button, or dictate with the microphone. Speech becomes text on your Mac with `whisper-cli` and `ffmpeg`, and a speech model in `~/.local/share/whisper`. U1 tells you if something is missing. Your Mac's own voices read answers aloud.

**In any app:** press Option+Shift+Space, talk, and press it again. U1 writes your words where you are typing, in any app on your Mac. Escape cancels. This needs Accessibility for U1 AI in System Settings. Without it, the text is copied so that you can paste it. The microphone is on only while the strip at the bottom of the screen shows, and U1 does not write in password fields.

## Updates and improvements

In Settings, under *Updates and improvements*:

- **Check now** looks for a newer version of U1 and for known security problems in its packages. A daily check is off until you turn it on.
- **Improve U1** lets a model write a change to U1 itself.
- Every change is made in a separate copy of the project, and goes through the type check, all tests and a build. Only you can install it. If the new version does not start, the earlier one comes back.
- A change to files that decide how U1 protects itself is marked, so that you can read it first.

## Analytics, warnings and outside connections

- **Analytics** counts answers, tokens, working time, edits and commands, by day and by model. The cost of cloud models is an estimate from public prices. Everything is kept on your computer.
- **Warnings** appear above the chat, for example when memory or disk space is low, a model stopped, or a package has a known security problem.
- **Outside connections** in Settings lists what U1 contacted, without the text you searched for. One switch blocks searches, downloads, updates, cloud models and connectors, and runs commands without a network. An app that you preview, or a connector on this computer that you use again later, can still go online by itself.
- **Notifications, sounds, the desktop widget and the menu bar** show what is running and what needs you. Notifications are off until you turn them on.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘ K | Find a command, screen or model |
| ⌘ F | Find words in the open chat |
| ⌘ B | Sidebar |
| ⌘ 1 / ⌘ 2 | Chat / Code |
| ⌘ N | New chat or task |
| Option Space | Open U1 from any app |
| Option Shift Space | Dictate into the app you are in |
| Tab | Use the suggested next step |
| / | Commands and skills |
| @ | A file of the attached folder |
| Shift Enter | New line |

## How answers run

- Answers run on the local server. You can reload, close the window or switch chats while U1 works. Stop ends an answer and labels it as incomplete.
- Chats that use the same model can answer at the same time, two at once by default (`maxParallelTurns`). A chat that uses another model on your computer waits for its turn, because loading two large models usually slows both. Cloud models do not wait.
- U1 gives each model as much context as your memory allows. When a chat gets too long, the model receives a summary of the older part. The chat itself keeps every message.
- The agent reads long files in labelled parts and changes existing files with exact replacements. It cannot replace a long file it has only partly read.

## Terminal client

With the app running, use the standalone Node client from this checkout.

```bash
node u1.mjs ask "Summarize the tradeoffs of a monorepo"
node u1.mjs plan --folder ./my-project "How would you test the editor?"
node u1.mjs code --folder ./my-project "Propose a small change to improve error handling"
node u1.mjs list
node u1.mjs ask --resume SESSION_ID "Explain step two"
```

Pass `--model NAME` to choose the model. Use `U1_PORT` to target another local instance. Plan and code attach the current folder by default. An interactive terminal requires typing `yes` for each approval. Piped clients leave proposed actions pending for review in the app. These conversations appear in local history after refreshing.

## Development

Use Node 22.13 or newer with built-in SQLite, npm and an available local inference engine. The desktop build supports Intel and Apple silicon Macs. The installer picks the matching version and checks its download against the published checksum.

```bash
npm ci
npm run typecheck
npm test
npm run build
./start.sh
```

The app binds to 127.0.0.1 on port 4321. If the desktop app is running, use a different port for development, for example `PORT=4397 ./start.sh`. A source checkout uses the ignored data directory in the project root. Set AETHER_DATA_DIR to isolate tests. Never run two servers writing the same directory.

## Desktop installation and recovery

Run `./install-app.sh` from the project folder to build and replace `/Applications/U1 Ai.app`. It uses the cached Electron runtime or downloads it on first install. It stages and verifies the ad-hoc signed bundle before stopping the old app. If the old local.aether.autoupdate watcher is on the Mac, the script asks to remove it and keeps a copy in the backup. Updates in Settings replaced it.

The existing desktop data location is `~/Library/Application Support/Aether/data`. The installer saves the previous bundle, data and the old watcher in a dated directory under `~/Library/Application Support/Aether/Backups`. For rollback, quit the app, move the new bundle aside and restore U1 Ai.previous as U1 Ai.app. An older app cannot open the encrypted chat database. To roll back across the encryption upgrade, use the pre-upgrade data snapshot. Keep the newer data and its Keychain entry separately so you can return to it.

## Data and permissions

U1 keeps live chats and settings in a local data folder. It uses macOS FileVault for disk protection when FileVault is enabled. The installed Mac app encrypts chat contents with a separate key in macOS Keychain and migrates existing chat rows on first launch. Record identifiers and timestamps remain visible to SQLite. The migration leaves settings in place. Older installer snapshots and earlier exports can still contain plaintext. The installed Mac app also uses Keychain to protect saved API credentials. New backup downloads require a password and are encrypted. Restore an encrypted-chat export using this version or newer. It is portable and does not contain your Keychain key. Existing backups can still be restored.

| File | What it holds |
| --- | --- |
| `chats.sqlite` | Chats |
| `state.json` | Settings, memory, documents, plugins, skills and bots |
| `state-before-database.json` | Your data as version 2 left it. U1 does not use it any more. |
| `plugins.json`, and the folder ending in `-plugins` beside the data folder | Installed plugins and their files |
| `command-rules.json` | Commands that run without asking |
| `studio.sqlite` | Scheduled prompts and Canvas versions |
| `analytics.sqlite`, `connections.jsonl` | Statistics, and the list of outside connections |
| `images` | Pictures |
| `keys.json`, `connector-keys.json`, `search.json` | Your API keys. Only your user account can read them. |

Text you have not sent yet stays in the window until you close it.

- Web research, model news, daily summaries, model updates and the daily check are off on a new computer. U1 keeps the choices you made before.
- File tools stay inside the project folder. Read each edit, deletion and command before you approve it.
- On macOS, approved commands run in a sandbox that can write only to the project and a temporary folder, and cannot read common credential folders. A command has internet access only when its approval card says so. On other systems, or with the sandbox turned off, commands have the full access of your account.
- HTML previews are in a closed frame, and may load files from the internet.
