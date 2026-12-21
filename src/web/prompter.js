// TeleProm web app · prompter: draws the script and moves it.
//
// Three things can move the text (S.mode):
//   voice    the text follows what the microphone hears
//   karaoke  the app sets the pace: a sweep runs through the words at S.ppm words per minute,
//            slower or faster according to the emotion of each section and its pauses
//   fixed    plain scroll at S.lpm lines per minute, nothing is marked
// S.highlight marks the words as they are read (voice and karaoke).
(function () {
  const TP = window.TP;
  const { h, icon, clamp } = TP;

  const LINE_POS = { top: 0.22, middle: 0.45, bottom: 0.7 };
  const ALIGN = { left: 0, center: 0.5, right: 1 };
  const THEMES = [
    { id: 'contraste', label: 'Alto contraste', bg: '#000000', fg: '#FFFFFF' },
    { id: 'pastel', label: 'Pastel', bg: '#D8D1F5', fg: '#3A2F8F' },
    { id: 'papel', label: 'Papel', bg: '#FBF8F2', fg: '#17161A' },
  ];
  TP.THEMES = THEMES;
  const MODES = [
    { id: 'voice', label: 'Voz', icon: 'mic', hint: 'El texto avanza cuando hablas' },
    { id: 'karaoke', label: 'Karaoke', icon: 'karaoke', hint: 'La app te marca el ritmo' },
    { id: 'fixed', label: 'Fija', icon: 'speed', hint: 'Avanza solo a velocidad constante' },
  ];
  TP.MODES = MODES;

  TP.session = {}; // live changes made in the dock; they last until the app closes

  const P = (TP.prompter = { open: false });
  let S = {}; // live settings
  let root, stage, content, guide, dock, topBar, meter, metroEl, countEl, progressEl, aiBtn;
  let model, words, spoken, lines;
  let playing = false,
    counting = false,
    raf = 0,
    lastFrame = 0;
  let ptr = 0, // words already read
    frac = 0, // progress inside the current word (karaoke)
    clock = 0, // karaoke time, seconds
    total = 0, // karaoke duration, seconds
    elapsed = 0,
    displayY = 0,
    fixedY = 0,
    hlCount = 0,
    curEl = null,
    nowLine = -1;
  let wheelUntil = 0;
  let listening = false,
    micLevel = 0,
    stamps = [],
    measured = 0;
  let nextBeat = 0,
    audio = null;
  let hideTimer = 0,
    cursorTimer = 0,
    scriptPath = null,
    scriptFile = null;

  // ---------- open / close ----------

  P.show = async function (file) {
    // A script adapted with Claude opens in its adapted version.
    file = (TP.library.adaptedOf && TP.library.adaptedOf(file)) || file;
    let raw;
    try {
      raw = await TP.native.call('script.read', { path: file.path });
    } catch (e) {
      TP.toast('No se puede abrir «' + file.name + '»: ' + (e.message || e));
      return;
    }
    model = TP.parseScript(raw, file.name);
    if (!model.wordCount) {
      TP.toast('«' + file.name + '» no tiene texto que leer.');
      return;
    }
    // Opened over another script (the adapted version replaces the plain one): stop that one first.
    if (P.open) {
      pause();
      cancelAnimationFrame(raf);
    }
    scriptPath = file.path;
    scriptFile = file;
    S = { ...TP.state.settings, ...TP.session };
    P.open = true;
    holdUpdates(true);
    build(file);
    document.getElementById('library').classList.add('hidden');
    root.classList.remove('hidden');
    layout();
    buildTimeline();
    reset();
    if (!file.builtin) {
      const meta = TP.meta(file.path);
      meta.words = model.wordCount;
      meta.seconds = Math.round(total);
      meta.marked = !!model.marked; // the library offers to adapt the ones that are not
      if (file.mtime) meta.probed = file.mtime;
      meta.opened = Date.now();
      TP.saveState();
    }
    showChrome(true);
    lastFrame = performance.now();
    raf = requestAnimationFrame(frame);
  };

  // A new version found while a script is on screen must not cover it: the shell
  // keeps the notice until the script is closed.
  function holdUpdates(on) {
    Promise.resolve(TP.native.call('updates.hold', { on })).catch(() => {});
  }

  P.close = function () {
    if (!P.open) return;
    pause();
    cancelAnimationFrame(raf);
    P.open = false;
    holdUpdates(false);
    root.classList.add('hidden');
    root.replaceChildren();
    document.getElementById('library').classList.remove('hidden');
    TP.library && TP.library.render();
  };

  /** The script on screen, and whether it is being read right now. */
  P.path = () => (P.open ? scriptPath : null);
  P.busy = () => playing || counting;

  /** The «Adaptar» button follows the adaptation: idle, or working with its progress. */
  P.aiChanged = function () {
    if (!P.open || !aiBtn) return;
    const job = TP.ai.job && TP.ai.job.path === scriptPath ? TP.ai.job : null;
    aiBtn.classList.toggle('busy', !!job);
    aiBtn.title = job ? 'Cancelar la adaptación' : 'Claude marca la emoción de cada sección, dónde sube y baja la voz, las pausas y las palabras que se apoyan. El original no se toca.';
    aiBtn.replaceChildren(job ? h('i.spin') : icon('spark', 16), h('span', job ? 'Adaptando' + (job.progress ? ' · ' + Math.round(job.progress * 100) + ' %' : '…') : 'Adaptar'));
  };

  /** Settings changed elsewhere (the settings window): take them unless overridden live. */
  P.settingsChanged = function () {
    if (!P.open) return;
    S = { ...TP.state.settings, ...TP.session };
    applyAll();
  };

  // ---------- drawing the script ----------

  function build(file) {
    root = document.getElementById('prompter');
    root.replaceChildren();
    words = [];
    lines = [];
    hlCount = 0;
    curEl = null;
    nowLine = -1;
    playing = counting = listening = false;
    root.className = 'view';

    const script = h('div.script');
    for (const sec of model.sections) {
      const emo = sec.emotion ? TP.EMOTIONS[sec.emotion] : null;
      const el = h('section.sec' + (sec.label ? '.has-emo' : ''));
      if (sec.label) {
        el.style.setProperty('--emo-dark', emo ? emo.dark : '#C9B8FF');
        el.style.setProperty('--emo-paper', emo ? emo.paper : '#5B3FD9');
        el.append(
          h('div.emo.mk', '◆ ' + sec.label + ' ', h('span.dots', '●'.repeat(sec.intensity) + '○'.repeat(3 - sec.intensity)), sec.note ? ' · ' + sec.note : '')
        );
      } else if (sec.title) {
        el.append(h('div.sec-title', sec.title));
      }
      for (const line of sec.lines) {
        const li = lines.length;
        const row = h('div.ln' + (line.arrow ? '.a-' + line.arrow : '') + (line.gap ? '.g' + line.gap : ''), { 'data-l': li });
        const n = line.words.length;
        // Short lines get a gentler slope: two words should not jump a whole step apart.
        const amp = ([0.7, 1, 1.3][sec.intensity - 1] || 1) * Math.min(1, 0.35 + (n - 1) * 0.16);
        const first = words.length;
        line.words.forEach((w, i) => {
          const f = n > 1 ? i / (n - 1) : 0.5;
          let lift = 0;
          if (line.arrow === 'up') lift = 0.06 - 0.26 * f;
          else if (line.arrow === 'down') lift = -0.14 + 0.25 * f;
          else if (line.arrow === 'peak') lift = -0.31 * f;
          const span = h('span.w' + (w.e ? '.e' : ''), w.t);
          if (lift) span.style.top = (lift * amp).toFixed(3) + 'em';
          row.append(span, ' ');
          const norm = TP.norm(w.t);
          words.push({ el: span, line: li, norm, syl: TP.syllables(w.t), e: w.e, t: w.t, start: 0, dur: 0 });
        });
        if (line.arrow) row.append(h('span.mk.ar', { up: '▲', down: '▼', hold: '►', peak: '▲▲' }[line.arrow]));
        if (line.pause) row.append(h('span.mk.pa', '/'.repeat(line.pause)));
        el.append(row);
        lines.push({ el: row, first, last: words.length - 1, pause: line.pause, gap: line.gap, arrow: line.arrow, sec, y: 0, start: 0, end: 0, total: 0 });
      }
      script.append(el);
    }
    spoken = words.map((w, i) => ({ i, norm: w.norm })).filter((w) => w.norm);

    content = h('div.content', script, h('div.script-end', '◆ fin ◆'));
    guide = h('div.guide', h('i.tick'));
    stage = h('div.stage', guide, content);
    progressEl = h('i');
    countEl = h('div.p-count.hidden');
    metroEl = h('div.p-metro', h('i'), h('b'));
    meter = h('div.p-meter');

    // A script without marks can be adapted by Claude in one touch.
    aiBtn = model.marked || file.builtin ? null : h('button.p-btn.p-ai', { onclick: () => (TP.ai.job && TP.ai.job.path === scriptPath ? TP.ai.cancel() : TP.ai.adapt(scriptFile)) });
    topBar = h(
      'div.p-top.chrome',
      h('button.p-btn', { onclick: P.close, title: 'Volver a la biblioteca (Esc)' }, icon('back', 18), h('span', 'Biblioteca')),
      h('div.p-title', model.title),
      aiBtn,
      h('button.p-btn.round', { onclick: (e) => topMenu(e), title: 'Más opciones' }, icon('dots', 20))
    );
    P.aiChanged();
    dock = h('div.dock.chrome');
    buildDock();

    root.append(stage, h('div.p-progress', progressEl), meter, metroEl, countEl, topBar, dock);

    stage.addEventListener('click', (e) => {
      const row = e.target.closest('.ln');
      if (row) seekLine(Number(row.dataset.l));
    });
    stage.addEventListener('wheel', onWheel, { passive: false });
    root.onmousemove = onMouseMove;
    applyAll();
  }

  function layout() {
    if (!P.open) return;
    // Size is a share of the largest text the window takes. A marked script is a score:
    // its lines never re-break, so 100 % is the size at which its longest line spans the
    // window, and every smaller value leaves room to place the block left, centre or right.
    const W = stage.clientWidth;
    content.classList.toggle('nowrap', !!model.marked);
    const cs = getComputedStyle(content);
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    let max = clamp(W / 13.5, 40, 128);
    if (model.marked) {
      const REF = 40;
      content.style.fontSize = REF + 'px';
      const natural = content.offsetWidth - pad;
      if (natural > 0) max = Math.min(clamp(W / 11, 44, 160), ((REF * (W - pad)) / natural) * 0.995);
    }
    const size = (max * S.zoom) / 100;
    content.style.fontSize = size.toFixed(2) + 'px';
    // Running text wraps: keep its column readable (about 26 em) and never wider than the window.
    content.style.maxWidth = model.marked ? '' : Math.min(W, 26 * size + pad).toFixed(1) + 'px';
    content.style.left = (Math.max(0, W - content.offsetWidth) * (ALIGN[S.align] === undefined ? 0.5 : ALIGN[S.align])).toFixed(1) + 'px';
    const cr = content.getBoundingClientRect();
    const scale = cr.height / content.offsetHeight || 1;
    for (const line of lines) {
      const r = line.el.getBoundingClientRect();
      line.y = (r.top - cr.top) / scale + r.height / scale / 2;
      line.h = r.height / scale;
    }
    const readY = stage.clientHeight * LINE_POS[S.linePos];
    guide.style.top = readY + 'px';
    const lh = lines[0] ? lines[0].h : 40;
    guide.style.setProperty('--band', lh.toFixed(1) + 'px');
  }

  function applyAll() {
    root.dataset.theme = S.theme;
    root.classList.toggle('hl', S.highlight && S.mode !== 'fixed');
    root.classList.toggle('m-voice', S.mode === 'voice');
    root.classList.toggle('m-karaoke', S.mode === 'karaoke');
    root.classList.toggle('m-fixed', S.mode === 'fixed');
    root.classList.toggle('no-marks', !S.marks);
    root.classList.toggle('no-melody', !S.melody);
    stage.classList.toggle('mirror', S.mirror);
    metroEl.classList.toggle('hidden', !S.metronome);
    layout();
    syncDock();
    paint(true);
  }

  // ---------- karaoke timeline ----------

  function buildTimeline() {
    const W = spoken.length || 1;
    let syl = 0;
    for (const w of words) syl += w.syl;
    const sylDur = (60 / S.ppm) * (W / Math.max(1, syl));
    const paceScale = Math.pow(clamp(140 / S.ppm, 0.55, 1.8), 0.6);
    let t = 0;
    for (const line of lines) {
      const emo = (line.sec.emotion && TP.EMOTIONS[line.sec.emotion]) || { tempo: 1, pause: 1 };
      line.start = t;
      for (let i = line.first; i <= line.last; i++) {
        const w = words[i];
        let d = w.norm ? (w.syl * sylDur * (w.e ? 1.22 : 1)) / emo.tempo : 0.05;
        if (i < line.last) {
          if (/[.?!…:]["»”)]?$/.test(w.t)) d += 0.3 * emo.pause * paceScale;
          else if (/[,;]["»”)]?$/.test(w.t)) d += 0.16 * emo.pause * paceScale;
        }
        w.start = t;
        w.dur = d;
        t += d;
      }
      line.end = t;
      let p;
      if (line.pause) p = [0, 0.38, 0.8, 1.35][line.pause];
      else {
        const lastWord = words[line.last].t;
        p = /[.?!…]["»”)]?$/.test(lastWord) ? 0.7 : /[:;]["»”)]?$/.test(lastWord) ? 0.5 : /,["»”)]?$/.test(lastWord) ? 0.3 : 0.2;
        if (line.gap === 1) p = Math.max(p, 1.0);
      }
      if (line.gap === 2) p = Math.max(p, 1.5);
      t += p * emo.pause * paceScale;
      line.total = t;
    }
    total = t;
  }

  function clockForWord(i) {
    if (i >= words.length) return total;
    return words[Math.max(0, i)].start;
  }

  // ---------- position ----------

  function lineOfPtr() {
    return ptr >= words.length ? lines.length - 1 : words[ptr].line;
  }

  /** Where the reading line should be, in content coordinates. */
  function targetY() {
    if (S.mode === 'fixed') return fixedY;
    if (ptr >= words.length) return lines[lines.length - 1].y + lines[lines.length - 1].h * 0.9;
    const li = words[ptr].line;
    const line = lines[li];
    const next = lines[li + 1];
    const nextY = next ? next.y : line.y + line.h;
    let k;
    if (S.mode === 'karaoke') {
      // The sweep reads this line while the next one comes up to the reading line.
      k = clamp((clock - line.start) / Math.max(0.001, line.total - line.start), 0, 1);
      k = k * k * (3 - 2 * k) * 0.999;
    } else {
      const n = line.last - line.first + 1;
      k = (ptr - line.first) / n;
      k = k * 0.85;
    }
    return line.y + (nextY - line.y) * k;
  }

  function paint(force) {
    if (!P.open) return;
    // words
    const n = clamp(ptr, 0, words.length);
    if (force) {
      for (let i = 0; i < words.length; i++) words[i].el.classList.toggle('done', i < n);
      hlCount = n;
    } else if (n > hlCount) {
      for (let i = hlCount; i < n; i++) words[i].el.classList.add('done');
      hlCount = n;
    } else if (n < hlCount) {
      for (let i = n; i < hlCount; i++) words[i].el.classList.remove('done');
      hlCount = n;
    }
    const el = n < words.length ? words[n].el : null;
    if (el !== curEl) {
      if (curEl) {
        curEl.classList.remove('cur');
        curEl.style.removeProperty('--p');
      }
      if (el) el.classList.add('cur');
      curEl = el;
    }
    if (curEl && S.mode === 'karaoke') curEl.style.setProperty('--p', (frac * 100).toFixed(1) + '%');
    // lines
    const li = S.mode === 'fixed' ? nearestLine(displayY) : lineOfPtr();
    if (li !== nowLine || force) {
      lines.forEach((line, i) => {
        line.el.classList.toggle('past', i < li);
        line.el.classList.toggle('now', i === li);
      });
      nowLine = li;
    }
    // scroll
    const readY = stage.clientHeight * LINE_POS[S.linePos];
    content.style.transform = `translate3d(0, ${(readY - displayY).toFixed(2)}px, 0)`;
    // progress
    let done;
    if (S.mode === 'karaoke') done = clock / Math.max(1, total);
    else if (S.mode === 'voice') done = n / words.length;
    else done = (displayY - lines[0].y) / Math.max(1, lines[lines.length - 1].y - lines[0].y);
    progressEl.style.width = (clamp(done, 0, 1) * 100).toFixed(2) + '%';
  }

  function nearestLine(y) {
    let best = 0,
      d = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const k = Math.abs(lines[i].y - y);
      if (k < d) {
        d = k;
        best = i;
      }
    }
    return best;
  }

  function seekLine(li, keepY) {
    li = clamp(li, 0, lines.length - 1);
    ptr = lines[li].first;
    frac = 0;
    clock = lines[li].start;
    fixedY = lines[li].y;
    stamps = [];
    if (!keepY) wheelUntil = 0;
    paint();
    updateReadouts();
  }

  function reset() {
    ptr = 0;
    frac = 0;
    clock = 0;
    elapsed = 0;
    stamps = [];
    measured = 0;
    fixedY = lines[0].y;
    displayY = lines[0].y;
    paint(true);
    updateReadouts();
  }

  function onWheel(e) {
    e.preventDefault();
    const dy = (S.mirror ? 1 : 1) * e.deltaY;
    const minY = lines[0].y,
      maxY = lines[lines.length - 1].y;
    displayY = clamp(displayY + dy, minY, maxY);
    fixedY = displayY;
    wheelUntil = performance.now() + 260;
    const li = nearestLine(displayY);
    ptr = lines[li].first;
    frac = 0;
    clock = lines[li].start;
    paint();
    updateReadouts();
  }

  // ---------- the loop ----------

  function frame(now) {
    if (!P.open) return;
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (playing) {
      elapsed += dt;
      if (S.mode === 'karaoke') {
        clock += dt;
        if (clock >= total) {
          clock = total;
          ptr = words.length;
          frac = 0;
          finish();
        } else {
          while (ptr < words.length && clock >= words[ptr].start + words[ptr].dur) {
            // Inside a pause the pointer waits on the next line's first word.
            if (ptr === lines[words[ptr].line].last && clock < lines[words[ptr].line].total) break;
            ptr++;
          }
          if (ptr < words.length) {
            const w = words[ptr];
            frac = clamp((clock - w.start) / Math.max(0.001, w.dur), 0, 1);
            if (ptr === lines[w.line].last && clock >= w.start + w.dur) frac = 1;
          }
        }
      } else if (S.mode === 'fixed') {
        const lh = lines[nearestLine(fixedY)].h || 40;
        fixedY += (S.lpm * lh * dt) / 60;
        const endY = lines[lines.length - 1].y + lines[lines.length - 1].h;
        if (fixedY >= endY) {
          fixedY = endY;
          finish();
        }
      }
      tickMetronome(now);
    }
    if (now > wheelUntil) {
      const goal = targetY();
      const k = S.mode === 'voice' ? 5.5 : S.mode === 'karaoke' ? 12 : 30;
      displayY += (goal - displayY) * (1 - Math.exp(-dt * k));
      if (Math.abs(goal - displayY) < 0.05) displayY = goal;
    }
    paint();
    if (playing && ((now / 250) | 0) !== (((now - dt * 1000) / 250) | 0)) updateReadouts();
    raf = requestAnimationFrame(frame);
  }

  function finish() {
    pause();
    showChrome(true);
  }

  // ---------- play / pause ----------

  async function play() {
    if (playing || counting) return;
    if (S.mode !== 'fixed' && ptr >= words.length) reset();
    if (S.mode === 'fixed' && fixedY >= lines[lines.length - 1].y + lines[lines.length - 1].h - 1) reset();
    if (S.mode === 'voice') {
      const ok = await startListening();
      if (!ok) return;
    }
    const atStart = ptr === 0 && elapsed === 0;
    if (S.countdown > 0 && atStart) {
      counting = true;
      syncDock();
      for (let n = Math.round(S.countdown); n > 0 && counting; n--) {
        countEl.textContent = n;
        countEl.classList.remove('hidden');
        countEl.classList.remove('pop');
        void countEl.offsetWidth;
        countEl.classList.add('pop');
        await new Promise((r) => setTimeout(r, 1000));
      }
      countEl.classList.add('hidden');
      if (!counting) return;
      counting = false;
    }
    playing = true;
    nextBeat = performance.now();
    stamps = [];
    root.classList.add('playing');
    syncDock();
    scheduleHide(900);
  }

  function pause() {
    counting = false;
    countEl && countEl.classList.add('hidden');
    if (listening) stopListening();
    if (!playing) {
      syncDock();
      return;
    }
    playing = false;
    root.classList.remove('playing');
    root.classList.remove('idle-cursor');
    syncDock();
    updateReadouts();
  }

  P.toggle = () => (playing || counting ? pause() : play());

  function setMode(mode) {
    if (mode === S.mode) return;
    const was = playing;
    if (playing || counting) pause();
    if (S.mode === 'fixed') {
      // Coming from free scroll: continue from the line under the reading line.
      seekLine(nearestLine(displayY), true);
    } else {
      fixedY = displayY;
      clock = clockForWord(ptr);
    }
    set('mode', mode);
    if (was) play();
  }

  // ---------- voice ----------

  async function startListening() {
    const hints = [...new Set(words.filter((w) => w.e && w.norm.length > 3).map((w) => w.t.replace(/[^\p{L}\p{N}'’-]/gu, '')))].slice(0, 100);
    let res;
    try {
      res = await TP.native.call('speech.start', { locale: S.locale, hints });
    } catch (e) {
      res = { ok: false, error: String(e.message || e) };
    }
    if (!res || !res.ok) {
      const why = {
        'speech-denied': 'TeleProm no tiene permiso para reconocer la voz. Actívalo en Ajustes del Sistema › Privacidad y seguridad › Reconocimiento de voz.',
        'mic-denied': 'TeleProm no tiene permiso para usar el micrófono. Actívalo en Ajustes del Sistema › Privacidad y seguridad › Micrófono.',
      }[res && res.error];
      const kind = { 'speech-denied': 'speech', 'mic-denied': 'mic' }[res && res.error];
      if (kind) TP.onboarding.open(kind);
      else TP.toast(why || 'No se puede escuchar: ' + ((res && res.error) || 'error desconocido'), 6000);
      return false;
    }
    listening = true;
    root.classList.add('listening');
    return true;
  }

  function stopListening() {
    listening = false;
    micLevel = 0;
    root.classList.remove('listening');
    TP.native.call('speech.stop').catch(() => {});
  }

  function similar(a, b) {
    if (a === b) return true;
    const la = a.length,
      lb = b.length;
    if (la < 4 || lb < 4 || Math.abs(la - lb) > 2) return false;
    // same beginning (plurals, verb endings the recogniser gets wrong)
    let p = 0;
    while (p < la && p < lb && a[p] === b[p]) p++;
    if (p >= Math.max(4, Math.min(la, lb) - 1)) return true;
    if (la < 5 || lb < 5) return false;
    // one edit apart
    let i = 0,
      j = 0,
      edits = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      if (++edits > 1) return false;
      if (la > lb) i++;
      else if (lb > la) j++;
      else {
        i++;
        j++;
      }
    }
    return edits + (la - i) + (lb - j) <= 1;
  }

  /**
   * Find where the last words heard fit in the script, a little behind or up to a few
   * lines ahead of the current point, and move there. Never moves backwards.
   */
  function hear(text) {
    if (!playing || S.mode !== 'voice') return;
    const heard = text.split(/\s+/).map(TP.norm).filter(Boolean);
    if (!heard.length) return;
    // The newest words of a partial result are often wrong and corrected a moment later:
    // when they fit nowhere, anchor on the words just before them.
    for (let drop = 0; drop < 3 && drop < heard.length; drop++) {
      if (place(heard.slice(Math.max(0, heard.length - 6 - drop), heard.length - drop))) break;
    }
  }

  function place(tail) {
    const lastHeard = tail[tail.length - 1];
    // position in `spoken` of the next word expected
    let cur = 0;
    while (cur < spoken.length && spoken[cur].i < ptr) cur++;
    let best = null;
    const from = Math.max(0, cur - 2),
      to = Math.min(spoken.length, cur + 36);
    for (let e = from; e < to; e++) {
      if (!similar(spoken[e].norm, lastHeard)) continue;
      let score = 1,
        si = e - 1,
        ti = tail.length - 2;
      while (si >= 0 && ti >= 0) {
        if (similar(spoken[si].norm, tail[ti])) {
          score++;
          si--;
          ti--;
        } else if (ti > 0 && similar(spoken[si].norm, tail[ti - 1])) {
          score++;
          si--;
          ti -= 2;
        } else if (si > 0 && similar(spoken[si - 1].norm, tail[ti])) {
          score++;
          si -= 2;
          ti--;
        } else if (si > 0 && ti > 0 && similar(spoken[si - 1].norm, tail[ti - 1])) {
          // one word heard wrong between two that are right
          score++;
          si -= 2;
          ti -= 2;
        } else break;
      }
      const ahead = e + 1 - cur; // words this would advance
      if (ahead < 1) continue;
      // The further the jump, the more words in a row it needs to be believed.
      let need = ahead <= 1 ? 1 : ahead <= 4 ? 2 : ahead <= 12 ? 3 : 4;
      if (ahead <= 1 && lastHeard.length <= 2 && score < 2 && cur > 0) need = 2;
      if (score < need) continue;
      const value = score * 10 - ahead * 0.4;
      if (!best || value > best.value) best = { e, value };
    }
    if (!best) return false;
    const target = best.e + 1 < spoken.length ? spoken[best.e + 1].i : words.length;
    const advanced = spoken.slice(cur, best.e + 1).length;
    const now = performance.now();
    // A jump ahead (a skipped paragraph) is not speech: it must not inflate the measured pace.
    for (let k = 0; k < Math.min(advanced, 3); k++) stamps.push(now);
    ptr = target;
    frac = 0;
    if (ptr >= words.length) finish();
    return true;
  }
  P._hear = hear; // for tests
  P._debug = () => ({ ptr, clock, total, playing, listening, mode: S.mode, displayY, word: ptr < words.length ? words[ptr].t : null, words: words.length });

  TP.native.on('speech', (m) => hear(m.text || ''));
  TP.native.on('level', (m) => (micLevel = m.value || 0));
  TP.native.on('speech-error', (m) => {
    if (!P.open) return;
    listening = false;
    pause();
    TP.toast(m.error || 'El reconocimiento de voz se ha detenido.', 5000);
  });

  // ---------- metronome ----------

  function tickMetronome(now) {
    if (!S.metronome) return;
    if (now < nextBeat) return;
    nextBeat = Math.max(nextBeat + 60000 / S.bpm, now + 30);
    metroEl.classList.remove('beat');
    void metroEl.offsetWidth;
    metroEl.classList.add('beat');
    if (S.metroSound) {
      try {
        audio = audio || new (window.AudioContext || window.webkitAudioContext)();
        const o = audio.createOscillator(),
          g = audio.createGain();
        o.frequency.value = 1100;
        g.gain.setValueAtTime(0.0001, audio.currentTime);
        g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.06);
        o.connect(g).connect(audio.destination);
        o.start();
        o.stop(audio.currentTime + 0.07);
      } catch (e) {}
    }
  }

  // ---------- readouts ----------

  function updateReadouts() {
    if (!P.open) return;
    // measured pace (voice): words in the last 12 seconds
    const now = performance.now();
    stamps = stamps.filter((t) => now - t < 12000);
    if (S.mode === 'voice' && playing && stamps.length >= 4) {
      const span = Math.max(3, (now - stamps[0]) / 1000);
      measured = Math.round((stamps.length / span) * 60);
    } else if (!playing) measured = 0;

    const timeEl = dock.querySelector('.d-time');
    if (timeEl) {
      if (S.mode === 'karaoke') timeEl.textContent = TP.fmtTime(clock) + ' / ' + TP.fmtTime(total);
      else timeEl.textContent = TP.fmtTime(elapsed) + (S.mode === 'voice' ? ' · ≈' + TP.fmtTime(total) : '');
    }
    meter.replaceChildren();
    if (S.mode === 'voice') {
      const fast = measured > S.ppm * 1.15,
        slow = measured && measured < S.ppm * 0.7;
      meter.className = 'p-meter' + (fast ? ' fast' : slow ? ' slow' : '');
      meter.append(
        h('span.mic' + (listening ? '.on' : ''), { style: { '--lv': micLevel.toFixed(2) } }, icon('mic', 15)),
        h('span', measured ? measured + ' ppm' + (fast ? ' · vas rápido' : '') : listening ? 'Te escucho' : 'Voz')
      );
    } else if (S.mode === 'karaoke') {
      meter.className = 'p-meter';
      meter.append(icon('karaoke', 15), h('span', S.ppm + ' ppm'));
    } else {
      meter.className = 'p-meter';
      meter.append(icon('speed', 15), h('span', fmtLpm(S.lpm) + ' líneas/min'));
    }
  }
  const fmtLpm = (v) => (Math.round(v * 10) / 10).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // ---------- settings ----------

  function set(key, value) {
    S[key] = value;
    TP.session[key] = value;
    if (key === 'ppm') {
      const at = ptr;
      buildTimeline();
      clock = clockForWord(at) + (ptr < words.length ? frac * words[ptr].dur : 0);
    }
    if (key === 'zoom' || key === 'linePos' || key === 'align') {
      const li = S.mode === 'fixed' ? nearestLine(displayY) : lineOfPtr();
      const offset = displayY - lines[li].y;
      layout();
      displayY = lines[li].y + offset;
      fixedY = displayY;
    }
    applyAll();
    updateReadouts();
  }

  function saveAsDefaults() {
    Object.assign(TP.state.settings, S);
    TP.session = {};
    TP.saveState();
    TP.toast('Guardado: estos ajustes son ahora los predeterminados.');
  }

  function topMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    TP.menu(
      r.right - 300,
      r.bottom + 6,
      [
        { label: 'Sonido del metrónomo', checked: S.metroSound, onclick: () => set('metroSound', !S.metroSound) },
        {
          label: 'Cuenta atrás',
          items: [0, 3, 5, 10].map((n) => ({ label: n ? n + ' segundos' : 'Sin cuenta atrás', checked: S.countdown === n, onclick: () => set('countdown', n) })),
        },
        '-',
        { label: 'Guardar estos ajustes como predeterminados', icon: 'check', onclick: saveAsDefaults },
        {
          label: 'Volver a los predeterminados',
          icon: 'restart',
          onclick: () => {
            TP.session = {};
            S = { ...TP.state.settings };
            buildTimeline();
            applyAll();
            updateReadouts();
          },
        },
        '-',
        { label: 'Ajustes…', icon: 'gear', onclick: () => TP.settings.open('prompter') },
      ],
      { dark: true }
    );
  }

  // ---------- dock ----------

  function group(label, ...kids) {
    return h('div.d-group', h('div.d-cap', label), h('div.d-row', kids));
  }

  function stepper(key, { min, max, step, fine, fmt, unit, title, width = 150 }) {
    const range = h('input.d-range', { type: 'range', min, max, step, style: { width: width + 'px' } });
    const value = h('button.d-value', { title: 'Clic para escribir un valor' });
    const apply = (v) => set(key, clamp(Math.round(v / step) * step, min, max));
    range.addEventListener('input', () => apply(Number(range.value)));
    value.addEventListener('click', async () => {
      const typed = await TP.ask({ title, value: String(S[key]).replace('.', ','), ok: 'Aplicar' });
      if (typed === null) return;
      const v = Number(typed.replace(',', '.'));
      if (!isNaN(v)) apply(v);
    });
    const hold = (dir) => {
      let timer, speed;
      const stop = () => {
        clearTimeout(timer);
        speed = 0;
      };
      const tick = () => {
        apply(S[key] + dir * (fine || step));
        speed = Math.max(40, (speed || 420) * 0.72);
        timer = setTimeout(tick, speed);
      };
      return h('button.d-nudge', { onmousedown: tick, onmouseup: stop, onmouseleave: stop }, dir < 0 ? '−' : '+');
    };
    const el = h('div.d-stepper', hold(-1), range, hold(1), value);
    el.sync = () => {
      range.value = S[key];
      range.style.setProperty('--fill', ((S[key] - min) / (max - min)) * 100 + '%');
      value.textContent = (fmt(S[key]) + ' ' + unit).trim();
    };
    return el;
  }

  let dockSync = [];
  function buildDock() {
    dockSync = [];
    const seg = (items, key, onpick) => {
      const el = h(
        'div.d-seg',
        items.map((it) =>
          h(
            'button',
            { title: it.hint || it.label, 'data-v': it.id, onclick: () => (onpick ? onpick(it.id) : set(key, it.id)) },
            it.icon ? icon(it.icon, 16) : null,
            it.text !== false ? h('span', it.label) : null
          )
        )
      );
      dockSync.push(() => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(S[key]))));
      return el;
    };
    const toggle = (key, label, ic, title) => {
      const el = h('button.d-toggle', { title: title || label, onclick: () => set(key, !S[key]) }, icon(ic, 16), label ? h('span', label) : null);
      dockSync.push(() => el.classList.toggle('on', !!S[key]));
      return el;
    };

    const playBtn = h('button.d-play', { onclick: P.toggle, title: 'Reproducir o pausar (espacio)' });
    dockSync.push(() => playBtn.replaceChildren(icon(playing || counting ? 'pause' : 'play', 22)));
    const restart = h(
      'button.d-icon',
      {
        title: 'Volver al principio (R)',
        onclick: () => {
          pause();
          reset();
        },
      },
      icon('restart', 18)
    );

    const ppm = stepper('ppm', { min: 60, max: 260, step: 1, fmt: (v) => v, unit: 'ppm', title: 'Palabras por minuto', width: 140 });
    const lpm = stepper('lpm', { min: 1, max: 120, step: 0.1, fine: 0.1, fmt: fmtLpm, unit: 'lín/min', title: 'Líneas por minuto', width: 140 });
    const zoom = stepper('zoom', { min: 20, max: 100, step: 5, fmt: (v) => v + ' %', unit: '', title: 'Tamaño del texto (20–100 %)', width: 120 });
    const bpm = stepper('bpm', { min: 30, max: 180, step: 1, fmt: (v) => v, unit: 'bpm', title: 'Pulsos por minuto', width: 76 });
    const paceCap = h('div.d-cap');
    const pace = h('div.d-group.d-pace', paceCap, h('div.d-row', ppm, lpm));
    dockSync.push(() => {
      ppm.classList.toggle('hidden', S.mode === 'fixed');
      lpm.classList.toggle('hidden', S.mode !== 'fixed');
      paceCap.textContent = S.mode === 'karaoke' ? 'Ritmo del karaoke' : S.mode === 'voice' ? 'Ritmo objetivo' : 'Velocidad';
      bpm.classList.toggle('hidden', !S.metronome);
      [ppm, lpm, zoom, bpm].forEach((s) => s.sync());
    });

    const mark = toggle('highlight', 'Marcar palabras', 'highlight', 'Marca las palabras conforme se leen');
    dockSync.push(() => mark.classList.toggle('disabled', S.mode === 'fixed'));

    const themes = h(
      'div.d-themes',
      THEMES.map((t) =>
        h('button', { title: t.label, 'data-v': t.id, onclick: () => set('theme', t.id), style: { background: t.bg, color: t.fg } }, 'A')
      )
    );
    dockSync.push(() => themes.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.theme)));

    const section = (...kids) => h('div.d-sec', kids);
    dock.replaceChildren(
      h('div.d-transport', restart, playBtn, h('div.d-time', '0:00')),
      section(group('Movimiento', seg(MODES, 'mode', setMode)), pace),
      section(
        group(
          'Al leer',
          mark,
          toggle('melody', 'Melodía', 'melody', 'Las palabras suben y bajan con la voz. Apagado: líneas rectas, con sus flechas y pausas'),
          toggle('marks', 'Marcas', 'marks', 'Flechas, pausas y emociones del guion')
        )
      ),
      section(
        group('Tamaño', zoom),
        group(
          'Línea de lectura',
          seg(
            [
              { id: 'top', label: 'Arriba', icon: 'lineTop', text: false },
              { id: 'middle', label: 'En medio', icon: 'lineMid', text: false },
              { id: 'bottom', label: 'Abajo', icon: 'lineBot', text: false },
            ],
            'linePos'
          )
        ),
        group(
          'Alineación',
          seg(
            [
              { id: 'left', label: 'A la izquierda', icon: 'alignLeft', text: false },
              { id: 'center', label: 'Al centro', icon: 'alignCenter', text: false },
              { id: 'right', label: 'A la derecha', icon: 'alignRight', text: false },
            ],
            'align'
          )
        )
      ),
      section(
        group('Color', themes),
        group(
          'Pantalla',
          toggle('mirror', '', 'mirror', 'Espejo, para el cristal del teleprompter (M)'),
          h('button.d-toggle', { title: 'Pantalla completa (F); Esc para salir', onclick: () => TP.native.call('window.fullscreen') }, icon('full', 16))
        )
      ),
      section(group('Metrónomo', toggle('metronome', '', 'metro', 'Metrónomo visual'), bpm))
    );
  }

  function syncDock() {
    if (!dock) return;
    dockSync.forEach((fn) => fn());
  }

  // ---------- auto-hide chrome ----------

  function showChrome(sticky) {
    root.classList.add('chrome-on');
    root.style.setProperty('--dock-h', dock.offsetHeight + 'px');
    root.classList.remove('idle-cursor');
    clearTimeout(hideTimer);
    if (!sticky) scheduleHide(1400);
  }
  function scheduleHide(ms) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (document.querySelector('#overlays .menu, #overlays .backdrop')) return scheduleHide(800);
      if (dock.matches(':hover') || topBar.matches(':hover')) return scheduleHide(800);
      root.classList.remove('chrome-on');
    }, ms);
  }
  function onMouseMove(e) {
    root.classList.remove('idle-cursor');
    clearTimeout(cursorTimer);
    if (playing) cursorTimer = setTimeout(() => playing && root.classList.add('idle-cursor'), 2200);
    const nearBottom = e.clientY > innerHeight - Math.max(150, dock.offsetHeight + 40);
    const nearTop = e.clientY < 96;
    if (nearBottom || nearTop) showChrome(true);
    else if (root.classList.contains('chrome-on')) scheduleHide(500);
  }

  // ---------- keyboard ----------

  document.addEventListener('keydown', (e) => {
    if (!P.open || e.metaKey || e.ctrlKey) return;
    if (document.querySelector('#overlays .backdrop')) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && t.type !== 'range') return;
    const big = e.shiftKey ? 10 : 1;
    const paceKey = S.mode === 'fixed' ? 'lpm' : 'ppm';
    const paceStep = S.mode === 'fixed' ? 0.1 * big : 1 * big;
    const lim = S.mode === 'fixed' ? [1, 120] : [60, 260];
    switch (e.key) {
      case ' ':
        P.toggle();
        break;
      case 'Escape':
        if (document.querySelector('#overlays .menu')) TP.closeMenus();
        // In full screen, Escape leaves full screen; only outside it does it go back to the library.
        else TP.native.call('window.exitFullscreen').then((was) => was || P.close(), () => P.close());
        break;
      case 'ArrowUp':
        set(paceKey, clamp(Math.round((S[paceKey] + paceStep) * 10) / 10, lim[0], lim[1]));
        showChrome();
        break;
      case 'ArrowDown':
        set(paceKey, clamp(Math.round((S[paceKey] - paceStep) * 10) / 10, lim[0], lim[1]));
        showChrome();
        break;
      case 'ArrowLeft':
        seekLine((S.mode === 'fixed' ? nearestLine(displayY) : lineOfPtr()) - 1);
        break;
      case 'ArrowRight':
        seekLine((S.mode === 'fixed' ? nearestLine(displayY) : lineOfPtr()) + 1);
        break;
      case '+':
      case '=':
        set('zoom', clamp(S.zoom + 5, 20, 100));
        break;
      case '-':
        set('zoom', clamp(S.zoom - 5, 20, 100));
        break;
      case 'r':
      case 'R':
        pause();
        reset();
        break;
      case 'm':
      case 'M':
        set('mirror', !S.mirror);
        break;
      case 'f':
      case 'F':
        TP.native.call('window.fullscreen');
        break;
      case 'h':
      case 'H':
        set('highlight', !S.highlight);
        break;
      case '1':
        setMode('voice');
        break;
      case '2':
        setMode('karaoke');
        break;
      case '3':
        setMode('fixed');
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  window.addEventListener(
    'resize',
    TP.debounce(() => {
      if (!P.open) return;
      const li = S.mode === 'fixed' ? nearestLine(displayY) : lineOfPtr();
      layout();
      displayY = fixedY = lines[li].y;
      paint(true);
    }, 80)
  );

  // Estimated reading time of a model at the default pace (used by the library).
  P.estimate = function (m, ppm) {
    return (m.wordCount / (ppm || TP.state.settings.ppm)) * 60 * 1.18;
  };
})();
