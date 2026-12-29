const { BrowserWindow, clipboard, globalShortcut, screen } = require('electron');

/**
 * Writes what the person says into the app they are in. One press of the shortcut starts it, the next one
 * ends it. The microphone is on only in between, and the words are worked out on this Mac.
 */

const KEYS = 'Alt+Shift+Space';
const LONGEST = 3 * 60_000;

module.exports = function createDictation({ appUrl, hands, log = () => {}, backendReady = () => false }) {
  let strip = null;
  let state = 'idle';
  let limit = null;
  let closing = null;

  // Errors in the page lose their words on the way here, so the page hands them over as an answer.
  async function inStrip(code) {
    const { value, problem } = await strip.webContents.executeJavaScript(`(async () => { try { return { value: await ${code} } } catch (error) { return { problem: error.message } } })()`, true);
    if (problem) throw new Error(problem);
    return value;
  }
  function close() {
    clearTimeout(limit);
    clearTimeout(closing);
    globalShortcut.unregister('Escape');
    state = 'idle';
    if (strip && !strip.isDestroyed()) strip.destroy();
    strip = null;
  }
  /** Says how it went, long enough to read, and then goes away. */
  function say(text) {
    state = 'done';
    globalShortcut.unregister('Escape');
    if (!strip || strip.isDestroyed()) return close();
    inStrip(`u1Dictation.say(${JSON.stringify(text)})`).catch(() => {});
    clearTimeout(closing);
    closing = setTimeout(close, Math.min(9000, 2200 + text.length * 45));
  }

  async function start() {
    if (!backendReady()) return;
    close();
    state = 'opening';
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width = 380;
    const mine = new BrowserWindow({
      width, height: 64, x: Math.round(workArea.x + (workArea.width - width) / 2), y: workArea.y + workArea.height - 84,
      frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      // Without focus, the text still goes to the app that the person is in.
      alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, title: 'U1 AI is listening',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    strip = mine;
    mine.setAlwaysOnTop(true, 'screen-saver');
    mine.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mine.webContents.on('will-navigate', (event, url) => {
      event.preventDefault();
      if (url.startsWith('u1dictation:finish')) void finish();
      else close();
    });
    globalShortcut.register('Escape', close);
    try {
      await mine.loadURL(`${appUrl}/?dictate=1`);
      if (strip !== mine) return;
      mine.showInactive();
      await inStrip('new Promise((ready, fail) => { const from = Date.now(); const look = () => (window.u1Dictation ? ready() : Date.now() - from > 8000 ? fail(new Error("U1 did not open. Try again.")) : setTimeout(look, 30)); look(); })');
      await inStrip('u1Dictation.start()');
      if (strip !== mine) return;
      state = 'listening';
      limit = setTimeout(() => void finish(), LONGEST);
    } catch (error) {
      if (strip !== mine) return;
      log(`Dictation: ${error.message}`);
      say(error.message);
    }
  }

  async function finish() {
    if (state !== 'listening') return;
    const mine = strip;
    state = 'writing';
    clearTimeout(limit);
    try {
      const text = String(await inStrip('u1Dictation.finish()')).trim();
      if (strip !== mine) return;
      if (!text) return say('U1 heard no words.');
      const problem = await hands.write(text);
      if (strip !== mine) return;
      if (!problem) return close();
      await clipboard.writeText(text);
      say(`${problem} It is copied, so you can paste it.`);
    } catch (error) {
      if (strip !== mine) return;
      log(`Dictation: ${error.message}`);
      say(error.message);
    }
  }

  function toggle() {
    if (state === 'listening') void finish();
    else if (state === 'opening' || state === 'writing') return;
    else void start();
  }

  return {
    toggle, close,
    state: () => state,
    register() {
      if (!globalShortcut.register(KEYS, toggle)) log('Another app uses Option+Shift+Space, so dictation is only in the menu bar.');
    },
  };
};
