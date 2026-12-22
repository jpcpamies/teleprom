// TeleProm web app · settings window (the three dots): defaults of the prompter,
// voice and metronome, folders, Claude, skills to write scripts, and about.
(function () {
  const TP = window.TP;
  const { h, icon } = TP;

  const St = (TP.settings = {});
  let tab = 'prompter';
  let back = null;
  let pane = null; // the right side of the window
  let tabButtons = [];
  let shown = null; // the section the pane has now
  let skills = null;
  let info = null;
  let claude = null; // {installed, loggedIn, plan} once checked
  let checking = false;
  let stale = false; // checked again when the section is next shown
  const logo = h('img', { src: 'icon.png', alt: '' }); // one element, so it is decoded once

  const TABS = [
    { id: 'prompter', label: 'Teleprompter', icon: 'karaoke' },
    { id: 'voice', label: 'Voz y metrónomo', icon: 'mic' },
    { id: 'folders', label: 'Carpetas', icon: 'folder' },
    { id: 'claude', label: 'Claude', icon: 'spark' },
    { id: 'skills', label: 'Skills', icon: 'download' },
    { id: 'about', label: 'Acerca de', icon: 'circle' },
  ];

  function set(key, value) {
    TP.state.settings[key] = value;
    delete TP.session[key]; // a default set here wins over what was changed live
    TP.saveState();
    TP.prompter.settingsChanged();
  }

  function change(key, value) {
    set(key, value);
    draw();
  }

  // ---------- controls ----------

  const row = (label, hint, control) => h('div.set-row', h('div.set-text', h('div.set-label', label), hint ? h('div.set-hint', hint) : null), h('div.set-control', control));

  const seg = (key, items) =>
    h(
      'div.seg',
      items.map((it) => h('button' + (TP.state.settings[key] === it.id ? '.on' : ''), { onclick: () => change(key, it.id) }, it.icon ? icon(it.icon, 15) : null, it.label))
    );

  const toggle = (key) => h('button.switch' + (TP.state.settings[key] ? '.on' : ''), {
      role: 'switch',
      // Changed in place, so the knob slides.
      onclick: (e) => {
        set(key, !TP.state.settings[key]);
        e.currentTarget.classList.toggle('on', !!TP.state.settings[key]);
      },
    }, h('i'));

  const slider = (key, { min, max, step, fmt }) => {
    const value = h('span.set-value', fmt(TP.state.settings[key]));
    const input = h('input.range', {
      type: 'range',
      min,
      max,
      step,
      value: TP.state.settings[key],
      oninput: (e) => {
        const v = Number(e.target.value);
        TP.state.settings[key] = v;
        delete TP.session[key];
        value.textContent = fmt(v);
        e.target.style.setProperty('--fill', ((v - min) / (max - min)) * 100 + '%');
        TP.saveState();
        TP.prompter.settingsChanged();
      },
    });
    input.style.setProperty('--fill', ((TP.state.settings[key] - min) / (max - min)) * 100 + '%');
    return h('div.set-slider', input, value);
  };

  const select = (key, options) =>
    h(
      'select.select',
      { onchange: (e) => change(key, isNaN(Number(e.target.value)) || e.target.value === '' ? e.target.value : Number(e.target.value)) },
      options.map((o) => h('option', { value: o.id, selected: String(TP.state.settings[key]) === String(o.id) }, o.label))
    );

  // ---------- tabs ----------

  function prompterTab() {
    const s = TP.state.settings;
    return [
      h('h2', 'Teleprompter'),
      h('p.set-intro', 'Así se abre cada guion. Dentro del teleprompter puedes cambiarlo todo en vivo desde la barra inferior, sin tocar estos valores.'),
      h('h4', 'Movimiento'),
      row('Qué mueve el texto', 'Voz: avanza cuando hablas. Karaoke: la app te marca el ritmo. Fija: avanza solo, a velocidad constante.', seg('mode', TP.MODES)),
      row('Marcar las palabras al leer', 'Las palabras cambian de color conforme las pronuncias (voz) o conforme toca decirlas (karaoke).', toggle('highlight')),
      row('Ritmo del karaoke', 'Palabras por minuto. En modo voz es el ritmo objetivo: la app te avisa si corres.', slider('ppm', { min: 60, max: 260, step: 1, fmt: (v) => v + ' ppm' })),
      row('Velocidad fija', 'Líneas por minuto cuando el texto avanza solo.', slider('lpm', { min: 1, max: 120, step: 0.1, fmt: (v) => v.toFixed(1).replace('.', ',') + ' líneas/min' })),
      row('Cuenta atrás al empezar', null, select('countdown', [{ id: 0, label: 'Sin cuenta atrás' }, { id: 3, label: '3 segundos' }, { id: 5, label: '5 segundos' }, { id: 10, label: '10 segundos' }])),
      h('h4', 'Aspecto'),
      row(
        'Color',
        'Tres modos pensados para leer a distancia.',
        h(
          'div.theme-cards',
          TP.THEMES.map((t) =>
            h(
              'button.theme-card' + (s.theme === t.id ? '.on' : ''),
              { onclick: () => change('theme', t.id) },
              h('span.theme-sample', { 'data-theme': t.id }, h('b', 'Aa'), h('i', '▲'), h('u', '▼')),
              h('span', t.label)
            )
          )
        )
      ),
      row('Línea de lectura', 'A qué altura de la pantalla pasa el texto que toca leer.', seg('linePos', [{ id: 'top', label: 'Arriba', icon: 'lineTop' }, { id: 'middle', label: 'En medio', icon: 'lineMid' }, { id: 'bottom', label: 'Abajo', icon: 'lineBot' }])),
      row('Alineación', 'Dónde queda el texto cuando no ocupa todo el ancho.', seg('align', [{ id: 'left', label: 'Izquierda', icon: 'alignLeft' }, { id: 'center', label: 'Centro', icon: 'alignCenter' }, { id: 'right', label: 'Derecha', icon: 'alignRight' }])),
      row('Tamaño del texto', 'Al 100 % la línea más larga ocupa todo el ancho. Los saltos de línea del guion no cambian.', slider('zoom', { min: 20, max: 100, step: 5, fmt: (v) => v + ' %' })),
      row('Flechas, pausas y emociones', 'Muestra las marcas de musicalidad del guion.', toggle('marks')),
      row('Melodía', 'Las palabras suben y bajan dentro de la línea, como la voz. Apagado: líneas rectas, con sus flechas y pausas.', toggle('melody')),
      row('Espejo', 'Voltea el texto para leerlo reflejado en el cristal del teleprompter.', toggle('mirror')),
      h('div.set-foot', h('button.btn.outline.small', { onclick: () => {
        TP.state.settings = { ...TP.DEFAULT_SETTINGS, locale: s.locale };
        TP.session = {};
        TP.saveState();
        TP.prompter.settingsChanged();
        draw();
      } }, 'Restablecer los valores de fábrica')),
    ];
  }

  /** Both permissions with their live state, and the guide that walks through them. */
  function permissions() {
    const pill = (name) => h('span.ob-pill', { title: name }, h('i'), '…');
    const mic = pill('Micrófono'),
      speech = pill('Reconocimiento de voz');
    const paint = (p) => {
      for (const [el, name, state] of [[mic, 'Micrófono', p.mic], [speech, 'Voz', p.speech]]) {
        el.className = 'ob-pill ' + state;
        el.lastChild.textContent = name + ': ' + TP.onboarding.label(state).toLowerCase();
      }
    };
    if (TP.onboarding.known) paint(TP.onboarding.known);
    TP.onboarding.status().then(paint);
    return h('div.perm-box', mic, speech, h('button.btn.outline.small', { onclick: () => { TP.settings.close(); TP.onboarding.open('mic'); } }, 'Revisar'));
  }

  function voiceTab() {
    return [
      h('h2', 'Voz y metrónomo'),
      h('h4', 'Voz'),
      row('Idioma en el que lees', 'El reconocimiento de voz necesita saber en qué idioma está el guion.', select('locale', [
        { id: 'es-ES', label: 'Español' },
        { id: 'ca-ES', label: 'Català' },
        { id: 'en-US', label: 'English' },
        { id: 'fr-FR', label: 'Français' },
        { id: 'pt-PT', label: 'Português' },
        { id: 'it-IT', label: 'Italiano' },
        { id: 'de-DE', label: 'Deutsch' },
      ])),
      row('Permisos de macOS', 'Los necesita el modo Voz.', permissions()),
      h('p.set-note', 'Si improvisas, el texto espera; cuando vuelves al guion, te encuentra y sigue.'),
      h('h4', 'Metrónomo'),
      row('Metrónomo visual', 'Un pulso en la esquina inferior derecha para no dispararte al hablar.', toggle('metronome')),
      row('Pulsos por minuto', null, slider('bpm', { min: 30, max: 180, step: 1, fmt: (v) => v + ' bpm' })),
      row('Sonido', 'Un clic en cada pulso. Úsalo para ensayar, no para grabar.', toggle('metroSound')),
    ];
  }

  function foldersTab() {
    return [
      h('h2', 'Carpetas'),
      h('p.set-intro', 'TeleProm muestra los guiones de estas carpetas y de sus subcarpetas. No mueve ni modifica ningún archivo: las categorías, las etiquetas y los completados se guardan aparte. Los textos que pegas con «+» se guardan en «Mis textos», dentro de la app.'),
      TP.state.folders.length
        ? h(
            'div.folder-list',
            TP.state.folders.map((f) =>
              h(
                'div.folder-row',
                icon('folder', 18),
                h('div.folder-text', h('div.folder-name', f.name), h('div.folder-path', f.path)),
                h('button.iconbtn', { title: 'Mostrar en el Finder', onclick: () => TP.native.call('file.reveal', { path: f.path }) }, icon('finder', 17)),
                h(
                  'button.iconbtn',
                  {
                    title: 'Quitar de TeleProm',
                    onclick: () => {
                      TP.state.folders = TP.state.folders.filter((x) => x.path !== f.path);
                      TP.saveState();
                      TP.library.refresh();
                      draw();
                    },
                  },
                  icon('trash', 17)
                )
              )
            )
          )
        : h('p.set-note', 'Todavía no has añadido ninguna carpeta.'),
      h(
        'div.set-foot',
        h(
          'button.btn.primary',
          {
            onclick: async () => {
              await TP.library.addFolder();
              draw();
            },
          },
          icon('plus', 16),
          'Añadir carpeta'
        )
      ),
    ];
  }

  function checkClaude() {
    if (checking) return;
    checking = true;
    // What is known stays on screen; it is drawn again only if it has changed.
    TP.ai.status().then((s) => {
      const same = JSON.stringify(s) === JSON.stringify(claude);
      checking = false;
      stale = false;
      claude = s;
      if (tab === 'claude' && !same) draw();
    });
  }

  function recheckClaude() {
    claude = null;
    checkClaude();
    draw();
  }

  function claudeTab() {
    if (!claude || stale) checkClaude();
    const pill = (cls, text) => h('span.ob-pill' + (cls ? '.' + cls : ''), h('i'), text);
    let state, action;
    if (!claude) {
      state = pill('', 'Comprobando…');
    } else if (!claude.installed) {
      state = pill('denied', 'Claude Code no está instalado');
      action = h('button.btn.primary.small', { onclick: () => TP.native.call('url.open', { url: 'https://claude.com/claude-code' }) }, 'Cómo instalarlo');
    } else if (claude.loggedIn === false) {
      state = pill('denied', 'Sin sesión');
      action = h('button.btn.primary.small', { onclick: async () => { await TP.ai.login(); recheckClaude(); } }, 'Iniciar sesión');
    } else {
      const plan = claude.plan ? ' · plan ' + claude.plan.charAt(0).toUpperCase() + claude.plan.slice(1) : '';
      state = pill('granted', 'Conectado' + plan);
    }
    return [
      h('h2', 'Claude'),
      h(
        'p.set-intro',
        'Claude adapta un guion sin marcas de un toque: decide la emoción de cada sección, dónde sube y baja la voz, las pausas y las palabras que se apoyan, sin cambiar ni una palabra. La versión adaptada se guarda como un archivo nuevo en la carpeta «Adaptados con Claude», dentro de tu carpeta de guiones; el original no se toca. Desde entonces, la biblioteca muestra solo la versión adaptada, con la marca «Musicalidad».'
      ),
      row('Conexión', 'TeleProm usa el Claude Code de este Mac, con tu cuenta de Claude.', h('div.perm-box', state, action || h('button.btn.outline.small', { disabled: !claude, onclick: recheckClaude }, 'Comprobar'))),
      h('p.set-note', 'Cómo se usa: abre un guion sin marcas y pulsa «Adaptar», o en la biblioteca usa el botón derecho › Adaptar con Claude. Para adaptar un texto suelto, añádelo antes con el botón «+».'),
      h('p.set-note', 'TeleProm no pide ni guarda tu contraseña: la sesión la guarda Claude Code y el consumo cuenta en tu plan de Claude. A Claude solo se le envía el texto del guion que adaptas.'),
    ];
  }

  function loadSkills() {
    if (skills) return;
    TP.native.call('skills.list').then((list) => {
      skills = list || [];
      if (tab === 'skills') draw();
    });
  }

  function loadInfo() {
    if (info) return;
    TP.native.call('app.info').then((i) => {
      info = i || {};
      if (tab === 'about') draw();
    });
  }

  function skillsTab() {
    return [
      h('h2', 'Skills para crear guiones'),
      h(
        'p.set-intro',
        'Un skill es un archivo de instrucciones para tu asistente de IA (Claude y otros). Con él, el asistente convierte cualquier texto en un guion con musicalidad listo para TeleProm, sin cambiar ni una palabra.'
      ),
      (skills || []).map((s) =>
        h(
          'div.skill',
          h('div.skill-head', h('div.fmt', { style: { '--c': '#7C5CF6' } }, 'SKILL'), h('div', h('div.skill-name', s.name), h('div.skill-files', (s.files || []).join(' · ')))),
          h('p.skill-desc', s.description),
          h(
            'div.skill-actions',
            h(
              'button.btn.primary.small',
              {
                onclick: async () => {
                  try {
                    const path = await TP.native.call('skills.save', { id: s.id });
                    if (path) TP.toast('Skill guardado en ' + path);
                  } catch (e) {
                    TP.toast('No se ha podido guardar: ' + (e.message || e));
                  }
                },
              },
              icon('download', 15),
              'Descargar…'
            ),
            h(
              'button.btn.outline.small',
              {
                onclick: async () => {
                  try {
                    await TP.copy(s.content);
                    TP.toast('Instrucciones copiadas. Pégalas en tu asistente.');
                  } catch (e) {
                    TP.toast('No se ha podido copiar.');
                  }
                },
              },
              'Copiar instrucciones'
            )
          )
        )
      ),
      h('p.set-note', 'Cómo usarlo: descarga la carpeta del skill y añádela a los skills de tu asistente (en Claude: Ajustes › Capacidades › Skills, o la carpeta ~/.claude/skills). Después dile «ponle musicalidad a este guion» y guarda el HTML que te devuelva en una de tus carpetas de guiones.'),
    ];
  }

  function aboutTab() {
    const keys = [
      ['Espacio', 'Reproducir o pausar'],
      ['↑ ↓', 'Más rápido o más lento (con ⇧, de diez en diez)'],
      ['← →', 'Línea anterior o siguiente'],
      ['+ −', 'Texto más grande o más pequeño'],
      ['1 2 3', 'Voz, karaoke, velocidad fija'],
      ['H', 'Marcar o no las palabras'],
      ['M', 'Espejo'],
      ['F', 'Pantalla completa'],
      ['R', 'Volver al principio'],
      ['Esc', 'Volver a la biblioteca'],
    ];
    return [
      h(
        'div.about',
        logo,
        h('div.about-name', h('h2', 'TeleProm'), h('div.set-hint', 'Versión ' + ((info && info.version) || '…'))),
        // The native updater answers with its own window: a newer version to install, or that this one is the latest.
        h('button.btn.outline.small', { onclick: () => TP.native.call('updates.check') }, 'Buscar actualizaciones…')
      ),
      h('p.set-intro', 'Un teleprompter que funciona como un karaoke: el guion es una partitura (la voz sube, baja, se apoya y respira) y el texto avanza con tu voz, a un ritmo marcado o solo.'),
      h('p.set-note', 'Idea de Jordi Querol y Jordi Pàmies. La técnica de musicalidad de los guiones es de Jordi Querol.'),
      h('h4', 'Atajos en el teleprompter'),
      h('div.keys', keys.map(([k, d]) => h('div.key-row', h('kbd', k), h('span', d)))),
      h('h4', 'Tus datos'),
      h('p.set-note', 'Carpetas, categorías, etiquetas, completados y ajustes se guardan en un único archivo de tu Mac:'),
      h('div.path-row', h('code', (info && info.statePath) || '…'), info && info.statePath ? h('button.btn.outline.small', { onclick: () => TP.native.call('file.reveal', { path: info.statePath }) }, 'Mostrar') : null),
    ];
  }

  // ---------- window ----------

  function draw() {
    if (!back) return;
    const body = { prompter: prompterTab, voice: voiceTab, folders: foldersTab, claude: claudeTab, skills: skillsTab, about: aboutTab }[tab]();
    // The window stays; only the content of the pane changes. Building it again would replay
    // its entrance (from transparent) on every click, and show what is behind for an instant.
    if (!pane) {
      pane = h('div.set-pane');
      tabButtons = TABS.map((t) => h('button.set-tab', { onclick: () => show(t.id) }, icon(t.icon, 17), t.label));
      back.append(h('div.settings', h('nav.set-nav', h('button.iconbtn.set-close', { onclick: St.close, title: 'Cerrar' }, icon('close', 18)), tabButtons), pane));
    }
    TABS.forEach((t, i) => tabButtons[i].classList.toggle('on', t.id === tab));
    const scroll = shown === tab ? pane.scrollTop : 0;
    pane.replaceChildren(...body.flat().filter(Boolean));
    pane.scrollTop = scroll;
    shown = tab;
  }

  function show(id) {
    if (id === tab) return;
    tab = id;
    draw();
  }

  St.open = function (which) {
    if (which) tab = which;
    if (back) return draw();
    back = h('div.backdrop.settings-back', { onmousedown: (e) => e.target === back && St.close() });
    document.getElementById('overlays').append(back);
    // Asked for now, so each section is complete the first time it is shown.
    loadSkills();
    loadInfo();
    TP.onboarding.status();
    draw();
  };

  St.close = function () {
    if (back) back.remove();
    back = pane = shown = null;
    stale = true;
    if (!TP.prompter.open) TP.library.render();
  };

  TP.native.on('app-active', () => {
    if (back && tab === 'claude' && claude) checkClaude();
  });

  document.addEventListener(
    'keydown',
    (e) => {
      if (back && e.key === 'Escape' && !document.querySelector('#overlays .dialog')) {
        e.stopPropagation();
        St.close();
      }
    },
    true
  );
})();
