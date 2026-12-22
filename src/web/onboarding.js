// TeleProm web app · first-run guide and macOS permissions.
// Four short steps: welcome, microphone, speech recognition, scripts folder.
// Each permission step shows its live state, the one button that moves it forward
// (the macOS dialog the first time, System Settings afterwards) and a picture of
// exactly what to press there.
(function () {
  const TP = window.TP;
  const h = TP.h,
    icon = TP.icon;
  const O = (TP.onboarding = {});

  // System Settings opens straight on the right list.
  const LINKS = {
    mic: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
    speech: 'x-apple.systempreferences:com.apple.preference.security?Privacy_SpeechRecognition',
    files: 'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders',
  };
  const STEPS = ['welcome', 'mic', 'speech', 'folder'];
  const KIND = {
    mic: {
      title: 'Micrófono',
      pane: 'Micrófono',
      why: 'El modo Voz escucha lo que lees para que el guion avance contigo. TeleProm no graba ni guarda el audio.',
      ask: '«TeleProm» quiere acceder al micrófono.',
      allow: 'Permitir micrófono',
      ok: 'TeleProm ya puede usar el micrófono.',
    },
    speech: {
      title: 'Reconocimiento de voz',
      pane: 'Reconocimiento de voz',
      why: 'Convierte tu voz en texto para saber por qué palabra vas. Lo hace el reconocimiento de voz de Apple: en tu Mac cuando el idioma lo permite y, si no, en los servidores de Apple.',
      ask: '«TeleProm» quiere acceder al reconocimiento de voz.',
      allow: 'Permitir reconocimiento de voz',
      ok: 'TeleProm ya puede reconocer tu voz.',
    },
  };
  const STATE_LABEL = { granted: 'Concedido', denied: 'Desactivado', undetermined: 'Pendiente', restricted: 'Bloqueado por el Mac' };

  let back = null,
    win = null, // the window: made once, so its entrance does not replay on every step
    step = 0,
    perms = { mic: 'undetermined', speech: 'undetermined' },
    osMajor = 13,
    timer = null,
    asking = false;

  // macOS 13 renamed System Preferences and turned its checkboxes into switches.
  const modern = () => osMajor >= 13;
  const settingsName = () => (modern() ? 'Ajustes del Sistema' : 'Preferencias del Sistema');
  const allowWord = () => (modern() ? 'Permitir' : 'OK');

  O.status = async function () {
    try {
      const res = await TP.native.call('permissions.status');
      if (res && res.mic) O.known = perms = res;
    } catch (e) {
      console.error(e);
    }
    return perms;
  };
  O.openSettings = (which) => TP.native.call('url.open', { url: LINKS[which] });
  O.label = (state) => STATE_LABEL[state] || STATE_LABEL.undetermined;

  /** Open the guide, optionally on one step: 'mic' | 'speech' | 'folder'. */
  O.open = async function (start) {
    step = Math.max(0, STEPS.indexOf(start || 'welcome'));
    if (!back) {
      back = h('div.backdrop.ob-back');
      document.getElementById('overlays').append(back);
      timer = setInterval(refresh, 1500);
    }
    draw();
    try {
      const info = await TP.native.call('app.info');
      if (info && info.osMajor) osMajor = info.osMajor;
    } catch (e) {
      console.error(e);
    }
    await O.status();
    draw();
  };

  O.close = function () {
    if (!back) return;
    clearInterval(timer);
    back.remove();
    back = null;
    if (!TP.state.ui.onboarded) {
      TP.state.ui.onboarded = true;
      TP.saveState();
    }
  };

  // Coming back from System Settings must show the new state without pressing anything.
  async function refresh() {
    if (!back || asking) return;
    const before = perms.mic + perms.speech;
    await O.status();
    if (back && perms.mic + perms.speech !== before) draw();
  }
  TP.native.on('app-active', refresh);

  async function request(kind) {
    asking = true;
    draw();
    try {
      const res = await TP.native.call('permissions.request', { kind });
      if (res && res.mic) O.known = perms = res;
    } catch (e) {
      console.error(e);
    }
    asking = false;
    if (back) draw();
  }

  const go = (delta) => {
    step = TP.clamp(step + delta, 0, STEPS.length - 1);
    draw();
  };

  // ---------- pictures ----------

  const appIcon = (size) => h('img.ob-app', { src: 'icon.png', width: size, height: size, alt: '' });
  const ring = () => h('span.ob-ring');

  /** The dialog macOS shows the first time, with the button to press marked. */
  function alertArt(kind) {
    return h(
      'div.ob-alert',
      appIcon(46),
      h('div.ob-alert-t', KIND[kind].ask),
      h('div.ob-alert-s', 'TeleProm lo usa para seguir tu voz.'),
      h('div.ob-alert-b', h('span.ob-ab', 'No permitir'), h('span.ob-ab.hot', allowWord(), ring()))
    );
  }

  /** The list in System Settings, with TeleProm's own switch marked. */
  function settingsArt(kind, on) {
    const control = (state, hot) =>
      modern()
        ? h('span.ob-sw' + (state ? '.on' : '') + (hot ? '.demo' : ''), h('i'), hot ? ring() : null)
        : h('span.ob-ck' + (state ? '.on' : '') + (hot ? '.demo' : ''), hot ? ring() : null);
    const other = (width, state) => h('div.ob-row', modern() ? null : control(state), h('span.ob-ph-ic'), h('span.ob-ph', { style: { width: width + 'px' } }), modern() ? control(state) : null);
    const mine = h('div.ob-row.hot', modern() ? null : control(on, !on), appIcon(22), h('span.ob-name', 'TeleProm'), modern() ? control(on, !on) : null);
    return h(
      'div.ob-win',
      h('div.ob-win-bar', h('i'), h('i'), h('i'), h('span', modern() ? 'Privacidad y seguridad' : 'Seguridad y privacidad')),
      h('div.ob-win-h', h('b', '‹'), KIND[kind].pane),
      h('div.ob-list', other(74, true), mine, other(96, false))
    );
  }

  function doneArt(text) {
    return h('div.ob-ok', h('span.ob-ok-c', icon('check', 34)), h('div', text));
  }

  function welcomeArt() {
    const line = (cls, ...text) => h('div.ob-ln' + cls, text);
    return h(
      'div.ob-hello',
      appIcon(92),
      h('div.ob-lines', line('.past', 'Hola.'), line('.now', h('span', 'Esto es '), h('b', 'TeleProm.')), line('', 'Un teleprompter'), line('', 'que funciona como un karaoke.'))
    );
  }

  function folderArt() {
    const row = (cls, name, width) => h('div.ob-row' + cls, h('span.ob-fold', icon('folder', 18)), name ? h('span.ob-name', name) : h('span.ob-ph', { style: { width: width + 'px' } }), cls ? h('span.ob-pick', 'Añadir', ring()) : null);
    return h('div.ob-win', h('div.ob-win-bar', h('i'), h('i'), h('i'), h('span', 'Elige la carpeta')), h('div.ob-list.tall', row('', null, 92), row('.hot', 'Guiones'), row('', null, 70), row('', null, 110)));
  }

  // ---------- steps ----------

  const btn = (cls, label, onclick, ic) => h('button.btn.' + cls, { onclick, disabled: asking && cls === 'primary' }, ic ? icon(ic, 16) : null, label);
  const pill = (state) => h('span.ob-pill.' + state, h('i'), O.label(state));
  const how = (items) => h('ol.ob-how', items.map((t) => h('li', t)));

  function permissionStep(kind) {
    const K = KIND[kind];
    const state = perms[kind] || 'undetermined';
    const next = btn(state === 'granted' ? 'primary' : 'ghost', state === 'granted' ? 'Continuar' : 'Ahora no', () => go(1));
    let body, actions, art;
    if (state === 'granted') {
      body = [h('p.ob-text', K.ok)];
      actions = [next];
      art = doneArt('Concedido');
    } else if (state === 'undetermined') {
      body = [h('p.ob-text', K.why), how(['Pulsa «' + K.allow + '».', 'macOS mostrará un aviso: pulsa «' + allowWord() + '».'])];
      actions = [btn('primary', asking ? 'Responde al aviso de macOS…' : K.allow, () => request(kind)), next];
      art = alertArt(kind);
    } else if (state === 'restricted') {
      body = [h('p.ob-text', K.why), h('p.ob-text', 'Este Mac no deja cambiar el permiso: lo gestiona un perfil de empresa o el control parental. Karaoke y velocidad fija funcionan igual.')];
      actions = [next];
      art = settingsArt(kind, false);
    } else {
      body = [
        h('p.ob-text', K.why),
        how([
          'Pulsa «Abrir ajustes»: se abre directamente la lista «' + K.pane + '» de ' + settingsName() + '.',
          modern() ? 'Activa el interruptor de TeleProm.' : 'Marca la casilla de TeleProm.',
          'Vuelve a esta ventana: se actualiza sola.',
        ]),
      ];
      actions = [btn('primary', 'Abrir ajustes', () => O.openSettings(kind), 'finder'), next];
      art = settingsArt(kind, false);
    }
    return { title: K.title, state, body, actions, art };
  }

  function welcomeStep() {
    return {
      title: 'Te damos la bienvenida a TeleProm',
      body: [
        h('p.ob-text', 'Un teleprompter que funciona como un karaoke. Antes de empezar, un minuto para dejarlo listo: dos permisos de macOS y tu carpeta de guiones.'),
        h(
          'ul.ob-modes',
          h('li', icon('mic', 17), h('div', h('b', 'Voz'), ' · el texto avanza cuando lo dices. Necesita los dos permisos.')),
          h('li', icon('karaoke', 17), h('div', h('b', 'Karaoke y velocidad fija'), ' · no necesitan ningún permiso.'))
        ),
      ],
      actions: [btn('primary', 'Empezar', () => go(1)), btn('ghost', 'Ahora no', O.close)],
      art: welcomeArt(),
    };
  }

  function folderStep() {
    const n = TP.state.folders.length;
    const blocked = (TP.library.blocked || []).length;
    const pick = async () => {
      await TP.library.addFolder();
      if (back) draw();
    };
    return {
      title: 'Tu carpeta de guiones',
      body: [
        h('p.ob-text', 'Elige la carpeta donde guardas los guiones. TeleProm los lee; nunca los modifica ni los mueve. Puedes añadir más carpetas después.'),
        n ? h('p.ob-text', h('span.ob-pill.granted', h('i'), n === 1 ? '1 carpeta añadida' : n + ' carpetas añadidas')) : null,
        blocked
          ? h('p.ob-text.warn', 'macOS no deja leer alguna de tus carpetas. Pulsa «Abrir ajustes» y activa TeleProm en «Archivos y carpetas».')
          : h('p.ob-note', 'Si macOS pregunta si TeleProm puede acceder a Documentos, Escritorio o Descargas, pulsa «' + allowWord() + '».'),
      ],
      actions: [
        n ? btn('primary', 'Empezar a usar TeleProm', O.close) : btn('primary', 'Elegir carpeta', pick, 'folder'),
        blocked ? btn('outline', 'Abrir ajustes', () => O.openSettings('files'), 'finder') : n ? btn('ghost', 'Añadir otra', pick) : btn('ghost', 'Ahora no', O.close),
      ],
      art: n && !blocked ? doneArt(n === 1 ? 'Carpeta añadida' : 'Carpetas añadidas') : folderArt(),
    };
  }

  function draw() {
    if (!back) return;
    const id = STEPS[step];
    const s = id === 'welcome' ? welcomeStep() : id === 'folder' ? folderStep() : permissionStep(id);
    if (!win || win.parentNode !== back) back.append((win = h('div.ob')));
    win.replaceChildren(
      h(
        'div.ob-main',
        h('div.ob-step', 'Paso ' + (step + 1) + ' de ' + STEPS.length, s.state ? pill(s.state) : null),
        h('h2', s.title),
        h('div.ob-body', s.body),
        h('div.ob-actions', s.actions),
        h(
          'div.ob-foot',
          step > 0 ? h('button.ob-prev', { onclick: () => go(-1) }, icon('back', 15), 'Atrás') : h('span'),
          h('div.ob-dots', STEPS.map((_, i) => h('i' + (i === step ? '.on' : ''))))
        )
      ),
      h('div.ob-art', s.art),
      h('button.iconbtn.ob-x', { title: 'Cerrar', onclick: O.close }, icon('close', 18))
    );
  }

  document.addEventListener('keydown', (e) => {
    if (back && e.key === 'Escape') {
      e.stopPropagation();
      O.close();
    }
  }, true);
})();
