const { app, BrowserWindow, clipboard, ClipboardItem, desktopCapturer, globalShortcut, screen, session, shell, systemPreferences } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/**
 * What a model uses to work in U1's own browser and in the apps of this Mac. The server decides what is
 * allowed and asks the person. This file carries it out, checks again that the target is still the same,
 * and shows a sign with a Stop button for as long as it goes on.
 */

const WORLD = 971;
const WIDE = 1180;
const QUIET = 20_000;
const PAGE_CODE = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const CODES = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17, 1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, '=': 24, 9: 25, 7: 26, '-': 27, 8: 28, 0: 29, ']': 30, o: 31, u: 32, '[': 33, i: 34, p: 35,
  enter: 36, l: 37, j: 38, "'": 39, k: 40, ';': 41, '\\': 42, ',': 43, '/': 44, n: 45, m: 46, '.': 47, tab: 48, space: 49, '`': 50, backspace: 51, escape: 53, delete: 117, home: 115, end: 119, pageup: 116, pagedown: 121, left: 123, right: 124, down: 125, up: 126,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111,
};
const FLAGS = { shift: 0x20000, ctrl: 0x40000, alt: 0x80000, cmd: 0x100000 };
const SAME = { return: 'enter', esc: 'escape', command: 'cmd', meta: 'cmd', control: 'ctrl', option: 'alt', opt: 'alt', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', page_up: 'pageup', page_down: 'pagedown', del: 'delete' };
const IN_PAGE = { enter: 'Return', escape: 'Escape', tab: 'Tab', space: 'Space', backspace: 'Backspace', delete: 'Delete', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', left: 'Left', right: 'Right', up: 'Up', down: 'Down' };

/** "cmd+shift+t" as its parts. */
function readKeys(text) {
  const parts = String(text ?? '').toLowerCase().trim().split(/\s*\+\s*/).map((part) => SAME[part] ?? part);
  const key = parts.pop();
  if (!(key in CODES) || !parts.every((part) => part in FLAGS)) throw new Error(`“${text}” is not a key that U1 knows. Examples: enter, tab, escape, down, cmd+c.`);
  if (key.length === 1 && !parts.some((part) => part !== 'shift')) throw new Error('Use type for letters and numbers. Use key for enter, tab, arrows and shortcuts.');
  return { key, held: parts };
}

module.exports = function createHands({ port, log = () => {} }) {
  let server = null;
  let page = null;
  let sign = null;
  let quiet = null;
  let stopped = false;
  let epoch = 0;
  let seen = null;
  let pointer = null;
  const risky = (args, name) => !args.approved && args.risky && new RegExp(args.risky, 'i').test(name ?? '');

  // ---------------------------------------------------------------- the sign

  function showSign(text) {
    clearTimeout(quiet);
    quiet = setTimeout(hideSign, QUIET);
    if (sign && !sign.isDestroyed()) {
      if (sign.said !== text) sign.webContents.executeJavaScript(`document.querySelector('b').textContent=${JSON.stringify(text)}`).catch(() => {});
      sign.said = text;
      return;
    }
    const { workArea } = screen.getPrimaryDisplay();
    const width = 340;
    sign = new BrowserWindow({
      width, height: 48, x: Math.round(workArea.x + (workArea.width - width) / 2), y: workArea.y + 10,
      frame: false, transparent: true, resizable: false, movable: true, minimizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: true, show: false, title: 'U1 AI is working',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    sign.said = text;
    sign.setAlwaysOnTop(true, 'screen-saver');
    sign.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // The model should not see its own sign.
    sign.setContentProtection(true);
    sign.webContents.on('will-navigate', (event) => {
      event.preventDefault();
      stop();
    });
    sign.once('ready-to-show', () => sign?.showInactive());
    const html = `<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}body{margin:0;overflow:hidden;font:13px -apple-system,system-ui,sans-serif;color:#fff}
      main{display:flex;align-items:center;gap:10px;height:44px;margin:2px;padding:0 6px 0 16px;border-radius:22px;background:#101418;box-shadow:inset 0 0 0 1px #5ab0ff;-webkit-app-region:drag}
      i{width:9px;height:9px;border-radius:50%;background:#5ab0ff;animation:p 1.4s ease-in-out infinite}b{flex:1;font-weight:500;white-space:nowrap}
      a{-webkit-app-region:no-drag;padding:8px 15px;border-radius:17px;background:#fff;color:#101418;font-weight:600;text-decoration:none}
      @keyframes p{50%{opacity:.35;transform:scale(.8)}}@media(prefers-reduced-motion:reduce){i{animation:none}}</style>
      <main><i></i><b>${text.replace(/[<&]/g, '')}</b><a href="u1stop:now" title="Control and Escape does the same">Stop</a></main>`;
    void sign.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
    globalShortcut.register('Control+Escape', stop);
  }
  function hideSign() {
    clearTimeout(quiet);
    if (sign && !sign.isDestroyed()) sign.destroy();
    sign = null;
    globalShortcut.unregister('Control+Escape');
  }
  function stop() {
    epoch += 1;
    stopped = true;
    hideSign();
    server?.send?.({ u1: 'hands-stop' });
  }
  const goesOn = () => {
    if (stopped) throw new Error('The person stopped this.');
  };

  // ---------------------------------------------------------------- the browser

  function openPage() {
    if (page && !page.isDestroyed()) return page;
    const store = session.fromPartition('persist:u1-browser');
    if (!store.u1Ready) {
      store.u1Ready = true;
      store.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
      store.setPermissionCheckHandler(() => false);
      // A page must never reach U1 itself, where it could say yes in the person's place.
      store.webRequest.onBeforeRequest((details, answer) => {
        let own = false;
        try {
          const url = new URL(details.url);
          own = [port, port + 1].map(String).includes(url.port) && /^(localhost|.*\.localhost|127\.[\d.]+|\[::1\]|\[::ffff:.*\]|0\.0\.0\.0)$/i.test(url.hostname);
        } catch {
          own = true;
        }
        answer({ cancel: own });
      });
    }
    page = new BrowserWindow({
      width: 1200, height: 820, show: false, title: 'U1’s browser', backgroundColor: '#ffffff', autoHideMenuBar: true,
      webPreferences: { partition: 'persist:u1-browser', contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    const { webContents } = page;
    webContents.on('page-title-updated', (event, title) => {
      event.preventDefault();
      page?.setTitle(`${title.slice(0, 120)} | U1’s browser`);
    });
    webContents.on('will-prevent-unload', (event) => event.preventDefault());
    webContents.on('did-navigate', () => (seen = null));
    page.on('closed', () => (page = null));
    page.showInactive();
    return page;
  }
  const isPage = (contents) => Boolean(contents.session && contents.session === session.fromPartition('persist:u1-browser'));

  async function inPage(code) {
    goesOn();
    await page.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: PAGE_CODE }]);
    goesOn();
    return page.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);
  }
  async function settle(least = 350) {
    await wait(least);
    const until = Date.now() + 12_000;
    while (page && !page.isDestroyed() && page.webContents.isLoadingMainFrame() && Date.now() < until) await wait(100);
    await wait(150);
  }
  async function goTo(address) {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(address) && !/^localhost:|^[\w.-]+:\d+(\/|$)/i.test(address) ? address : `${/^(localhost|127\.)/i.test(address) ? 'http' : 'https'}://${address}`);
    if (!/^https?:$/.test(url.protocol)) throw new Error('Only web addresses can be opened.');
    openPage();
    let failed;
    await Promise.race([page.loadURL(url.href).catch((error) => (failed = error)), wait(20_000)]);
    // One page that sends the person on to another counts as opened.
    if (failed && failed.code !== 'ERR_ABORTED') throw new Error(`The page did not open: ${failed.code || failed.message}`);
  }
  async function lookAtPage(args) {
    const look = await inPage('u1.look()');
    if (!args.approved && look.address !== args.expectedAddress) throw new Error('The page changed. Ask before reading a different page.');
    const { text, left } = await inPage(`u1.text(${Math.max(0, Number(args.from) || 0)}, ${args.do === 'read' ? 14_000 : 3500})`);
    seen = look;
    return { ...look, text, left, picture: args.picture ? await pagePicture() : undefined };
  }
  async function pagePicture() {
    const image = await page.webContents.capturePage().catch(() => undefined);
    if (!image || image.isEmpty()) return undefined;
    // One pixel of the picture is one pixel of the page, so that a model can point at it.
    return image.resize({ width: page.getContentSize()[0] }).toJPEG(72).toString('base64');
  }
  const press = (point, button = 'left', count = 1) => {
    goesOn();
    const { webContents } = page;
    webContents.sendInputEvent({ type: 'mouseMove', ...point });
    for (let i = 1; i <= count; i += 1) {
      webContents.sendInputEvent({ type: 'mouseDown', ...point, button, clickCount: i });
      webContents.sendInputEvent({ type: 'mouseUp', ...point, button, clickCount: i });
    }
  };
  async function aimInPage(args) {
    if (args.number === undefined && args.x === undefined) throw new Error('Say which one: give its number.');
    const target = args.number !== undefined ? await inPage(`u1.aim(${Number(args.number)}, ${JSON.stringify(args.name ?? '')})`) : await inPage(`u1.under(${Number(args.x)}, ${Number(args.y)})`);
    if (target.changed) throw new Error('The page changed since the last look. Look again, then use the new number.');
    if (target.covered) throw new Error(`Something is in front of it: “${target.covered}”. Close that first.`);
    if (risky(args, target.name)) throw new Error(`“${target.name}” needs the person’s yes. Look again and click it by its number, so that U1 can ask.`);
    return target;
  }
  const noSecrets = () => {
    page?.show();
    throw new Error('Passwords, codes and card numbers are typed by the person. Ask them to fill this in themselves in U1’s browser window, and to tell you when it is done.');
  };

  async function browser(args) {
    goesOn();
    if (args.do === 'open') {
      await goTo(String(args.address ?? '').trim());
      await settle();
      return lookAtPage(args);
    }
    if (!page || page.isDestroyed()) throw new Error('No page is open. Use open with an address first.');
    const { webContents } = page;
    if ((!args.approved && !args.expectedAddress) || (args.expectedAddress && webContents.getURL() !== args.expectedAddress)) throw new Error('The page changed. Ask before using a different page.');
    switch (args.do) {
      case 'look':
      case 'read':
        return lookAtPage(args);
      case 'click': {
        const target = await aimInPage(args);
        press({ x: target.x, y: target.y }, 'left', args.double ? 2 : 1);
        break;
      }
      case 'type': {
        if (args.number !== undefined || args.x !== undefined) {
          const target = await aimInPage(args);
          if (target.secret) noSecrets();
          press({ x: target.x, y: target.y });
          await wait(120);
        }
        const focus = await inPage('u1.focus()');
        if (focus.secret) noSecrets();
        if (!focus.editable) throw new Error('That is not a field for text.');
        if (args.enter && risky(args, focus.sends)) throw new Error('Enter would send this, and that needs the person’s yes. Type without enter, then click the button by its number.');
        if (!args.add) await inPage('u1.clear()');
        goesOn();
        if (args.text) await webContents.insertText(String(args.text));
        else webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' });
        if (args.enter) {
          await wait(80);
          goesOn();
          for (const type of ['keyDown', 'char', 'keyUp']) webContents.sendInputEvent({ type, keyCode: 'Return' });
        }
        break;
      }
      case 'choose': {
        const done = await inPage(`u1.choose(${Number(args.number)}, ${JSON.stringify(args.name ?? '')}, ${JSON.stringify(String(args.text ?? ''))})`);
        if (done.changed) throw new Error('The page changed since the last look. Look again.');
        if (done.missing) throw new Error('This list has no such choice.');
        break;
      }
      case 'key': {
        const { key, held } = readKeys(args.keys);
        if (key === 'enter' && risky(args, (await inPage('u1.focus()')).sends)) throw new Error('Enter would send this, and that needs the person’s yes. Click the button by its number.');
        const modifiers = held.map((part) => (part === 'cmd' ? 'meta' : part === 'ctrl' ? 'control' : part));
        const keyCode = IN_PAGE[key] ?? key.toUpperCase();
        goesOn();
        webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
        if (key === 'enter') webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
        webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
        break;
      }
      case 'scroll':
        await inPage(`scrollBy({top:innerHeight*.85*${args.direction === 'up' ? -1 : 1},behavior:'instant'})`);
        break;
      case 'back':
        if (webContents.navigationHistory.canGoBack()) webContents.navigationHistory.goBack();
        break;
      case 'wait':
        await wait(Math.min(20, Math.max(1, Number(args.seconds) || 2)) * 1000);
        break;
      default:
        throw new Error(`The browser can't do “${args.do}”.`);
    }
    await settle();
    goesOn();
    return lookAtPage(args);
  }

  // ---------------------------------------------------------------- the Mac

  const mac = (wanted) =>
    new Promise((resolve, reject) => {
      execFile('/usr/bin/osascript', ['-l', 'JavaScript', path.join(__dirname, 'mac.jxa.js'), JSON.stringify(wanted)], { timeout: 15_000, maxBuffer: 8e6 }, (error, out) => {
        try {
          const answer = JSON.parse(out);
          if (answer.error) reject(new Error(answer.error));
          else resolve(answer);
        } catch {
          reject(new Error(`macOS did not answer${error?.killed ? ' in time' : ''}. ${String(error?.message ?? '').split('\n').at(-1)}`.trim()));
        }
      });
    });
  const own = () => [process.pid, ...app.getAppMetrics().map((item) => item.pid)];
  const isOwn = (pid) => own().includes(pid);

  function status() {
    const supported = process.platform === 'darwin';
    return { supported, accessibility: supported && systemPreferences.isTrustedAccessibilityClient(false), screen: supported && systemPreferences.getMediaAccessStatus('screen') === 'granted' };
  }
  /** While the person moves the mouse, U1 keeps its hands off. */
  async function personRests() {
    const until = Date.now() + 45_000;
    let last = screen.getCursorScreenPoint();
    if (pointer && Math.hypot(last.x - pointer.x, last.y - pointer.y) < 6) return;
    let still = Date.now();
    while (Date.now() - still < 1000) {
      goesOn();
      if (Date.now() > until) throw new Error('The person is using the mouse. Wait, or ask them.');
      await wait(100);
      const now = screen.getCursorScreenPoint();
      if (now.x !== last.x || now.y !== last.y) still = Date.now();
      last = now;
    }
  }
  async function screenPicture() {
    const display = screen.getPrimaryDisplay();
    const { width, height } = display.size;
    const [source] = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: WIDE, height: Math.round((WIDE * height) / width) } })).filter((item) => !item.display_id || item.display_id === String(display.id));
    if (!source || source.thumbnail.isEmpty()) return undefined;
    return source.thumbnail.toJPEG(70).toString('base64');
  }
  const scale = () => screen.getPrimaryDisplay().size.width / WIDE;
  async function lookAtMac(args) {
    const look = await mac({ do: 'look' });
    if (isOwn(look.pid)) look.own = true;
    look.items = look.own ? [] : look.items.map((item, index) => ({ n: index + 1, ...item }));
    if (look.own) look.text = '';
    seen = look;
    return { ...look, picture: args.picture && status().screen ? await screenPicture() : undefined };
  }
  async function aimOnMac(args) {
    let point;
    let name = '';
    if (args.number !== undefined) {
      const item = seen?.items?.[Number(args.number) - 1];
      if (!item?.box || item.name !== (args.name ?? '')) throw new Error('The screen changed since the last look. Look again, then use the new number.');
      point = { x: item.box.x + item.box.w / 2, y: item.box.y + item.box.h / 2 };
      name = item.name;
      if ((await mac({ do: 'front' })).pid !== seen.pid) throw new Error('Another app is in front now. Look again.');
    } else if (args.x !== undefined && args.y !== undefined) {
      point = { x: Number(args.x) * scale(), y: Number(args.y) * scale() };
      const around = (seen?.items ?? []).filter(({ box }) => box && point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
      name = around[0]?.name ?? '';
    } else throw new Error('Say which one: give its number.');
    if (risky(args, name)) throw new Error(`“${name}” needs the person’s yes. Click it by its number, so that U1 can ask.`);
    return point;
  }
  async function frontApp(args) {
    const now = await mac({ do: 'front' });
    if (isOwn(now.pid)) throw new Error('U1’s own window is in front. Open the app you want first.');
    if (args.app && now.app !== args.app) throw new Error('Another app is in front now. Look again.');
    return now;
  }
  const noSecretsHere = () => {
    throw new Error('Passwords and codes are typed by the person. Ask them to fill this in themselves, and to tell you when it is done.');
  };
  const keys = ({ key, held, paste }) => mac({ do: 'key', paste, code: CODES[key], flags: held.reduce((sum, part) => sum | FLAGS[part], 0) });

  /** What is on the clipboard now, in every form that can be put back. */
  async function copied() {
    const items = [];
    for (const item of await clipboard.read().catch(() => [])) {
      const forms = {};
      for (const type of item.types) {
        const value = await item.getType(type).catch(() => undefined);
        if (value) forms[type] = value;
      }
      if (Object.keys(forms).length) items.push(new ClipboardItem(forms));
    }
    return items;
  }
  /** Pasting works in every app and with every letter. What was copied before comes back after it. */
  async function paste(text) {
    const before = await copied();
    await clipboard.writeText(text);
    try {
      await keys({ key: 'v', held: ['cmd'], paste: true });
      await wait(450);
    } finally {
      if (before.length) await clipboard.write(before).catch(() => clipboard.clear());
      else clipboard.clear();
    }
  }
  /** Writes what the person dictated where they are typing. Returns what stood in the way, if anything did. */
  async function write(text) {
    const focused = BrowserWindow.getFocusedWindow();
    if (focused) {
      const { webContents } = focused;
      const place = `(() => { const el = document.activeElement; return el?.type === 'password' ? 'secret' : el?.isContentEditable || /^(input|textarea)$/i.test(el?.tagName ?? '') ? 'text' : ''; })()`;
      let at = await webContents.executeJavaScript(place);
      if (!at && !isPage(webContents)) {
        await webContents.executeJavaScript("window.dispatchEvent(new CustomEvent('u1:focus-composer'))");
        await wait(80);
        at = await webContents.executeJavaScript(place);
      }
      if (at === 'secret') return 'U1 does not write in password fields.';
      if (!at) return 'There is no text field here.';
      await webContents.insertText(text);
      return undefined;
    }
    const now = status();
    if (!now.supported) return 'U1 can only write in the apps of a Mac.';
    if (!now.accessibility) {
      systemPreferences.isTrustedAccessibilityClient(true);
      return 'To write in other apps, switch on U1 Ai in System Settings, Privacy & Security, Accessibility.';
    }
    if ((await mac({ do: 'front' })).secret) return 'U1 does not write in password fields.';
    await paste(text);
    return undefined;
  }

  async function computer(args) {
    const now = status();
    if (!now.supported) throw new Error('U1 can only use the apps of a Mac.');
    if (!now.accessibility) {
      throw new Error('macOS has not allowed this yet. Ask the person to switch on U1 Ai in System Settings, Privacy & Security, Accessibility, and to try again.');
    }
    if (args.do !== 'look' && args.do !== 'wait') await personRests();
    goesOn();
    if (!args.approved || (args.app && args.do !== 'open_app')) {
      if (!args.app) throw new Error('Ask before using an unobserved app.');
      await frontApp(args);
      goesOn();
    }
    switch (args.do) {
      case 'look':
        break;
      case 'open_app': {
        const name = String(args.app ?? '').trim();
        if (!name || /^-|\//.test(name)) throw new Error('Give the name of an app, such as Notes.');
        if (/^(u1 ?ai|electron)(\.app)?$/i.test(name)) throw new Error('U1 does not control its own window.');
        await new Promise((resolve, reject) => execFile('/usr/bin/open', ['-a', name], { timeout: 15_000 }, (error) => (error ? reject(new Error(`macOS found no app called ${name}.`)) : resolve())));
        await wait(1200);
        break;
      }
      case 'click': {
        const point = await aimOnMac(args);
        goesOn();
        await mac({ do: 'click', own: own(), ...point, button: args.right ? 'right' : 'left', count: args.double ? 2 : 1 });
        break;
      }
      case 'drag': {
        const from = await aimOnMac(args);
        const to = { x: Number(args.toX) * scale(), y: Number(args.toY) * scale() };
        goesOn();
        if (!Number.isFinite(to.x + to.y)) throw new Error('Say where to drag it: toX and toY in the picture.');
        await mac({ do: 'drag', own: own(), ...from, toX: to.x, toY: to.y });
        break;
      }
      case 'type': {
        if (args.number !== undefined || args.x !== undefined) {
          const point = await aimOnMac(args);
          goesOn();
          await mac({ do: 'click', own: own(), ...point });
          await wait(150);
        }
        const focus = await frontApp(args);
        if (focus.secret) noSecretsHere();
        goesOn();
        await paste(String(args.text ?? ''));
        goesOn();
        if (args.enter) await keys({ key: 'enter', held: [] });
        break;
      }
      case 'key': {
        const wanted = readKeys(args.keys);
        await frontApp(args);
        goesOn();
        await keys(wanted);
        break;
      }
      case 'scroll': {
        const { width, height } = screen.getPrimaryDisplay().size;
        const point = args.x !== undefined ? { x: Number(args.x) * scale(), y: Number(args.y) * scale() } : { x: width / 2, y: height / 2 };
        await mac({ do: 'scroll', ...point, down: args.direction === 'up' ? -8 : args.direction === 'down' || !args.direction ? 8 : 0, right: args.direction === 'left' ? -8 : args.direction === 'right' ? 8 : 0 });
        break;
      }
      case 'wait':
        await wait(Math.min(30, Math.max(1, Number(args.seconds) || 2)) * 1000);
        break;
      default:
        throw new Error(`U1 can't do “${args.do}” on this Mac.`);
    }
    if (args.do !== 'look') {
      await wait(450);
      pointer = screen.getCursorScreenPoint();
    }
    goesOn();
    const look = await lookAtMac(args);
    goesOn();
    if (!args.approved && look.app !== args.app) throw new Error('The active app changed. Ask before reading a different app.');
    return look;
  }

  // ---------------------------------------------------------------- the server

  const PLACES = { accessibility: 'Privacy_Accessibility', screen: 'Privacy_ScreenCapture' };
  async function answer({ tool, args = {} }) {
    if (tool === 'status') return status();
    if (tool === 'show') {
      if (args.what === 'browser') {
        const fresh = !page || page.isDestroyed();
        openPage();
        if (fresh) await goTo('https://duckduckgo.com');
        page.show();
        page.focus();
      } else if (process.platform === 'darwin' && PLACES[args.what]) {
        // Asking once puts U1 on the list in System Settings.
        if (args.what === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
        else await screenPicture().catch(() => {});
        await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${PLACES[args.what]}`);
      }
      return status();
    }
    if (tool === 'forget') {
      await session.fromPartition('persist:u1-browser').clearStorageData();
      await session.fromPartition('persist:u1-browser').clearCache();
      if (page && !page.isDestroyed()) page.close();
      return status();
    }
    if (tool === 'end') {
      hideSign();
      pointer = null;
      return {};
    }
    showSign(tool === 'browser' ? 'U1 is using its browser' : 'U1 is using your Mac');
    return tool === 'browser' ? browser(args) : computer(args);
  }

  let line = Promise.resolve();
  function connect(child) {
    server = child;
    child.on('message', (message) => {
      if (message?.u1 !== 'hands') return;
      if (message.tool === 'stop') { stop(); return; }
      const generation = epoch;
      line = line.then(async () => {
        let reply;
        try {
          if (message.tool === 'browser' || message.tool === 'computer') {
            if (generation !== epoch) throw new Error('The person stopped this.');
            if (message.fresh) stopped = false;
            goesOn();
          }
          reply = { result: await answer(message) };
        } catch (error) {
          log(`Hands: ${message.tool} ${message.args?.do ?? ''} failed: ${error.message}`);
          reply = { error: error.message };
        }
        if (child.connected) child.send({ u1: 'hands', id: message.id, ...reply });
      });
    });
    child.on('exit', () => {
      if (server === child) hideSign();
    });
  }

  return { connect, isPage, answer, write, close: () => (hideSign(), page && !page.isDestroyed() && page.destroy()) };
};
module.exports.readKeys = readKeys;
