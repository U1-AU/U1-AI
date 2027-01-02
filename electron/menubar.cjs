const { BrowserWindow, Menu, Tray, nativeImage, screen } = require('electron');
const http = require('node:http');
const path = require('node:path');

/** The menu bar item, which shows progress while U1 works, and the small window that stays on top. */
module.exports = function createMenubar({ appUrl, key, openMain, backendReady, dictate, quit }) {
  let tray = null;
  let widget = null;
  let overview = null;

  function showWidget() {
    if (!backendReady()) return openMain('');
    if (widget && !widget.isDestroyed()) {
      widget.show();
      return;
    }
    const { workArea } = screen.getPrimaryDisplay();
    widget = new BrowserWindow({
      width: 320,
      height: 430,
      minWidth: 280,
      minHeight: 260,
      x: workArea.x + workArea.width - 340,
      y: workArea.y + 20,
      frame: false,
      alwaysOnTop: true,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      skipTaskbar: true,
      backgroundColor: '#1f1f1f',
      title: 'U1 AI widget',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    widget.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    widget.on('closed', () => {
      widget = null;
    });
    void widget.loadURL(`${appUrl}/?widget=1`).catch(() => widget?.close());
  }

  function menu() {
    const { waiting = [], running = [], downloads = [], engineOnline } = overview ?? {};
    const open = (id) => () => openMain(`chat=${encodeURIComponent(id)}`);
    const busy = [
      ...waiting.map((item) => ({ label: `${item.title}: needs your approval`, click: open(item.id) })),
      ...running.map((item) => ({ label: `${item.title}: ${item.percent === undefined ? item.now : `${Math.round(item.percent)}%`}`, click: open(item.id) })),
      ...downloads.map((job) => ({ label: `Downloading ${job.model}: ${Math.round(job.percent)}%`, click: () => openMain('') })),
    ];
    const status = !overview ? 'U1 is starting' : engineOnline ? 'Nothing is running' : 'Ollama is not running';
    return Menu.buildFromTemplate([
      ...(busy.length ? busy : [{ label: status, enabled: false }]),
      { type: 'separator' },
      { label: 'Open U1 AI', click: () => openMain('') },
      { label: 'New chat', click: () => openMain('new') },
      { label: 'Show widget', click: showWidget },
      { label: 'Dictate into this app', accelerator: 'Alt+Shift+Space', registerAccelerator: false, click: dictate },
      { type: 'separator' },
      { label: 'Quit U1 AI', click: quit },
    ]);
  }

  /** A few characters beside the icon: what needs the person comes before progress. */
  function title() {
    const { waiting = [], running = [], downloads = [] } = overview ?? {};
    if (waiting.length) return ` ${waiting.length} waiting`;
    if (running.length > 1) return ` ${running.length} running`;
    const percent = running.length ? running[0].percent : downloads[0]?.percent;
    if (percent !== undefined) return ` ${Math.round(percent)}%`;
    return running.length ? ' Working' : '';
  }

  function refresh() {
    const secret = key();
    if (!secret || !backendReady()) { overview = null; return; }
    const request = http.get(`${appUrl}/api/overview`, { timeout: 3000, headers: { 'X-U1-Key': secret } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (part) => (body += part));
      res.on('end', () => {
        try {
          overview = res.statusCode === 200 ? JSON.parse(body) : null;
        } catch {
          overview = null;
        }
        if (tray && !tray.isDestroyed()) {if(process.platform==='darwin')tray.setTitle(title());else tray.setContextMenu(menu());}
      });
    });
    request.on('error', () => {
      overview = null;
    });
    request.on('timeout', () => request.destroy());
  }

  function start() {
    if (tray) return;
    const icon = nativeImage.createFromPath(path.join(__dirname, process.platform==='win32'?'u1-window.png':'menubarTemplate.png'));
    if(process.platform==='darwin')icon.setTemplateImage(true);
    tray = new Tray(icon);
    tray.setToolTip('U1 AI');
    // The menu is built when it opens, so new progress never closes a menu that is open.
    if (process.platform === 'darwin') tray.on('click', () => tray.popUpContextMenu(menu()));
    else tray.setContextMenu(menu());
    refresh();
    setInterval(refresh, 5000).unref();
  }

  return { start, showWidget, menu, title };
};
