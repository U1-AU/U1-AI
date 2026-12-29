const { app, BrowserWindow, dialog, Menu, shell, session, nativeTheme, globalShortcut, desktopCapturer, screen } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const createDoor = require('./door.cjs');
const createMenubar = require('./menubar.cjs');
const createHands = require('./hands.cjs');
const createDictation = require('./dictation.cjs');
const { createPermissionPolicy } = require('./permissions.cjs');
const { createStartupGate } = require('./startup.cjs');
const mark = require('./brand.cjs');

const PORT = Number(process.env.PORT || 4321);
const APP_URL = `http://127.0.0.1:${PORT}`;
function isLocalPage(url) {
  try {
    const origin = new URL(url).origin;
    return origin === APP_URL || origin === 'http://localhost:' + PORT;
  } catch { return false; }
}
const OLLAMA_URL = 'http://127.0.0.1:11434/api/version';
const SUPPORT_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'Aether');
// Another folder keeps a test copy away from the person's own chats and keys.
const OTHER_DATA = process.env.AETHER_DATA_DIR && path.resolve(process.env.AETHER_DATA_DIR);
const DATA_DIR = OTHER_DATA || path.join(SUPPORT_DIR, 'data');
const LOG_FILE = OTHER_DATA ? path.join(OTHER_DATA, 'app.log') : path.join(os.homedir(), 'Library', 'Logs', 'Aether.log');

const door = createDoor({ appUrl: APP_URL, keyFile: path.join(DATA_DIR, 'door.key') });

/** The browser and the Mac, for a model to use when the person allows it. */
const hands = createHands({ port: PORT, log });
const dictation = createDictation({ appUrl: APP_URL, hands, log, backendReady: () => Boolean(door.key()) });

let mainWindow = null;
let serverProc = null;
let ownsServer = false;
let quitting = false;
let openingWorkspace;
let servicesStarted = false;
let wantedHash = "";
let workspaceReady = false;
let checkingBackend = false;
let quitChecked = false;
let quitRequest = false;

function log(msg) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    fs.appendFileSync(LOG_FILE, `[electron ${new Date().toISOString()}] ${msg}\n`);
  } catch {
    // ignore log errors
  }
}

