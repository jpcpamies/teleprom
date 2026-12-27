// TeleProm web app · library: the home screen. Folders of scripts, texts typed or pasted
// into the app, search, format chips, categories (collapsible, reorderable), tags and the
// "completed" mark.
(function () {
  const TP = window.TP;
  const { h, icon } = TP;

  const L = (TP.library = { files: [], missing: [], blocked: [], loading: false });
  const filter = { q: '', format: 'all', view: 'all', tags: new Set(), folder: null };
  const EXAMPLE = { path: 'builtin:bienvenida.html', name: 'Bienvenida a TeleProm', ext: 'html', builtin: true, folder: '', dir: '' };
  L.EXAMPLE = EXAMPLE;
  let lastScan = 0;

  // ---------- data ----------

  L.refresh = async function (quiet) {
    // Texts added with «+» live in a folder of the app, scanned like one more folder.
    if (L.textsPath === undefined) {
      try {
        L.textsPath = ((await TP.native.call('app.info')) || {}).textsPath || null;
      } catch (e) {
        L.textsPath = null;
      }
    }
    const own = TP.state.folders.map((f) => f.path);
    const folders = L.textsPath && !own.includes(L.textsPath) ? own.concat(L.textsPath) : own;
    if (!folders.length) {
      L.files = [];
      L.missing = [];
      L.blocked = [];
      L.render();
      return;
    }
    L.loading = !quiet && own.length > 0;
    if (L.loading) L.render();
    try {
      const res = await TP.native.call('library.scan', { folders });
      L.files = withoutAdaptedOriginals(res.files || []);
      L.missing = (res.missing || []).filter((p) => own.includes(p));
      L.blocked = (res.blocked || []).filter((p) => own.includes(p));
    } catch (e) {
      console.error(e);
      TP.toast('No se han podido leer las carpetas: ' + (e.message || e));
    }
    lastScan = Date.now();
    L.loading = false;
    L.files.sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' }));
    L.render();
    probe();
  };

  // ---------- adapted versions ----------

  /**
   * A script adapted with Claude is shown once: its adapted version takes the original's place,
   * and opening the original opens that version. If the adapted file goes away, the original
   * comes back as it was.
   */
  function withoutAdaptedOriginals(files) {
    const byPath = new Map(files.map((f) => [f.path, f]));
    let linked = false;
    // 0.1.4 saved the adapted version next to its original as «Nombre - TeleProm.html».
    for (const f of files) {
      const m = /^(.*) - TeleProm(?: \d+)?$/.exec(f.name);
      if (!m || f.ext !== 'html') continue;
      const original = files.find((o) => o !== f && o.dir === f.dir && o.name === m[1]);
      if (!original) continue;
      const om = TP.state.scripts[original.path];
      if (om && om.adapted && byPath.has(om.adapted)) continue;
      TP.meta(original.path).adapted = f.path;
      TP.meta(f.path).source = original.path;
      linked = true;
    }
    if (linked) TP.saveState();
    return files.filter((f) => {
      const adapted = (TP.state.scripts[f.path] || {}).adapted;
      return !(adapted && adapted !== f.path && byPath.has(adapted));
    });
  }

  /** The adapted version of a script, when it has one in the library. */
  L.adaptedOf = function (file) {
    const adapted = !file.builtin && (TP.state.scripts[file.path] || {}).adapted;
    return (adapted && L.files.find((f) => f.path === adapted)) || null;
  };

  // Whether a script carries the musicality marks is known once it has been read. The library
  // reads the ones it does not know yet in the background (again when a file changes), so the
  // mark shows on every card, also on HTML scripts made outside the app. PDFs are left out:
  // they are slow to read and never come marked.
  let probing = false;
  async function probe() {
    if (probing) return;
    probing = true;
    let found = false,
      read = 0;
    try {
      for (const file of L.files.slice()) {
        if (file.builtin || TP.formatOf(file.ext) === 'pdf' || file.size > 4000000) continue;
        const known = TP.state.scripts[file.path];
        if (known && known.probed === file.mtime) continue;
        let marked = null;
        try {
          marked = !!TP.parseScript(await TP.native.call('script.read', { path: file.path }), file.name).marked;
        } catch (e) {
          // unreadable now: tried again next time
        }
        if (marked === null) continue;
        const meta = TP.meta(file.path);
        if (marked && !meta.marked) found = true;
        meta.marked = marked;
        meta.probed = file.mtime;
        read++;
      }
    } finally {
      probing = false;
    }
    if (read) TP.saveState();
    if (found) L.render();
  }

  L.addFolder = async function () {
    const picked = await TP.native.call('folder.pick');
    if (!picked || !picked.length) return;
    for (const path of picked) {
      if (TP.state.folders.some((f) => f.path === path)) continue;
      TP.state.folders.push({ path, name: path.split('/').filter(Boolean).pop() || path });
    }
    TP.saveState();
    await L.refresh();
  };

  function removeFolder(folder) {
    TP.state.folders = TP.state.folders.filter((f) => f.path !== folder.path);
    if (filter.folder === folder.path) filter.folder = null;
    TP.saveState();
    L.refresh();
  }

  const isOwnText = (file) => !!L.textsPath && file.folder === L.textsPath && !TP.state.folders.some((f) => f.path === L.textsPath);
  const folderName = (L.folderName = (path) => {
    const folder = TP.state.folders.find((f) => f.path === path);
    return folder ? folder.name : path === L.textsPath ? 'Mis textos' : null;
  });

  /** «+» › Nuevo texto: paste or type a script; it is kept as a text file of the app. */
  L.newText = function () {
    if (document.querySelector('#overlays .backdrop')) return;
    const title = h('input.field', { type: 'text', placeholder: 'Título (opcional)', spellcheck: false });
    const area = h('textarea.field.area', { placeholder: 'Pega o escribe aquí el texto del guion', spellcheck: false });
    const add = h('button.btn.primary', { disabled: true }, 'Añadir');
    const close = () => back.remove();
    const submit = async () => {
      const text = area.value.replace(/\r\n?/g, '\n').trim();
      if (!text) return;
      // Without a title, the first words of the text name it.
      const first = text.split('\n')[0].replace(/^[#\s]+/, '').split(/\s+/).slice(0, 8).join(' ').replace(/[.,;:!?…]+$/, '');
      add.disabled = true;
      let file;
      try {
        file = await TP.native.call('text.save', { title: title.value.trim() || first, text: text + '\n' });
      } catch (e) {
        add.disabled = false;
        TP.toast('No se ha podido guardar el texto: ' + (e.message || e));
        return;
      }
      close();
      await L.refresh(true);
      TP.prompter.show(L.files.find((f) => f.path === file.path) || file);
    };
    add.addEventListener('click', submit);
    area.addEventListener('input', () => (add.disabled = !area.value.trim()));
    const back = h(
      'div.backdrop',
      { onmousedown: (e) => e.target === back && !area.value.trim() && close() },
      h(
        'div.dialog.wide',
        h('h3', 'Nuevo texto'),
        title,
        area,
        h('div.dialog-actions', h('span.dialog-hint', 'Se guarda en «Mis textos». Después puedes adaptarlo con Claude.'), h('button.btn.ghost', { onclick: close }, 'Cancelar'), add)
      )
    );
    back.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && e.metaKey) submit();
      if (e.key === 'Enter' && e.target === title) area.focus();
      e.stopPropagation();
    });
    document.getElementById('overlays').append(back);
    area.focus();
  };

  async function trashText(file) {
    const ok = await TP.confirm({ title: 'Mover «' + file.name + '» a la papelera', text: 'Es un texto guardado en TeleProm. Lo puedes recuperar desde la papelera del Mac.', ok: 'Mover a la papelera' });
    if (!ok) return;
    try {
      await TP.native.call('text.trash', { path: file.path });
    } catch (e) {
      TP.toast('No se ha podido mover a la papelera: ' + (e.message || e));
      return;
    }
    delete TP.state.scripts[file.path];
    TP.saveState();
    L.refresh(true);
  }

  function addMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    TP.menu(r.right - 214, r.bottom + 6, [
      { label: 'Nuevo texto…', icon: 'edit', onclick: L.newText },
      { label: 'Añadir carpeta…', icon: 'folder', onclick: L.addFolder },
    ]);
  }

  /** An adaptation started, moved on or ended: the card of that script shows it. */
  L.aiChanged = function () {
    const job = TP.ai.job;
    const shown = document.querySelector('#library .card.is-busy');
    if (job && shown && shown.dataset.path === job.path) shown.querySelector('.card-sub').textContent = busyText(job);
    else if (job || shown) L.render();
  };
  const busyText = (job) => 'Adaptando con Claude' + (job.progress ? ' · ' + Math.round(job.progress * 100) + ' %' : '…');

  const metaOf = (file) => TP.state.scripts[file.path] || { category: null, tags: [], done: false };
  const allTags = () => {
    const set = new Set();
    const known = new Set(L.files.map((f) => f.path));
    for (const [path, m] of Object.entries(TP.state.scripts)) if (known.has(path)) (m.tags || []).forEach((t) => set.add(t));
    return [...set].sort((a, b) => a.localeCompare(b, 'es'));
  };
  const categoryExists = (id) => TP.state.categories.some((c) => c.id === id);
  const categoryOf = (file) => {
    const id = metaOf(file).category;
    return id && categoryExists(id) ? id : null;
  };

  function matches(file) {
    const m = metaOf(file);
    if (filter.format === 'mus') {
      if (!m.marked) return false;
    } else if (filter.format !== 'all' && TP.formatOf(file.ext) !== filter.format) return false;
    if (filter.folder && file.folder !== filter.folder) return false;
    for (const t of filter.tags) if (!(m.tags || []).includes(t)) return false;
    if (filter.q) {
      const q = TP.norm(filter.q);
      const hay = TP.norm(file.name + ' ' + (m.tags || []).join(' '));
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  // ---------- actions ----------

  async function newCategory(thenAssign) {
    const name = await TP.ask({ title: 'Nueva categoría', placeholder: 'Por ejemplo: YouTube, Academia, Clientes…', ok: 'Crear' });
    if (!name) return;
    const cat = { id: TP.uid(), name, collapsed: false };
    TP.state.categories.push(cat);
    if (thenAssign) TP.meta(thenAssign.path).category = cat.id;
    TP.saveState();
    L.render();
  }

  async function renameCategory(cat) {
    const name = await TP.ask({ title: 'Renombrar categoría', value: cat.name });
    if (!name) return;
    cat.name = name;
    TP.saveState();
    L.render();
  }

  async function deleteCategory(cat) {
    const ok = await TP.confirm({ title: 'Eliminar la categoría «' + cat.name + '»', text: 'Sus guiones no se borran: pasan a «Sin categoría».' });
    if (!ok) return;
    TP.state.categories = TP.state.categories.filter((c) => c.id !== cat.id);
    for (const m of Object.values(TP.state.scripts)) if (m.category === cat.id) m.category = null;
    if (filter.view === 'cat:' + cat.id) filter.view = 'all';
    TP.saveState();
    L.render();
  }

  function moveCategory(cat, dir) {
    const list = TP.state.categories;
    const i = list.indexOf(cat),
      j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    TP.saveState();
    L.render();
  }

  function setCategory(file, id) {
    TP.meta(file.path).category = id;
    TP.saveState();
    L.render();
  }

  function toggleDone(file) {
    const m = TP.meta(file.path);
    m.done = !m.done;
    m.doneAt = m.done ? Date.now() : null;
    TP.saveState();
    L.render();
    TP.toast(m.done ? '«' + file.name + '» marcado como completado.' : '«' + file.name + '» vuelve a pendientes.');
  }

  function toggleTag(file, tag) {
    const m = TP.meta(file.path);
    m.tags = m.tags || [];
    if (m.tags.includes(tag)) m.tags = m.tags.filter((t) => t !== tag);
    else m.tags.push(tag);
    TP.saveState();
    L.render();
  }

  async function newTag(file) {
    const name = await TP.ask({ title: 'Nueva etiqueta', placeholder: 'Por ejemplo: urgente, grabar, promo…', ok: 'Añadir' });
    if (!name) return;
    const tag = name.replace(/^#/, '').trim();
    if (tag && !(TP.meta(file.path).tags || []).includes(tag)) toggleTag(file, tag);
  }

  function scriptMenu(file, x, y) {
    const m = metaOf(file);
    const current = categoryOf(file);
    const busy = !!TP.ai.job && TP.ai.job.path === file.path;
    TP.menu(x, y, [
      { label: 'Abrir en el teleprompter', icon: 'play', onclick: () => TP.prompter.show(file) },
      busy
        ? { label: 'Cancelar la adaptación', icon: 'close', onclick: () => TP.ai.cancel() }
        : TP.ai.offers(file)
        ? { label: 'Adaptar con Claude', icon: 'spark', onclick: () => TP.ai.adapt(file) }
        : null,
      '-',
      {
        label: 'Mover a categoría',
        icon: 'folder',
        items: [
          ...TP.state.categories.map((c) => ({ label: c.name, checked: current === c.id, onclick: () => setCategory(file, c.id) })),
          TP.state.categories.length ? '-' : null,
          { label: 'Sin categoría', checked: !current, onclick: () => setCategory(file, null) },
          '-',
          { label: 'Nueva categoría…', icon: 'plus', onclick: () => newCategory(file) },
        ],
      },
      {
        label: 'Etiquetas',
        icon: 'tag',
        items: [
          ...allTags().map((t) => ({ label: t, checked: (m.tags || []).includes(t), onclick: () => toggleTag(file, t) })),
          allTags().length ? '-' : null,
          { label: 'Nueva etiqueta…', icon: 'plus', onclick: () => newTag(file) },
        ],
      },
      { label: m.done ? 'Marcar como pendiente' : 'Marcar como completado', icon: m.done ? 'circle' : 'done', onclick: () => toggleDone(file) },
      '-',
      { label: 'Mostrar en el Finder', icon: 'finder', onclick: () => TP.native.call('file.reveal', { path: file.path }) },
      isOwnText(file) && !busy ? { label: 'Mover a la papelera', icon: 'trash', danger: true, onclick: () => trashText(file) } : null,
    ]);
  }

  // ---------- pieces ----------

  function fmtDate(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString('es-ES', sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function card(file) {
    const m = metaOf(file);
    const fmt = TP.FORMATS[TP.formatOf(file.ext)];
    const folder = folderName(file.folder);
    const job = TP.ai.job && TP.ai.job.path === file.path ? TP.ai.job : null;
    const sub = [];
    if (folder) {
      const rel = file.dir.slice(file.folder.length).replace(/^\//, '');
      sub.push(rel ? folder + ' › ' + rel.split('/').join(' › ') : folder);
    }
    if (m.seconds) sub.push('≈ ' + TP.fmtTime(m.seconds) + ' min');
    if (file.mtime) sub.push(fmtDate(file.mtime));
    const el = h(
      'div.card' + (m.done ? '.is-done' : '') + (job ? '.is-busy' : ''),
      {
        draggable: true,
        title: file.path,
        'data-path': file.path,
        onclick: () => TP.prompter.show(file),
        oncontextmenu: (e) => {
          e.preventDefault();
          scriptMenu(file, e.clientX, e.clientY);
        },
        ondragstart: (e) => {
          e.dataTransfer.setData('text/teleprom-path', file.path);
          e.dataTransfer.effectAllowed = 'move';
          document.body.classList.add('dragging');
        },
        ondragend: () => document.body.classList.remove('dragging'),
      },
      h('div.fmt', { style: { '--c': fmt.color } }, file.ext.toUpperCase().slice(0, 4)),
      h(
        'div.card-body',
        // An adaptation made by 0.1.4 is called «Nombre - TeleProm»: shown by its own name.
        h('div.card-title', m.source ? file.name.replace(/ - TeleProm(?: \d+)?$/, '') : file.name),
        h('div.card-sub', job ? busyText(job) : sub.join(' · ')),
        m.marked || (m.tags || []).length
          ? h(
              'div.card-tags',
              m.marked ? h('span.muspill', { title: 'Adaptado para musicalidad: emoción por secciones, flechas de voz, pausas y palabras apoyadas' }, icon('melody', 12), 'Musicalidad') : null,
              (m.tags || []).map((t) => h('span.tagpill', t))
            )
          : null
      ),
      job
        ? h(
            'button.card-btn.stop',
            {
              title: 'Cancelar la adaptación',
              onclick: (e) => {
                e.stopPropagation();
                TP.ai.cancel();
              },
            },
            h('i.spin')
          )
        : null,
      h(
        'button.card-btn.check',
        {
          title: m.done ? 'Marcar como pendiente' : 'Marcar como completado',
          onclick: (e) => {
            e.stopPropagation();
            toggleDone(file);
          },
        },
        icon(m.done ? 'done' : 'circle', 20)
      ),
      h(
        'button.card-btn.more',
        {
          title: 'Más opciones',
          onclick: (e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect();
            scriptMenu(file, r.left - 180, r.bottom + 4);
          },
        },
        icon('dots', 18)
      )
    );
    return el;
  }

  function dropTarget(el, categoryId) {
    el.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].includes('text/teleprom-path')) return;
      e.preventDefault();
      el.classList.add('drop');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drop');
      const path = e.dataTransfer.getData('text/teleprom-path');
      const file = L.files.find((f) => f.path === path);
      if (file) setCategory(file, categoryId);
    });
    return el;
  }

  function section({ key, title, files, collapsed, onToggle, cat, empty }) {
    const head = h(
      'div.sec-head',
      { onclick: onToggle },
      h('span.chev' + (collapsed ? '' : '.open'), icon('chevron', 14)),
      h('span.sec-name', title),
      h('span.sec-count', files.length),
      cat
        ? h(
            'span.sec-tools',
            { onclick: (e) => e.stopPropagation() },
            h('button', { title: 'Subir', disabled: TP.state.categories.indexOf(cat) === 0, onclick: () => moveCategory(cat, -1) }, icon('up', 15)),
            h(
              'button',
              { title: 'Bajar', disabled: TP.state.categories.indexOf(cat) === TP.state.categories.length - 1, onclick: () => moveCategory(cat, 1) },
              icon('down', 15)
            ),
            h(
              'button',
              {
                title: 'Más opciones',
                onclick: (e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  TP.menu(r.right - 190, r.bottom + 4, [
                    { label: 'Renombrar', icon: 'edit', onclick: () => renameCategory(cat) },
                    { label: 'Subir', icon: 'up', onclick: () => moveCategory(cat, -1) },
                    { label: 'Bajar', icon: 'down', onclick: () => moveCategory(cat, 1) },
                    '-',
                    { label: 'Eliminar categoría', icon: 'trash', danger: true, onclick: () => deleteCategory(cat) },
                  ]);
                },
              },
              icon('dots', 16)
            )
          )
        : null
    );
    const el = h('section.lsec', { 'data-key': key }, head);
    if (!collapsed) el.append(files.length ? h('div.grid', files.map(card)) : h('div.sec-empty', empty || 'Vacía. Arrastra guiones aquí o usa el botón derecho › Mover a categoría.'));
    if (cat !== undefined) dropTarget(el, cat ? cat.id : null);
    return el;
  }

  function sideItem({ ic, label, count, active, onclick, oncontextmenu, cls, dim, title }) {
    return h(
      'div.side-item' + (active ? '.active' : '') + (dim ? '.dim' : '') + (cls ? '.' + cls : ''),
      { onclick, oncontextmenu, title },
      ic ? icon(ic, 17) : null,
      h('span.side-label', label),
      count !== undefined ? h('span.side-count', count) : null
    );
  }

  // ---------- render ----------

  L.render = function () {
    const root = document.getElementById('library');
    const keepFocus = document.activeElement && document.activeElement.classList.contains('search-input');
    const caret = keepFocus ? document.activeElement.selectionStart : 0;
    const scrollTop = (root.querySelector('.list') || {}).scrollTop || 0;
    const sideScroll = (root.querySelector('.side-scroll') || {}).scrollTop || 0;

    const all = L.files;
    const visible = all.filter(matches);
    const pending = visible.filter((f) => !metaOf(f).done);
    const done = visible.filter((f) => metaOf(f).done);
    const filtering = !!(filter.q || filter.format !== 'all' || filter.tags.size || filter.folder);

    // ----- sidebar -----
    const setView = (v) => {
      filter.view = v;
      L.render();
    };
    const side = h(
      'aside.side',
      h('div.side-top'),
      h('div.brand', h('img.logo', { src: 'logo.png', alt: '' }), 'TeleProm'),
      h(
        'div.side-scroll',
        sideItem({ ic: 'all', label: 'Todos los guiones', count: all.filter((f) => !metaOf(f).done).length, active: filter.view === 'all', onclick: () => setView('all') }),
        sideItem({ ic: 'done', label: 'Completados', count: all.filter((f) => metaOf(f).done).length, active: filter.view === 'done', onclick: () => setView('done') }),

        h('div.side-head', h('span', 'Categorías'), h('button', { title: 'Nueva categoría', onclick: () => newCategory() }, icon('plus', 15))),
        TP.state.categories.map((c) =>
          dropTarget(
            sideItem({
              ic: 'folder',
              label: c.name,
              count: all.filter((f) => categoryOf(f) === c.id && !metaOf(f).done).length,
              active: filter.view === 'cat:' + c.id,
              onclick: () => setView(filter.view === 'cat:' + c.id ? 'all' : 'cat:' + c.id),
              oncontextmenu: (e) => {
                e.preventDefault();
                TP.menu(e.clientX, e.clientY, [
                  { label: 'Renombrar', icon: 'edit', onclick: () => renameCategory(c) },
                  { label: 'Subir', icon: 'up', onclick: () => moveCategory(c, -1) },
                  { label: 'Bajar', icon: 'down', onclick: () => moveCategory(c, 1) },
                  '-',
                  { label: 'Eliminar categoría', icon: 'trash', danger: true, onclick: () => deleteCategory(c) },
                ]);
              },
            }),
            c.id
          )
        ),
        TP.state.categories.length ? null : h('div.side-hint', 'Crea categorías para ordenar tus guiones.'),

        allTags().length ? h('div.side-head', h('span', 'Etiquetas')) : null,
        allTags().map((t) =>
          sideItem({
            ic: 'tag',
            label: t,
            active: filter.tags.has(t),
            onclick: () => {
              filter.tags.has(t) ? filter.tags.delete(t) : filter.tags.add(t);
              L.render();
            },
          })
        ),

        h('div.side-head', h('span', 'Carpetas'), h('button', { title: 'Añadir carpeta', onclick: L.addFolder }, icon('plus', 15))),
        all.some(isOwnText)
          ? sideItem({
              ic: 'text',
              label: 'Mis textos',
              title: 'Los textos que has pegado o escrito en TeleProm',
              count: all.filter(isOwnText).length,
              active: filter.folder === L.textsPath,
              onclick: () => {
                filter.folder = filter.folder === L.textsPath ? null : L.textsPath;
                L.render();
              },
              oncontextmenu: (e) => {
                e.preventDefault();
                TP.menu(e.clientX, e.clientY, [{ label: 'Mostrar en el Finder', icon: 'finder', onclick: () => TP.native.call('file.reveal', { path: L.textsPath }) }]);
              },
            })
          : null,
        TP.state.folders.map((f) =>
          sideItem({
            ic: 'folder',
            label: f.name,
            title: f.path,
            dim: L.missing.includes(f.path),
            count: L.missing.includes(f.path) ? '—' : all.filter((x) => x.folder === f.path).length,
            active: filter.folder === f.path,
            onclick: () => {
              filter.folder = filter.folder === f.path ? null : f.path;
              L.render();
            },
            oncontextmenu: (e) => {
              e.preventDefault();
              TP.menu(e.clientX, e.clientY, [
                { label: 'Mostrar en el Finder', icon: 'finder', onclick: () => TP.native.call('file.reveal', { path: f.path }) },
                '-',
                { label: 'Quitar de TeleProm', icon: 'trash', danger: true, onclick: () => removeFolder(f) },
              ]);
            },
          })
        ),
        TP.state.folders.length ? null : h('div.side-hint', 'Añade la carpeta donde guardas los guiones.')
      ),
      h('div.side-foot', sideItem({ ic: 'gear', label: 'Ajustes', onclick: () => TP.settings.open() }))
    );

    // ----- main -----
    const search = h('input.search-input', {
      type: 'text',
      placeholder: 'Buscar guiones',
      value: filter.q,
      spellcheck: false,
      oninput: (e) => {
        filter.q = e.target.value;
        L.render();
      },
      onkeydown: (e) => {
        if (e.key === 'Escape') {
          filter.q = '';
          e.target.blur();
          L.render();
        }
      },
    });

    const title = filter.view === 'done' ? 'Completados' : filter.view.startsWith('cat:') ? (TP.state.categories.find((c) => 'cat:' + c.id === filter.view) || {}).name || 'Guiones' : 'Guiones';

    const formats = Object.keys(TP.FORMATS).filter((k) => all.some((f) => TP.formatOf(f.ext) === k));
    const chip = (id, label, n) =>
      h(
        'button.chip' + (filter.format === id ? '.on' : ''),
        {
          onclick: () => {
            filter.format = id;
            L.render();
          },
        },
        label,
        n !== undefined ? h('span.chip-n', n) : null
      );
    const chips = h(
      'div.chips',
      chip('all', 'Todos'),
      formats.map((k) => chip(k, TP.FORMATS[k].label, all.filter((f) => TP.formatOf(f.ext) === k).length)),
      all.some((f) => metaOf(f).marked) ? chip('mus', 'Musicalidad', all.filter((f) => metaOf(f).marked).length) : null,
      [...filter.tags].map((t) =>
        h(
          'button.chip.tagchip.on',
          {
            onclick: () => {
              filter.tags.delete(t);
              L.render();
            },
          },
          '#' + t,
          h('span.chip-x', '×')
        )
      ),
      filter.folder
        ? h(
            'button.chip.tagchip.on',
            {
              onclick: () => {
                filter.folder = null;
                L.render();
              },
            },
            folderName(filter.folder) || 'Carpeta',
            h('span.chip-x', '×')
          )
        : null,
      h('span.spacer'),
      h('button.btn.ghost.small', { onclick: () => newCategory() }, icon('plus', 15), 'Nueva categoría')
    );

    let body;
    if (!TP.state.folders.length && !all.length) {
      body = h(
        'div.empty',
        h('div.empty-art', icon('all', 44)),
        h('h2', 'Aún no hay guiones'),
        h('p', 'Añade la carpeta donde guardas tus guiones, o pega un texto. TeleProm lee HTML, PDF, Word, RTF, Markdown y texto.'),
        h(
          'div.empty-actions',
          h('button.btn.primary', { onclick: L.addFolder }, icon('plus', 16), 'Añadir carpeta'),
          h('button.btn.outline', { onclick: L.newText }, 'Pegar un texto'),
          h('button.btn.outline', { onclick: () => TP.prompter.show(EXAMPLE) }, 'Probar con el guion de ejemplo')
        )
      );
    } else if (L.loading) {
      body = h('div.empty', h('p', 'Leyendo carpetas…'));
    } else if (!visible.length) {
      body = h(
        'div.empty',
        h('div.empty-art', icon('search', 40)),
        h('h2', all.length ? 'Ningún guion coincide' : 'Estas carpetas no tienen guiones'),
        h('p', all.length ? 'Prueba con otra búsqueda o quita algún filtro.' : 'TeleProm lee HTML, PDF, Word, RTF, Markdown y texto.')
      );
    } else if (filter.view === 'done') {
      body = done.length ? h('div.grid', done.map(card)) : h('div.empty', h('h2', 'Nada completado todavía'), h('p', 'Marca un guion como completado con el círculo de su derecha.'));
    } else if (filter.view.startsWith('cat:')) {
      const id = filter.view.slice(4);
      const files = visible.filter((f) => categoryOf(f) === id);
      body = files.length ? h('div.grid', files.map(card)) : h('div.empty', h('h2', 'Categoría vacía'), h('p', 'Arrastra guiones aquí o usa el botón derecho › Mover a categoría.'));
      dropTarget(body, id);
    } else {
      const parts = [];
      const cats = TP.state.categories;
      for (const c of cats) {
        const files = pending.filter((f) => categoryOf(f) === c.id);
        if (!files.length && filtering) continue;
        parts.push(
          section({
            key: c.id,
            title: c.name,
            files,
            collapsed: c.collapsed && !filtering,
            cat: c,
            onToggle: () => {
              c.collapsed = !c.collapsed;
              TP.saveState();
              L.render();
            },
          })
        );
      }
      const loose = pending.filter((f) => !categoryOf(f));
      if (cats.length) {
        if (loose.length || !filtering)
          parts.push(
            section({
              key: 'none',
              title: 'Sin categoría',
              files: loose,
              collapsed: TP.state.ui.uncategorizedCollapsed && !filtering,
              cat: null,
              empty: 'Todos los guiones pendientes tienen categoría.',
              onToggle: () => {
                TP.state.ui.uncategorizedCollapsed = !TP.state.ui.uncategorizedCollapsed;
                TP.saveState();
                L.render();
              },
            })
          );
      } else if (loose.length) {
        parts.push(h('div.grid', loose.map(card)));
      }
      if (done.length)
        parts.push(
          section({
            key: 'done',
            title: 'Completados',
            files: done,
            collapsed: TP.state.ui.doneCollapsed && !filtering,
            onToggle: () => {
              TP.state.ui.doneCollapsed = !TP.state.ui.doneCollapsed;
              TP.saveState();
              L.render();
            },
          })
        );
      body = parts;
    }

    const main = h(
      'main.main',
      h(
        'header.top',
        h('h1', title),
        h('span.spacer'),
        h('label.search', icon('search', 17), search),
        h('button.btn.primary.round', { title: 'Añadir un texto o una carpeta', onclick: addMenu }, icon('plus', 18)),
        h('button.iconbtn', { title: 'Ajustes', onclick: () => TP.settings.open() }, icon('dots', 20))
      ),
      TP.state.folders.length || all.length ? chips : null,
      L.blocked.length
        ? h(
            'div.notice',
            h('span', 'macOS no deja a TeleProm leer ' + (L.blocked.length === 1 ? 'la carpeta «' + L.blocked[0].split('/').pop() + '»' : L.blocked.length + ' de tus carpetas') + '. Actívalo en «Archivos y carpetas».'),
            h('button.btn.outline.small', { onclick: () => TP.onboarding.openSettings('files') }, 'Abrir ajustes')
          )
        : null,
      h('div.list', body)
    );

    root.replaceChildren(side, main);
    root.querySelector('.list').scrollTop = scrollTop;
    root.querySelector('.side-scroll').scrollTop = sideScroll;
    if (keepFocus) {
      const input = root.querySelector('.search-input');
      input.focus();
      input.setSelectionRange(caret, caret);
    }
  };

  // ---------- events ----------

  document.addEventListener('keydown', (e) => {
    if (TP.prompter.open) return;
    if ((e.metaKey && e.key === 'f') || (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName))) {
      const input = document.querySelector('.search-input');
      if (input) {
        e.preventDefault();
        input.focus();
        input.select();
      }
    }
  });

  TP.native.on('app-active', () => {
    if (!TP.prompter.open && Date.now() - lastScan > 4000) L.refresh(true);
  });
  TP.native.on('menu', (m) => {
    if (m.action === 'add-folder') {
      if (TP.prompter.open) TP.prompter.close();
      L.addFolder();
    }
    if (m.action === 'new-text') {
      if (TP.prompter.open) TP.prompter.close();
      L.newText();
    }
    if (m.action === 'refresh' && !TP.prompter.open) L.refresh();
    if (m.action === 'settings') TP.settings.open();
  });
})();
