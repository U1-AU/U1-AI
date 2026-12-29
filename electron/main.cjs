const { app, BrowserWindow, dialog, Menu, shell, session, nativeTheme, globalShortcut, desktopCapturer, screen } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const createDoor = require('./door.cjs');
const createMenubar = require('./menubar.cjs');
const createHands = require('./hands.cjs');
const createDictation = require('./dictation.cjs');
const { createPermissionPolicy } = require('./permissions.cjs');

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
const dictation = createDictation({ appUrl: APP_URL, hands, log });

let mainWindow = null;
let serverProc = null;
let ownsServer = false;
let quitting = false;
let startingBackend = false;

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
  if (await checkUrl(OLLAMA_URL)) return;
  if (fs.existsSync('/Applications/Ollama.app')) {
    log('Starting Ollama.app silently...');
    spawn('/usr/bin/open', ['-g', '-a', '/Applications/Ollama.app'], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    await waitForUrl(OLLAMA_URL, 24, 400);
  }
}

async function ensureBackendRunning() {
  if (quitting || startingBackend) return false;
  const answer = await door.check();
  if (answer === 'ours') return true;
  if (answer === 'stranger') {
    // Showing its page, or sending it the key, would hand this window to another program.
    log(`Another program uses port ${PORT}.`);
    dialog.showErrorBox('U1 AI can’t start', `Another program uses port ${PORT}, which U1 AI needs. It may be an older U1 AI that still runs. Close it, or restart your Mac, then open U1 AI again.`);
    quitting = true;
    app.quit();
    return false;
  }
  startingBackend = true;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const serverEntry = path.join(__dirname, '..', 'dist-server', 'server', 'index.js');
    if (!fs.existsSync(serverEntry)) {
      log('Missing server entry: ' + serverEntry);
      return false;
    }
    log('Starting the server of U1 AI');
    const outFd = fs.openSync(LOG_FILE, 'a');
    serverProc = spawn(process.execPath, [serverEntry], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        PORT: String(PORT),
        AETHER_DATA_DIR: DATA_DIR,
        PATH: `${os.homedir()}/.local/bin:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
      stdio: ['ignore', outFd, outFd, 'ipc'],
    });
    hands.connect(serverProc);
    ownsServer = true;
    serverProc.on('exit', (code) => {
      log(`Bundled backend exited with code ${code}`);
      serverProc = null;
      if (!quitting) {
        // Auto-heal immediately after a restart
        setTimeout(() => {
          void ensureBackendRunning().then((ok) => {
            if (ok && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.loadURL(APP_URL).catch(() => {});
            }
          });
        }, 500);
      }
    });
    for (let i = 0; i < 45; i += 1) {
      if ((await door.check()) === 'ours') return true;
      await new Promise((r) => setTimeout(r, 350));
    }
    return false;
  } finally {
    startingBackend = false;
  }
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
  const go = () => {
    if (!hash || !mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`).catch(() => {});
  };
  if (!mainWindow || mainWindow.isDestroyed()) {
    void ensureBackendRunning().then(() => {
      createWindow();
      mainWindow.webContents.once('did-finish-load', go);
    });
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  go();
}

const menubar = createMenubar({ appUrl: APP_URL, key: door.key, openMain, dictate: dictation.toggle, quit: () => app.quit() });

// Every window, the widget included, stays on U1's own pages and opens other sites in the browser.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, url) => {
    // U1's own browser goes where its links go, but only on the web.
    if (hands.isPage(contents)) {
      if (!/^https?:/i.test(url)) event.preventDefault();
      return;
    }
    if (isLocalPage(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (hands.isPage(contents)) {
      if (/^https?:/i.test(url)) void contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    }
    if (isLocalPage(url)) {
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

  // Auto-retry if the backend is restarting during live sync
  mainWindow.webContents.on('did-fail-load', () => {
    if (quitting) return;
    setTimeout(() => {
      void ensureBackendRunning().then((ok) => {
        if (ok && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(APP_URL).catch(() => {});
        }
      });
    }, 900);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(APP_URL);
}

function registerQuickSummon() {
  try {
    globalShortcut.unregister('Alt+Space');
    globalShortcut.register('Alt+Space', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        void ensureBackendRunning().then(() => createWindow());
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
    await ensureOllamaRunning();
    await ensureBackendRunning();
    if (quitting) return;
    createWindow();
    registerQuickSummon();
    dictation.register();
    menubar.start();

    // Periodic health watchdog keeps backend alive even after external restarts/sleep
    setInterval(() => {
      if (quitting) return;
      void door.check().then((answer) => {
        if (answer === 'none') {
          void ensureBackendRunning().then((ok) => {
            if (ok && mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.getURL().startsWith(APP_URL)) {
              mainWindow.loadURL(APP_URL).catch(() => {});
            }
          });
        }
      });
    }, 10000).unref();

    app.on('activate', async () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        return;
      }
      await ensureBackendRunning();
      createWindow();
    });
  });

  app.on('will-quit', () => {
    try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  });

  app.on('before-quit', () => {
    quitting = true;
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
