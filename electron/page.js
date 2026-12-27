// Runs inside a page of U1's own browser, in a world of its own that the page cannot reach.
(() => {
  if (globalThis.u1) return;
  const WANTED =
    'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option],[role=combobox],[role=textbox],[contenteditable=""],[contenteditable=true],[onclick]';
  const MOST = 120;
  let items = [];
  const tidy = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const editable = (el) => el.isContentEditable || el.localName === 'textarea' || el.getAttribute('role') === 'textbox' || (el.localName === 'input' && !/^(button|submit|reset|checkbox|radio|file|image|range|color)$/.test(el.type));
  const secret = (el) => el?.localName === 'input' && (el.type === 'password' || /\bcc-|password|one-time-code/.test(el.autocomplete || el.getAttribute('autocomplete') || ''));
  const nameOf = (el) => {
    const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => id && el.getRootNode().getElementById?.(id)?.textContent).filter(Boolean).join(' ');
    const button = el.localName === 'input' && /^(button|submit|reset)$/.test(el.type);
    return tidy(el.getAttribute('aria-label') || by || (button && (el.value || el.type)) || el.labels?.[0]?.innerText || el.placeholder || (editable(el) ? '' : el.innerText) || el.title || el.querySelector?.('img[alt]')?.alt || el.querySelector?.('title')?.textContent || el.name).slice(0, 90);
  };
  const roleOf = (el) => {
    const role = el.getAttribute('role');
    if (role) return role;
    if (el.localName === 'a') return 'link';
    if (el.localName === 'select') return 'list';
    if (editable(el)) return 'text field';
    return el.localName === 'input' && /^(checkbox|radio|file|range)$/.test(el.type) ? el.type : 'button';
  };
  /** What pressing Enter here would do: the name of the button that sends the form. */
  const sendsOf = (el) => {
    if (el.isContentEditable || el.getAttribute('role') === 'textbox') return 'send';
    if (el.localName !== 'input' || !el.form) return undefined;
    const button = el.form.querySelector('button:not([type=button]):not([type=reset]),input[type=submit]');
    return button ? nameOf(button) : undefined;
  };
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    return box.width > 2 && box.height > 2 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  const find = (root, out) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.matches(WANTED) && shown(el)) out.push(el);
      if (el.shadowRoot) find(el.shadowRoot, out);
    }
    return out;
  };
  const near = (el) => {
    const box = el.getBoundingClientRect();
    return box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
  };
  const active = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  };
  const describe = (el, index) => ({
    n: index + 1,
    role: roleOf(el),
    name: nameOf(el),
    ...(secret(el) && { secret: true }),
    ...(!secret(el) && editable(el) && { value: tidy(el.isContentEditable ? el.innerText : el.value).slice(0, 80) }),
    ...(el.localName === 'select' && { value: tidy(el.selectedOptions[0]?.text), options: [...el.options].slice(0, 25).map((option) => tidy(option.text).slice(0, 50)) }),
    ...((el.checked || el.getAttribute('aria-checked') === 'true') && { on: true }),
    ...(el.disabled && { off: true }),
    ...(!near(el) && { away: true }),
    ...(sendsOf(el) && { sends: sendsOf(el) }),
  });
  const pointOf = (el) => {
    const box = el.getBoundingClientRect();
    return { x: Math.round(Math.max(1, Math.min(innerWidth - 2, box.left + box.width / 2))), y: Math.round(Math.max(1, Math.min(innerHeight - 2, box.top + box.height / 2))) };
  };
  const at = (x, y) => {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot?.elementFromPoint(x, y) && el.shadowRoot.elementFromPoint(x, y) !== el) el = el.shadowRoot.elementFromPoint(x, y);
    return el;
  };
  const owner = (el) => {
    for (let now = el; now; now = now.parentElement ?? now.getRootNode().host) if (now.matches?.(WANTED)) return now;
    return el;
  };

  globalThis.u1 = {
    look() {
      const all = find(document, []);
      const here = all.filter(near);
      items = [...here, ...all.filter((el) => !near(el))].slice(0, MOST);
      const focus = items.indexOf(active());
      return {
        title: document.title,
        address: location.href,
        items: items.map(describe),
        more: Math.max(0, all.length - items.length),
        focus: focus < 0 ? undefined : focus + 1,
        frames: document.querySelectorAll('iframe').length,
        scroll: { top: Math.round(scrollY), page: innerHeight, whole: document.documentElement.scrollHeight },
      };
    },
    /** The whole text, so that long pages can be read in parts. */
    text: (from, count) => {
      const text = (document.body?.innerText ?? '').replace(/\n{3,}/g, '\n\n');
      return { text: text.slice(from, from + count), left: Math.max(0, text.length - from - count) };
    },
    /** Where to click, after checking that the thing is still what the model was told. */
    aim(n, name) {
      const el = items[n - 1];
      if (!el?.isConnected || nameOf(el) !== name) return { changed: true };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const point = pointOf(el);
      const top = at(point.x, point.y);
      const covered = top && top !== el && !el.contains(top) && !top.contains(el) && owner(top) !== el && !el.labels?.[0]?.contains(top);
      return { ...point, name, role: roleOf(el), secret: secret(el), covered: covered ? nameOf(owner(top)) || 'something else' : undefined };
    },
    /** What is at a point of the picture. */
    under(x, y) {
      const el = owner(at(x, y));
      return el ? { x, y, name: nameOf(el), role: roleOf(el), secret: secret(el) } : { x, y, name: '', role: '' };
    },
    focus: () => {
      const el = active();
      return { secret: secret(el), editable: Boolean(el && editable(el)), sends: el ? sendsOf(el) : undefined };
    },
    clear() {
      const el = active();
      if (el?.isContentEditable) getSelection().selectAllChildren(el);
      else el?.select?.();
    },
    choose(n, name, wanted) {
      const el = items[n - 1];
      if (!el?.isConnected || el.localName !== 'select' || nameOf(el) !== name) return { changed: true };
      const option = [...el.options].find((item) => tidy(item.text).toLowerCase() === wanted.toLowerCase()) ?? [...el.options].find((item) => tidy(item.text).toLowerCase().includes(wanted.toLowerCase()));
      if (!option) return { missing: true };
      el.value = option.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { chosen: tidy(option.text) };
    },
  };
})();