function checkUrl(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForUrl(url, maxAttempts = 40, intervalMs = 350) {
  for (let i = 0; i < maxAttempts; i += 1) {
    if (await checkUrl(url)) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

async function ensureOllamaRunning() {
  if (await checkUrl(OLLAMA_URL) || quitting) return;
  if (fs.existsSync('/Applications/Ollama.app')) {
    log('Starting Ollama.app silently...');
    spawn('/usr/bin/open', ['-g', '-a', '/Applications/Ollama.app'], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    await waitForUrl(OLLAMA_URL, 24, 400);
  }
}

async function startBackend() {
  if (quitting) return false;
  if (serverProc && !serverProc.killed) return true;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const serverEntry = path.join(__dirname, '..', 'dist-server', 'server', 'index.js');
  if (!fs.existsSync(serverEntry) || !fs.existsSync(path.join(__dirname, '..', 'dist', 'index.html'))) {
    log('Missing compiled application files.');
    return false;
  }
  log('Starting the server of U1 AI');
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  const outFd = fs.openSync(LOG_FILE, 'a', 0o600);
  let toolPath = '';
  try {
    const stored = fs.readFileSync(path.join(__dirname, '..', '..', 'node-bin-path.txt'), 'utf8').trim();
    if (path.isAbsolute(stored) && fs.existsSync(path.join(stored, 'node')) && fs.existsSync(path.join(stored, 'npm'))) toolPath = stored + ':';
  } catch { /* legacy builds may not have a toolchain record */ }
  let child;
  try {
    child = spawn(process.execPath, [serverEntry], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(PORT), AETHER_DATA_DIR: DATA_DIR,
        PATH: `${toolPath}${os.homedir()}/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
      stdio: ['ignore', outFd, outFd, 'ipc'],
    });
  } finally {
    fs.closeSync(outFd);
  }
  serverProc = child;
  ownsServer = true;
  const ended = () => {
    if (serverProc !== child) return;
    serverProc = null;
    ownsServer = false;
    door.revoke();
    log('Bundled backend stopped.');
    if (!quitting && workspaceReady) {
      workspaceReady = false;
      setTimeout(() => void openWorkspace(), 500);
    }
  };
  child.once('error', ended);
  child.once('exit', ended);
  hands.connect(child);
  child.on('message', (message) => {
    if (message?.u1 === 'upkeep-install' && serverProc === child && !OTHER_DATA) {
      quitChecked = true;
      app.quit();
    }
  });
  return true;
}

const ensureBackendRunning = createStartupGate({
  check: () => door.check(), start: startBackend, stopping: () => quitting,
  alive: () => Boolean(serverProc && !serverProc.killed),
});

const startupPage = 'data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html>
<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Starting U1 AI</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#181818;color:#eee;font:16px -apple-system,BlinkMacSystemFont,system-ui}main{text-align:center;padding:32px}h1{font-size:28px;letter-spacing:-1px}p{color:#c1c4cb;line-height:1.6}</style>
<main><svg width="80" height="80" viewBox="0 0 64 64" aria-hidden="true"><path fill="#a998ff" d="${mark}"/></svg><h1>U1 AI</h1><p role="status">Connecting to your private workspace…<br>Local models may start separately.</p></main>`);

function openWorkspace() {
  if (quitting) return Promise.resolve(false);
  if (openingWorkspace) return openingWorkspace;
  const window = mainWindow && !mainWindow.isDestroyed() ? mainWindow : createWindow();
  workspaceReady = false;
  void window.loadURL(startupPage).catch(() => {});
  openingWorkspace = (async () => {
    const result = await ensureBackendRunning();
    if (quitting || window.isDestroyed()) return false;
    if (result === 'ready') {
      try {
        await window.loadURL(APP_URL);
        if (quitting || window.isDestroyed()) return false;
        workspaceReady = true;
        if (!servicesStarted) {
          servicesStarted = true;
          dictation.register();
          menubar.start();
        }
        if (wantedHash) {
          const hash = wantedHash; wantedHash = '';
          await window.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
        }
        return true;
      } catch { /* show a retry rather than an untrusted/error page */ }
    }
    door.revoke();
    await window.loadURL(startupPage).catch(() => {});
    const description = result === 'occupied'
      ? `Another process is using port ${PORT}, or its identity could not be verified. Close it before retrying.`
      : 'The local workspace did not become ready. Check the app installation or try again. Your saved data has not been removed.';
    const choice = await dialog.showMessageBox(window, {
      type: 'warning', title: 'U1 AI could not start', message: 'Workspace not ready',
      detail: description, buttons: ['Retry', 'Quit'], defaultId: 0, cancelId: 1, noLink: true,
    });
    if (!quitting && choice.response === 0) setTimeout(() => void openWorkspace(), 0);
    else if (!quitting) app.quit();
    return false;
  })().catch(() => { door.revoke(); return false; }).finally(() => { openingWorkspace = undefined; });
  return openingWorkspace;
}

function buildMenu() {
  const template = [
    {
      label: 'U1 Ai',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Shows the main window. `hash` names what to open in it: a chat, a new chat or a question from the widget. */
function openMain(hash) {
  if (hash) wantedHash = hash;
  if (!mainWindow || mainWindow.isDestroyed() || !workspaceReady) {
    void openWorkspace();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (wantedHash) {
    const target = wantedHash; wantedHash = '';
    mainWindow.webContents.executeJavaScript(`location.hash = ${JSON.stringify(target)}`).catch(() => {});
  }
}

const menubar = createMenubar({ appUrl: APP_URL, key: door.key, openMain, backendReady: () => Boolean(door.key()), dictate: () => door.key() && dictation.toggle(), quit: () => app.quit() });

// Every window, the widget included, stays on U1's own pages and opens other sites in the browser.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, url) => {
    // U1's own browser goes where its links go, but only on the web.
    if (hands.isPage(contents)) {
      if (!/^https?:/i.test(url)) event.preventDefault();
      return;
    }
    if (isLocalPage(url) && door.key()) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  contents.on('will-redirect', (event, url) => {
    if (hands.isPage(contents) ? !/^https?:/i.test(url) : !isLocalPage(url) || !door.key()) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (hands.isPage(contents)) {
      if (/^https?:/i.test(url)) void contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    }
    if (isLocalPage(url)) {
      if (!workspaceReady) return { action: 'deny' };
      const target = new URL(url);
      if (target.searchParams.has('widget')) menubar.showWidget();
      else if (target.pathname === '/') openMain(target.hash.slice(1));
      else return { action: 'allow' };
      return { action: 'deny' };
    }
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
});

function installPermissionPolicy() {
  const confirm = async (title, message, detail, accept) => {
    const result = await dialog.showMessageBox({
      type: 'warning', title, message, detail, buttons: ['Cancel', accept],
      defaultId: 0, cancelId: 0, noLink: true,
    });
    return result.response === 1;
  };
  const policy = createPermissionPolicy({
    appUrl: APP_URL,
    confirmMicrophone: () => confirm('Microphone access', 'Allow U1 AI to use your microphone?', 'This applies to the current recording or listening session. You can stop it in U1 AI.', 'Allow microphone'),
    confirmScreen: () => confirm('Screen sharing', 'Share your entire primary screen with U1 AI?', 'The system picker is unavailable. Your screen may contain sensitive information. Share only if you intend to reveal everything on it.', 'Share screen'),
    getScreens: async () => (await desktopCapturer.getSources({ types: ['screen'] })).filter((source) => source.display_id === String(screen.getPrimaryDisplay().id)),
  });
  const own = session.defaultSession;
  own.setPermissionCheckHandler(policy.check);
  own.setPermissionRequestHandler((contents, permission, callback, details) => {
    policy.request(contents, permission, details).then(callback, () => callback(false));
  });
  own.setDisplayMediaRequestHandler((request, callback) => {
    policy.screen(request).then(callback, () => callback({}));
  }, { useSystemPicker: true });
}

function createWindow() {
  // The page applies the theme from Settings, and "Match system" needs the real system value.
  nativeTheme.themeSource = 'system';
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 880,
    minWidth: 560,
    minHeight: 680,
    show: false,
    ...(process.platform === 'darwin' && { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 19 } }),
    backgroundColor: '#181818',
    title: 'U1 AI',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    workspaceReady = false;
  });
  return mainWindow;
}

function registerQuickSummon() {
  try {
    globalShortcut.unregister('Alt+Space');
    globalShortcut.register('Alt+Space', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        void openWorkspace();
        return;
      }
      if (mainWindow.isVisible() && mainWindow.isFocused()) {
        mainWindow.hide();
      } else {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents
          .executeJavaScript("window.dispatchEvent(new CustomEvent('u1:focus-composer'))")
          .catch(() => {});
      }
    });
  } catch (e) {
    log('Could not register Alt+Space shortcut: ' + (e && e.message ? e.message : e));
  }
}

// A test copy may run next to the real one.
if (OTHER_DATA) app.setPath('userData', path.join(OTHER_DATA, 'window'));
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildMenu();
    door.open(session.defaultSession);
    installPermissionPolicy();
    registerQuickSummon();
    // Optional model discovery never blocks the authenticated workspace.
    void openWorkspace();
    void ensureOllamaRunning().catch(() => log('Optional model engine did not start.'));

    setInterval(() => {
      if (quitting || openingWorkspace || checkingBackend || !servicesStarted) return;
      checkingBackend = true;
      void door.check().then((answer) => {
        if (answer !== 'ours' && !openingWorkspace) {
          workspaceReady = false;
          if (mainWindow && !mainWindow.isDestroyed()) void openWorkspace();
          else if (answer === 'none') void ensureBackendRunning();
        }
      }).finally(() => { checkingBackend = false; });
    }, 10000).unref();

    app.on('activate', () => openMain(''));

  });

  app.on('will-quit', () => {
    try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  });

  app.on('before-quit', (event) => {
    // Give the private backend a bounded chance to schedule an eligible cosmetic
    // update. No wait for preview profiles or externally owned backends.
    if (!quitChecked && !OTHER_DATA && ownsServer && serverProc?.connected) {
      event.preventDefault();
      if (quitRequest) return;
      quitRequest = true;
      const child = serverProc;
      const id = randomUUID();
      let timer;
      const proceed = () => {
        if (quitChecked) return;
        quitChecked = true;
        clearTimeout(timer);
        child.removeListener('message', response);
        app.quit();
      };
      const response = (message) => {
        if (message?.u1 === 'upkeep-quit-ready' && message.id === id) proceed();
      };
      child.on('message', response);
      timer = setTimeout(proceed, 6000);
      child.send({ u1: 'upkeep-quit', id }, (error) => { if (error) proceed(); });
      return;
    }
    quitting = true;
    door.revoke();
    hands.close();
    dictation.close();
    if (ownsServer && serverProc && !serverProc.killed) {
      log('Stopping bundled backend on app quit...');
      serverProc.kill('SIGTERM');
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
