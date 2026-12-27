// Run by osascript, which is part of macOS: osascript -l JavaScript mac.jxa.js '{"do":"look"}'
// Reads the window in front, and moves the mouse and presses keys. Needs Accessibility in System Settings.
ObjC.import('AppKit');
ObjC.import('ApplicationServices');
ObjC.bindFunction('AXUIElementCreateApplication', ['id', ['int']]);
ObjC.bindFunction('AXUIElementCopyAttributeValue', ['int', ['id', 'id', 'id*']]);
ObjC.bindFunction('AXUIElementSetAttributeValue', ['int', ['id', 'id', 'id']]);
ObjC.bindFunction('AXIsProcessTrusted', ['bool', []]);


const NAMES = {
  AXButton: 'button', AXTextField: 'text field', AXTextArea: 'text area', AXCheckBox: 'checkbox', AXRadioButton: 'radio', AXPopUpButton: 'list', AXMenuButton: 'menu',
  AXMenuBarItem: 'menu', AXMenuItem: 'menu item', AXLink: 'link', AXComboBox: 'text field', AXSlider: 'slider', AXTab: 'tab', AXDisclosureTriangle: 'button', AXIncrementor: 'stepper', AXRow: 'row', AXImage: 'picture',
};
const MOST = 130;

function get(element, name) {
  const out = Ref();
  return $.AXUIElementCopyAttributeValue(element, $(name), out) === 0 ? out[0] : undefined;
}
function text(element, name) {
  const value = get(element, name);
  const plain = value === undefined ? undefined : ObjC.unwrap(value);
  return typeof plain === 'string' || typeof plain === 'number' ? String(plain).replace(/\s+/g, ' ').trim() : '';
}
/** AXFrame describes itself as "x:12.0 y:40.0 w:80.0 h:22.0". */
function frame(element) {
  const value = get(element, 'AXFrame');
  if (value === undefined) return undefined;
  const found = /x:(-?[\d.]+) y:(-?[\d.]+) w:(-?[\d.]+) h:(-?[\d.]+)/.exec(ObjC.unwrap(value.description));
  return found ? { x: +found[1], y: +found[2], w: +found[3], h: +found[4] } : undefined;
}
function children(element) {
  const list = get(element, 'AXChildren');
  const out = [];
  if (list === undefined) return out;
  const count = Math.min(Number(list.count), 300);
  for (let i = 0; i < count; i += 1) out.push(list.objectAtIndex(i));
  return out;
}
const front = () => $.NSWorkspace.sharedWorkspace.frontmostApplication;
const about = (app) => ({ app: ObjC.unwrap(app.localizedName) || '', bundle: ObjC.unwrap(app.bundleIdentifier) || '', pid: Number(app.processIdentifier) });

const secureRole = (element) => text(element, 'AXSubrole') === 'AXSecureTextField' || text(element, 'AXRole') === 'AXSecureTextField';

/** Whether macOS keeps the keyboard private now, as it does while a password is typed. */
function secureTyping() {
  try {
    ObjC.import('Carbon');
    ObjC.bindFunction('IsSecureEventInputEnabled', ['bool', []]);
    return Boolean($.IsSecureEventInputEnabled());
  } catch {
    return false;
  }
}

