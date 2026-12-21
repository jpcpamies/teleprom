// TeleProm web app · core: native bridge, saved state and small helpers.
// Everything hangs from the global `TP`.
(function () {
  const TP = (window.TP = {});

  // ---------- older WebKit (macOS 10.15 to 11.2) ----------
  // The app runs on the WebKit that ships with the system, so on those versions it is
  // the engine of Safari 13 and 14.0. Two things the interface relies on came later.

  // Element.replaceChildren (Safari 14).
  if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function (...nodes) {
      while (this.lastChild) this.removeChild(this.lastChild);
      this.append(...nodes);
    };
  }

  // `gap` between flex items (Safari 14.1). Without it the stylesheet spaces the items
  // with margins instead (the `.nfg` rules at the end of app.css) and `h` wraps loose
  // text in a span, because a margin cannot be hung on a bare text node.
  // `window.__TP_NO_FLEXGAP` forces that path, to check it on a current system.
  TP.noFlexGap = (function () {
    if (window.__TP_NO_FLEXGAP) return true;
    const probe = document.createElement('div');
    probe.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
    probe.appendChild(document.createElement('div'));
    probe.appendChild(document.createElement('div'));
    document.body.appendChild(probe);
    const supported = probe.scrollHeight === 1;
    document.body.removeChild(probe);
    return !supported;
  })();
  if (TP.noFlexGap) document.documentElement.classList.add('nfg');

  // ---------- helpers ----------

  /** Tiny element builder: h('div.row', {onclick}, child, …). */
  TP.h = function h(spec, props, ...kids) {
    const [tag, ...classes] = spec.split('.');
    const el = document.createElement(tag || 'div');
    if (classes.length) el.className = classes.join(' ');
    if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
      kids.unshift(props);
      props = null;
    }
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className += ' ' + v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (kid) => {
      if (kid === null || kid === undefined || kid === false) return;
      if (Array.isArray(kid)) kid.forEach(add);
      else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    };
    kids.forEach(add);
    if (TP.noFlexGap && el.childNodes.length > 1) {
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType !== 3 || !node.nodeValue.trim()) continue;
        const span = document.createElement('span');
        el.replaceChild(span, node);
        span.appendChild(node);
      }
    }
    return el;
  };

  TP.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  TP.uid = () => Math.random().toString(36).slice(2, 10);

  /** Lowercase, no accents, letters and digits only: how words are compared. */
  TP.norm = (s) =>
    String(s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9ñç]/g, '');

  /** Copy text through the shell: the page clipboard API needs Safari 13.1 and a user gesture. */
  TP.copy = (text) => (TP.native.available ? TP.native.call('clipboard.copy', { text }) : navigator.clipboard.writeText(text));

  TP.fmtTime = (sec) => {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  };

  TP.debounce = (fn, ms) => {
    let t;
    return (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
  };

  /** Inline SVG icons (stroke, 20 px grid). */
  const ICONS = {
    search: '<circle cx="9" cy="9" r="5.5"/><path d="m13.2 13.2 3.6 3.6"/>',
    plus: '<path d="M10 4v12M4 10h12"/>',
    dots: '<circle cx="4.5" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="10" r="1.2" fill="currentColor" stroke="none"/>',
    folder: '<path d="M2.8 6.2c0-.9.7-1.6 1.6-1.6h3.1l1.6 1.8h6.5c.9 0 1.6.7 1.6 1.6v6c0 .9-.7 1.6-1.6 1.6H4.4c-.9 0-1.6-.7-1.6-1.6z"/>',
    doc: '<path d="M5.5 2.8h6l3.5 3.5v9.9c0 .6-.4 1-1 1h-8.5c-.6 0-1-.4-1-1V3.8c0-.6.4-1 1-1z"/><path d="M11.3 2.9v3.6h3.6"/>',
    check: '<path d="m4.5 10.5 3.6 3.6 7.4-8"/>',
    circle: '<circle cx="10" cy="10" r="6.6"/>',
    done: '<circle cx="10" cy="10" r="6.6"/><path d="m7.1 10.2 2 2 3.8-4.2"/>',
    chevron: '<path d="m7.5 5 5 5-5 5"/>',
    up: '<path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9"/>',
    down: '<path d="M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5"/>',
    tag: '<path d="M3 4.6c0-.9.7-1.6 1.6-1.6h4.6c.4 0 .8.2 1.1.5l6 6c.6.6.6 1.6 0 2.3l-4.5 4.5c-.6.6-1.6.6-2.3 0l-6-6c-.3-.3-.5-.7-.5-1.1z"/><circle cx="6.8" cy="6.8" r="1" fill="currentColor" stroke="none"/>',
    all: '<rect x="3" y="3" width="5.6" height="5.6" rx="1.4"/><rect x="11.4" y="3" width="5.6" height="5.6" rx="1.4"/><rect x="3" y="11.4" width="5.6" height="5.6" rx="1.4"/><rect x="11.4" y="11.4" width="5.6" height="5.6" rx="1.4"/>',
    gear: '<circle cx="10" cy="10" r="2.4"/><path d="M10 2.6v2M10 15.4v2M2.6 10h2M15.4 10h2M4.8 4.8l1.4 1.4M13.8 13.8l1.4 1.4M4.8 15.2l1.4-1.4M13.8 6.2l1.4-1.4"/>',
    back: '<path d="M12.5 4.5 7 10l5.5 5.5"/>',
    play: '<path d="M6.5 4.3v11.4c0 .5.5.8.9.5l8.6-5.7c.4-.3.4-.8 0-1L7.4 3.8c-.4-.3-.9 0-.9.5z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="5" y="4" width="3.6" height="12" rx="1" fill="currentColor" stroke="none"/><rect x="11.4" y="4" width="3.6" height="12" rx="1" fill="currentColor" stroke="none"/>',
    restart: '<path d="M4.2 10a5.8 5.8 0 1 0 1.8-4.2"/><path d="M3.6 3.4v3.4H7"/>',
    mic: '<rect x="7.4" y="2.8" width="5.2" height="9" rx="2.6"/><path d="M4.6 9.8a5.4 5.4 0 0 0 10.8 0M10 15.2v2.2"/>',
    karaoke: '<path d="M3 6h14M3 10h9M3 14h12"/><path d="M3 10h5" stroke-width="2.6"/>',
    speed: '<path d="M3.4 14a7 7 0 1 1 13.2 0"/><path d="m10 11 3.2-4"/><circle cx="10" cy="11.4" r="1" fill="currentColor" stroke="none"/>',
    mirror: '<path d="M10 3v14" stroke-dasharray="2 2"/><path d="M7.6 6 3.4 14h4.2zM12.4 6l4.2 8h-4.2z"/>',
    full: '<path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4"/>',
    metro: '<path d="M7.4 3.5h5.2L15.5 16.5h-11z"/><path d="m10 13 4.2-8.6"/>',
    lineTop: '<rect x="3" y="3" width="14" height="14" rx="2.5"/><path d="M5.5 6.6h9" stroke-width="2.2"/>',
    lineMid: '<rect x="3" y="3" width="14" height="14" rx="2.5"/><path d="M5.5 10h9" stroke-width="2.2"/>',
    lineBot: '<rect x="3" y="3" width="14" height="14" rx="2.5"/><path d="M5.5 13.4h9" stroke-width="2.2"/>',
    melody: '<path d="M2.5 12.5c2.2 0 2.8-6 5-6s3 7 5.2 7 2.6-4.5 4.8-4.5"/>',
    marks: '<path d="M10 4.5l4.6 8.2H5.4z"/><path d="M15.5 15.5l1.4-4"/>',
    alignLeft: '<path d="M3.5 3v14" stroke-width="1.6"/><rect x="6.5" y="6" width="8" height="8" rx="1.8"/>',
    alignCenter: '<path d="M10 2.5v15" stroke-width="1.6"/><rect x="5" y="6" width="10" height="8" rx="1.8"/>',
    alignRight: '<path d="M16.5 3v14" stroke-width="1.6"/><rect x="5.5" y="6" width="8" height="8" rx="1.8"/>',
    close: '<path d="m5 5 10 10M15 5 5 15"/>',
    trash: '<path d="M4 6h12M8 6V4.2h4V6M5.6 6l.7 9.6c0 .6.5 1 1 1h5.4c.6 0 1-.4 1-1L14.4 6"/>',
    edit: '<path d="m4 16 .8-3.4 8.6-8.6a1.5 1.5 0 0 1 2.2 0l.4.4a1.5 1.5 0 0 1 0 2.2l-8.6 8.6z"/>',
    finder: '<path d="M11 4.5h4.5V9M15.2 4.8 9.5 10.5"/><path d="M8 5H5.5C4.7 5 4 5.7 4 6.5v8c0 .8.7 1.5 1.5 1.5h8c.8 0 1.5-.7 1.5-1.5V12"/>',
    download: '<path d="M10 3.5v9M6 9l4 4 4-4M4 16.5h12"/>',
    refresh: '<path d="M15.8 10a5.8 5.8 0 1 1-1.8-4.2"/><path d="M16.4 3.4v3.4H13"/>',
    text: '<path d="M4 5h12M10 5v11M7.5 16h5"/>',
    palette: '<path d="M10 2.8a7.2 7.2 0 1 0 0 14.4c1 0 1.5-.6 1.5-1.3 0-.9-.8-1.1-.8-2 0-.8.6-1.3 1.4-1.3h1.7a3.4 3.4 0 0 0 3.4-3.4c0-3.5-3.2-6.4-7.2-6.4z"/><circle cx="6.6" cy="9.4" r=".9" fill="currentColor" stroke="none"/><circle cx="9.2" cy="6.3" r=".9" fill="currentColor" stroke="none"/><circle cx="13" cy="7.2" r=".9" fill="currentColor" stroke="none"/>',
    spark: '<path d="M9 3.6c.5 3.5 1.7 5.2 5.4 6-3.7.8-4.9 2.5-5.4 6-.5-3.5-1.7-5.2-5.4-6 3.7-.8 4.9-2.5 5.4-6z"/><path d="M15.4 2.6v3M13.9 4.1h3"/>',
    highlight: '<path d="M4 15.5h12"/><path d="m6.2 12 5.6-7.6 3 2.2-5.6 7.6-3.6.6z"/>',
  };
  TP.icon = (name, size = 18) => {
    const span = document.createElement('span');
    span.className = 'ic';
    span.innerHTML = `<svg viewBox="0 0 20 20" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
    return span;
  };

  // ---------- native bridge ----------

  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.native;
  const listeners = {};
  const pending = {};
  let lastCall = 0;
  TP.native = {
    available: !!handler,
    call(cmd, args = {}) {
      if (!handler) return TP.mock.call(cmd, args);
      // Each call carries an id and the shell answers with TPNative.reply({id, value | error}).
      return new Promise((resolve, reject) => {
        const id = ++lastCall;
        pending[id] = { resolve, reject };
        handler.postMessage({ cmd, id, ...args });
      });
    },
    on(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    emit(msg) {
      (listeners[msg.type] || []).forEach((fn) => {
        try {
          fn(msg);
        } catch (e) {
          console.error(e);
        }
      });
    },
  };
  window.TPNative = {
    emit: (m) => TP.native.emit(m),
    reply(answer) {
      const call = pending[answer.id];
      if (!call) return;
      delete pending[answer.id];
      if (answer.error !== undefined) call.reject(new Error(answer.error));
      else call.resolve(answer.value);
    },
  };

  // ---------- state (the library file) ----------

  TP.DEFAULT_SETTINGS = {
    mode: 'voice', // what moves the text: 'voice' | 'karaoke' | 'fixed'
    highlight: true, // mark the words as they are read
    linePos: 'middle', // reading line: 'top' | 'middle' | 'bottom'
    zoom: 60, // text size: % of the largest text the window takes (20–100)
    align: 'center', // where the text block sits when it is narrower than the window: 'left' | 'center' | 'right'
    theme: 'contraste', // 'contraste' | 'pastel' | 'papel'
    ppm: 140, // karaoke pace, words per minute
    lpm: 14, // fixed speed, lines per minute
    countdown: 3, // seconds before starting
    mirror: false,
    marks: true, // arrows, pauses and emotions
    melody: true, // words rise and fall with the voice
    metronome: false,
    bpm: 60,
    metroSound: false,
    locale: 'es-ES',
  };

  const emptyState = () => ({
    version: 1,
    folders: [], // [{path, name}]
    categories: [], // [{id, name, collapsed}] in display order
    scripts: {}, // path → {category, tags[], done, words, seconds, marked}
    settings: { ...TP.DEFAULT_SETTINGS },
    ui: { uncategorizedCollapsed: false, doneCollapsed: true, example: true },
  });

  TP.state = emptyState();

  TP.loadState = async function () {
    let raw = '';
    try {
      raw = await TP.native.call('state.load');
    } catch (e) {
      console.error(e);
    }
    const base = emptyState();
    if (raw) {
      try {
        const saved = JSON.parse(raw);
        Object.assign(base, saved);
        base.settings = { ...TP.DEFAULT_SETTINGS, ...(saved.settings || {}) };
        base.ui = { ...emptyState().ui, ...(saved.ui || {}) };
        // Sizes saved before 0.1.3 went up to 250 %.
        base.settings.zoom = Math.min(100, Math.max(20, Number(base.settings.zoom) || TP.DEFAULT_SETTINGS.zoom));
      } catch (e) {
        console.error('library file unreadable, starting empty', e);
      }
    }
    TP.state = base;
  };

  TP.saveState = TP.debounce(() => {
    TP.native.call('state.save', { json: JSON.stringify(TP.state, null, 1) }).catch((e) => console.error(e));
  }, 250);

  /** Metadata of one script, created on first use. */
  TP.meta = (path) => (TP.state.scripts[path] = TP.state.scripts[path] || { category: null, tags: [], done: false });

  // ---------- overlays: toast, ask, menu ----------

  TP.toast = function (text, ms = 2600) {
    const root = document.getElementById('overlays');
    root.querySelectorAll('.toast').forEach((t) => t.remove());
    const el = TP.h('div.toast', text);
    root.append(el);
    setTimeout(() => el.classList.add('out'), ms);
    setTimeout(() => el.remove(), ms + 350);
  };

  /** Small text prompt. Resolves with the text, or null when cancelled. */
  TP.ask = function ({ title, value = '', placeholder = '', ok = 'Guardar' }) {
    return new Promise((resolve) => {
      const input = TP.h('input.field', { type: 'text', value, placeholder, spellcheck: false });
      const close = (result) => {
        back.remove();
        resolve(result);
      };
      const submit = () => close(input.value.trim() || null);
      const back = TP.h(
        'div.backdrop',
        { onmousedown: (e) => e.target === back && close(null) },
        TP.h(
          'div.dialog',
          TP.h('h3', title),
          input,
          TP.h('div.dialog-actions', TP.h('button.btn.ghost', { onclick: () => close(null) }, 'Cancelar'), TP.h('button.btn.primary', { onclick: submit }, ok))
        )
      );
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') close(null);
        e.stopPropagation();
      });
      document.getElementById('overlays').append(back);
      input.focus();
      input.select();
    });
  };

  /** Yes/no dialog. `cancel: false` leaves a single button (a notice). */
  TP.confirm = function ({ title, text, ok = 'Eliminar', cancel = 'Cancelar' }) {
    return new Promise((resolve) => {
      const close = (r) => {
        back.remove();
        resolve(r);
      };
      const back = TP.h(
        'div.backdrop',
        { onmousedown: (e) => e.target === back && close(false) },
        TP.h(
          'div.dialog',
          TP.h('h3', title),
          text && TP.h('p.dialog-text', text),
          TP.h('div.dialog-actions', cancel ? TP.h('button.btn.ghost', { onclick: () => close(false) }, cancel) : null, TP.h('button.btn.primary', { onclick: () => close(true) }, ok))
        )
      );
      document.getElementById('overlays').append(back);
    });
  };

  /**
   * Popup menu at a point. items: [{label, icon, checked, danger, disabled, onclick, items:[…]}, '-', {custom: Node}]
   */
  TP.menu = function (x, y, items, opts = {}) {
    TP.closeMenus();
    const root = document.getElementById('overlays');
    const shield = TP.h('div.menu-shield', { onmousedown: () => TP.closeMenus(), oncontextmenu: (e) => (e.preventDefault(), TP.closeMenus()) });
    root.append(shield);
    const build = (list, px, py, parent) => {
      const menu = TP.h('div.menu' + (opts.dark ? '.dark' : ''));
      for (const it of list) {
        if (it === '-') {
          menu.append(TP.h('div.menu-sep'));
          continue;
        }
        if (!it) continue;
        if (it.custom) {
          menu.append(it.custom);
          continue;
        }
        if (it.header) {
          menu.append(TP.h('div.menu-header', it.header));
          continue;
        }
        const row = TP.h(
          'div.menu-item' + (it.danger ? '.danger' : '') + (it.disabled ? '.disabled' : ''),
          it.icon ? TP.icon(it.icon, 16) : TP.h('span.ic.ic-none'),
          TP.h('span.menu-label', it.label),
          it.checked ? TP.icon('check', 15) : null,
          it.items ? TP.icon('chevron', 13) : null
        );
        if (it.items) {
          let sub;
          row.addEventListener('mouseenter', () => {
            menu.querySelectorAll('.menu-item.open').forEach((r) => r.classList.remove('open'));
            root.querySelectorAll('.menu.sub').forEach((m) => m.remove());
            const r = row.getBoundingClientRect();
            sub = build(it.items, r.right - 4, r.top - 6, menu);
            sub.classList.add('sub');
            row.classList.add('open');
          });
        } else if (!it.disabled) {
          row.addEventListener('mouseenter', () => {
            if (!parent) root.querySelectorAll('.menu.sub').forEach((m) => m.remove());
          });
          row.addEventListener('click', () => {
            if (!it.keepOpen) TP.closeMenus();
            it.onclick && it.onclick();
          });
        }
        menu.append(row);
      }
      root.append(menu);
      const r = menu.getBoundingClientRect();
      let left = px,
        top = py;
      if (left + r.width > innerWidth - 8) left = parent ? parent.getBoundingClientRect().left - r.width + 4 : innerWidth - r.width - 8;
      if (top + r.height > innerHeight - 8) top = Math.max(8, innerHeight - r.height - 8);
      menu.style.left = Math.max(8, left) + 'px';
      menu.style.top = top + 'px';
      return menu;
    };
    return build(items, x, y, null);
  };
  TP.closeMenus = () => document.querySelectorAll('#overlays .menu, #overlays .menu-shield').forEach((m) => m.remove());

  // ---------- formats ----------

  TP.FORMATS = {
    html: { label: 'HTML', exts: ['html', 'htm'], color: '#7C5CF6' },
    pdf: { label: 'PDF', exts: ['pdf'], color: '#E5484D' },
    word: { label: 'Word', exts: ['docx', 'doc', 'odt'], color: '#3B82F6' },
    texto: { label: 'Texto', exts: ['txt'], color: '#6B7280' },
    markdown: { label: 'Markdown', exts: ['md', 'markdown'], color: '#0F9D76' },
    rtf: { label: 'RTF', exts: ['rtf'], color: '#D97706' },
  };
  TP.formatOf = (ext) => Object.keys(TP.FORMATS).find((k) => TP.FORMATS[k].exts.includes(ext)) || 'texto';
})();