const ACTIONS = {
  trusted: () => ({ trusted: Boolean($.AXIsProcessTrusted()) }),
  look() {
    const app = front();
    const said = about(app);
    const root = $.AXUIElementCreateApplication(said.pid);
    // Apps made with web technology only describe themselves when asked to.
    $.AXUIElementSetAttributeValue(root, $('AXManualAccessibility'), $(true));
    const window = get(root, 'AXFocusedWindow') || get(root, 'AXMainWindow');
    const items = [];
    const words = [];
    const until = Date.now() + 3500;
    let complete = true;
    const queue = window === undefined ? [] : [window];
    const bar = get(root, 'AXMenuBar');
    const menus = bar === undefined ? [] : children(bar).slice(1);
    for (const menu of menus) if (text(menu, 'AXSelected') === '1' || text(menu, 'AXSelected') === 'true') queue.unshift(menu);
    while (queue.length) {
      if (Date.now() > until || items.length >= MOST) {
        complete = false;
        break;
      }
      const element = queue.shift();
      const role = text(element, 'AXRole');
      if (role === 'AXStaticText' || role === 'AXHeading') {
        const value = text(element, 'AXValue') || text(element, 'AXTitle');
        if (value) words.push(value.slice(0, 400));
        continue;
      }
      if (NAMES[role]) {
        const box = frame(element);
        const secret = secureRole(element);
        const name = (text(element, 'AXTitle') || text(element, 'AXDescription') || text(element, 'AXPlaceholderValue') || text(element, 'AXHelp')).slice(0, 90);
        const value = secret ? '' : text(element, 'AXValue').slice(0, 80);
        if (box && box.w > 2 && box.h > 2 && (name || value || /text/.test(NAMES[role]) || role === 'AXRow')) {
          const enabled = get(element, 'AXEnabled');
          items.push({ role: NAMES[role], name, value: value || undefined, secret: secret || undefined, off: enabled !== undefined && !ObjC.unwrap(enabled) ? true : undefined, box });
        }
        if (/^AX(Button|TextField|CheckBox|RadioButton|Link|Slider|Image)$/.test(role)) continue;
      }
      queue.push(...children(element));
    }
    for (const menu of menus) {
      const box = frame(menu);
      const name = text(menu, 'AXTitle');
      if (box && name) items.push({ role: 'menu', name, box });
    }
    if (window === undefined && !items.length && !$.AXIsProcessTrusted()) throw new Error('macOS has not allowed Accessibility for this app.');
    const focus = get(root, 'AXFocusedUIElement');
    return {
      ...said,
      window: window === undefined ? '' : text(window, 'AXTitle'),
      items,
      text: words.join('\n').slice(0, 6000),
      complete,
      focus: focus === undefined ? undefined : { role: text(focus, 'AXRole'), secret: secureRole(focus) },
    };
  },
  front() {
    const said = about(front());
    const focus = get($.AXUIElementCreateApplication(said.pid), 'AXFocusedUIElement');
    return { ...said, role: focus === undefined ? '' : text(focus, 'AXRole'), secret: secureTyping() || (focus !== undefined && secureRole(focus)) };
  },
  click({ x, y, button, count, own }) {
    keepOff(own, x, y);
    const right = button === 'right';
    const [down, up, which] = right ? [3, 4, 1] : [1, 2, 0];
    mouse(5, x, y, 0, 0);
    delay(0.06);
    for (let i = 1; i <= (count || 1); i += 1) {
      mouse(down, x, y, which, i);
      delay(0.04);
      mouse(up, x, y, which, i);
      delay(0.06);
    }
    return { ok: true };
  },
  drag({ x, y, toX, toY, own }) {
    keepOff(own, x, y);
    keepOff(own, toX, toY);
    mouse(5, x, y, 0, 0);
    mouse(1, x, y, 0, 1);
    for (let i = 1; i <= 12; i += 1) {
      delay(0.02);
      mouse(6, x + ((toX - x) * i) / 12, y + ((toY - y) * i) / 12, 0, 1);
    }
    delay(0.08);
    mouse(2, toX, toY, 0, 1);
    return { ok: true };
  },
  scroll({ x, y, down, right }) {
    mouse(5, x, y, 0, 0);
    delay(0.05);
    $.CGEventPost(0, $.CGEventCreateScrollWheelEvent2($(), 1, 2, -down, -right, 0));
    return { ok: true };
  },
  key({ code, flags, paste }) {
    // The field can have changed since the last look. macOS itself knows when a password is being typed.
    if (paste && secureTyping()) throw new Error('A password field is active. The person types passwords themselves.');
    for (const down of [true, false]) {
      const event = $.CGEventCreateKeyboardEvent($(), code, down);
      $.CGEventSetFlags(event, flags);
      $.CGEventPost(0, event);
      delay(0.03);
    }
    return { ok: true };
  },
};

/**
 * U1 never presses its own buttons, because one of them says yes in the person's place. A point on one of its
 * windows is free only where an ordinary window of another app covers it. Other things on top don't count:
 * the Dock, for one, keeps an invisible window over the whole screen that lets every click through.
 */
function keepOff(own, x, y) {
  if (!Array.isArray(own) || !own.length) throw new Error('U1 could not tell which windows are its own.');
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0)));
  if (!Array.isArray(list) || !list.length) throw new Error('macOS did not say which windows are open.');
  for (const { kCGWindowBounds: b, kCGWindowAlpha: alpha, kCGWindowLayer: layer, kCGWindowOwnerPID: pid } of list) {
    if (x < b.X || x >= b.X + b.Width || y < b.Y || y >= b.Y + b.Height) continue;
    if (own.includes(pid)) throw new Error('U1’s own window is there. U1 does not press its own buttons.');
    if (layer === 0 && alpha === 1) return;
  }
}

function mouse(type, x, y, button, count) {
  const event = $.CGEventCreateMouseEvent($(), type, { x, y }, button);
  if (count) $.CGEventSetIntegerValueField(event, 1, count);
  $.CGEventPost(0, event);
}

function run(argv) {
  try {
    const wanted = JSON.parse(argv[0]);
    return JSON.stringify(ACTIONS[wanted.do](wanted));
  } catch (error) {
    return JSON.stringify({ error: String((error && error.message) || error) });
  }
}
