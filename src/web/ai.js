// TeleProm web app · Claude: puts the musicality marks on a script that has none.
//
// The app does not talk to Anthropic: the shell runs the Claude Code the user has
// installed and signed in to (`claude.run`), with the bundled skill as instructions.
// Claude answers with the marked script (the skill's intermediate format, which the
// parser already reads). Its marks are then laid over the ORIGINAL words, so the saved
// text is the original's to the letter, and the result is written as a new HTML next
// to the original. The original is never changed.
(function () {
  const TP = window.TP;
  const { h } = TP;

  const MODEL = 'claude-sonnet-5-5';
  const INSTALL_URL = 'https://claude.com/claude-code';

  /** job: {path, name, progress 0..1, run} while a script is being adapted. */
  const AI = (TP.ai = { job: null });
  let skill = null;

  function changed() {
    if (TP.library && TP.library.aiChanged) TP.library.aiChanged();
    if (TP.prompter && TP.prompter.aiChanged) TP.prompter.aiChanged();
  }

  /** Letters and digits only, lowercase, no accents: how the two texts are compared. */
  const key = (s) =>
    String(s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^\p{L}\p{N}]/gu, '');

  // ---------- the original, as Claude gets it ----------

  /** The words of a script in reading order, and the same as plain text. */
  function plain(model) {
    const tokens = [];
    const out = [];
    for (const sec of model.sections) {
      // A heading is not read aloud: Claude sees it, marked as such, and leaves it out.
      if (sec.title) out.push('', '# ' + sec.title, '');
      for (const line of sec.lines) {
        out.push(line.words.map((w) => w.t).join(' '));
        for (const w of line.words) tokens.push(w.t);
        if (line.gap) out.push('');
      }
    }
    return { tokens, text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  const RULES = [
    'Eres el motor de musicalidad de la app TeleProm. Recibes un guion ya escrito y devuelves ese mismo guion marcado según el skill «guion-teleprom», que va al final.',
    '',
    'Trabajas de un toque, sin conversación:',
    '- No preguntes nada. El Paso 0 lo resuelves tú: deduce del texto para qué es la pieza y quién la escucha, y decide el arco emocional por secciones.',
    '- Haz los Pasos 1 y 2 y devuelve solo el archivo intermedio marcado. No hagas el Paso 3: el HTML lo genera la app.',
    '- Tu respuesta es únicamente el guion marcado, desde la primera línea «## EMOCIÓN n | indicación» hasta la última línea del texto. Sin saludo, sin explicación, sin cierre y sin bloque de código.',
    '- La app compara tu respuesta con el original letra por letra y la descarta si cambia algo. Copia cada palabra tal cual, con sus erratas, mayúsculas, tildes y signos. No corrijas, no resumas, no añadas ni quites nada, y no te saltes ninguna frase aunque el guion sea largo.',
    '- Tú solo decides dónde se corta cada línea, las líneas en blanco entre párrafos, la línea «##» de cada sección, la flecha, las barras de pausa y los asteriscos de la palabra apoyada.',
    '- Cada línea de texto empieza por su flecha y sus barras, como en el ejemplo del Paso 2.',
    '- Usa solo las diez emociones del skill, en español y en mayúsculas aunque el guion esté en otro idioma. La indicación de ritmo y gesto va en el idioma del guion.',
    '- Las líneas del guion que empiezan por «# » son títulos del original que no se leen en voz alta: no las copies; úsalas solo para entender la estructura.',
  ].join('\n');

  async function skillText() {
    if (skill === null) {
      const list = (await TP.native.call('skills.list')) || [];
      const found = list.find((s) => s.id === 'guion-teleprom') || list[0];
      skill = (found && found.content) || '';
    }
    return skill;
  }

  // ---------- Claude's marks over the original words ----------

  const CLOSING = /^[.,;:!?…»”’)\]]+$/;

  /** A few words of the original around the n-th letter, to say where the texts part. */
  function near(tokens, keys, n) {
    let seen = 0;
    let i = 0;
    while (i < tokens.length - 1 && seen + keys[i].length <= n) seen += keys[i++].length;
    return tokens.slice(Math.max(0, i - 4), i + 5).join(' ');
  }

  /**
   * result: Claude's answer, parsed. tokens: the original words. Returns {sections}, built
   * with the original words and Claude's lines, arrows, pauses and emphasis; or
   * {error: 'changed', near} when the letters of the two texts are not the same.
   */
  function project(result, tokens) {
    const keys = tokens.map(key);
    const whole = keys.join('');
    // Claude's side as one run of letters: where each line ends in it, which letters are leaned on.
    let stream = '';
    const emph = [];
    const rows = [];
    for (const sec of result.sections) {
      for (const line of sec.lines) {
        let loose = false;
        for (const w of line.words) {
          const k = key(w.t);
          loose = !k;
          for (let i = 0; i < k.length; i++) emph.push(w.e);
          stream += k;
        }
        rows.push({ sec, line, end: stream.length, loose });
      }
    }
    if (stream !== whole) {
      let i = 0;
      while (i < stream.length && i < whole.length && stream[i] === whole[i]) i++;
      return { error: 'changed', near: near(tokens, keys, i) };
    }

    const sections = [];
    let current = null;
    let currentSec = null;
    let t = 0;
    let pos = 0;
    for (const row of rows) {
      const words = [];
      while (t < tokens.length) {
        const k = keys[t];
        if (k) {
          if (pos >= row.end) break; // this word belongs to a later line
          let on = 0;
          for (let i = 0; i < k.length; i++) if (emph[pos + i]) on++;
          words.push({ t: tokens[t], e: on * 2 >= k.length });
          pos += k.length;
        } else {
          // Loose punctuation (a dash, a quote on its own): it stays with the word before it
          // when it closes a phrase or when Claude left it there; otherwise it opens the next line.
          if (pos >= row.end && !(words.length && (row.loose || CLOSING.test(tokens[t])))) break;
          words.push({ t: tokens[t], e: false });
        }
        t++;
      }
      if (!words.length) continue;
      if (row.sec !== currentSec) {
        currentSec = row.sec;
        current = { emotion: row.sec.emotion, label: row.sec.label, intensity: row.sec.intensity, note: row.sec.note, lines: [] };
        sections.push(current);
      }
      current.lines.push({ words, arrow: row.line.arrow, pause: row.line.pause, gap: row.line.gap });
    }
    if (!current) return { error: 'empty' };
    const last = current.lines[current.lines.length - 1];
    while (t < tokens.length) last.words.push({ t: tokens[t++], e: false });
    return { sections };
  }

  // ---------- the file that is saved (same shape as the skill's teleprom.py) ----------

  const STYLE = [
    "body{margin:0;padding:6vh 7vw 40vh;background:#000;color:#fff;font:500 42px/1.62 -apple-system,'Helvetica Neue',Arial,sans-serif}",
    'section{margin:0 0 1.2em;padding-left:.5em;border-left:.15em solid #c9b8ff}',
    'section::before{content:"◆ " attr(data-emotion) " " attr(data-intensity) " · " attr(data-note);display:block;margin-bottom:.7em;font-size:.46em;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#c9b8ff}',
    'p{margin:0}',
    'p[data-pause="3"]{margin-bottom:.85em}',
    'b{color:#8eb8ff;font-weight:750}',
    'p::after{font-size:.7em;font-weight:700;margin-left:.3em}',
    'p[data-arrow=up]::after{content:"▲ " attr(data-mark);color:#66bb6a}',
    'p[data-arrow=down]::after{content:"▼ " attr(data-mark);color:#ffa040}',
    'p[data-arrow=hold]::after{content:"► " attr(data-mark);color:#bdbdbd}',
    'p[data-arrow=peak]::after{content:"▲▲ " attr(data-mark);color:#ff5252}',
  ].join('\n');

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const attr = (s) => esc(s).replace(/"/g, '&quot;');

  function lineHTML(words) {
    return words
      .map((w) => {
        if (!w.e) return esc(w.t);
        // The emphasis is the word; the punctuation around it stays outside.
        const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}\p{M}]*)$/u.exec(w.t);
        return esc(m[1]) + '<b>' + esc(m[2]) + '</b>' + esc(m[3]);
      })
      .join(' ')
      .replace(/<\/b> <b>/g, ' ');
  }

  function render(sections, title, sourceName) {
    const out = [
      '<!doctype html>',
      '<html lang="' + attr((TP.state.settings.locale || 'es').slice(0, 2)) + '">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="generator" content="TeleProm · guion v1">',
      '<meta name="teleprom-source" content="' + attr(sourceName) + '">',
      '<title>' + esc(title) + '</title>',
      '<style>\n' + STYLE + '\n</style>',
      '</head>',
      '<body>',
    ];
    for (const sec of sections) {
      const emotion = sec.emotion || (sec.label ? sec.label.toLowerCase() : 'neutra');
      out.push('<section data-emotion="' + attr(emotion) + '" data-intensity="' + sec.intensity + '" data-note="' + attr(sec.note || '') + '">');
      sec.lines.forEach((line, i) => {
        // The last line of a paragraph, and of a section, breathes longest.
        const pause = line.gap || i === sec.lines.length - 1 ? 3 : line.pause;
        const arrow = line.arrow ? ' data-arrow="' + line.arrow + '"' : '';
        out.push('  <p' + arrow + ' data-pause="' + pause + '" data-mark="' + '/'.repeat(pause) + '">' + lineHTML(line.words) + '</p>');
      });
      out.push('</section>');
    }
    out.push('</body>', '</html>', '');
    return out.join('\n');
  }

  // ---------- one request ----------

  /** Claude sometimes wraps its answer in a code fence. */
  const unfence = (text) =>
    String(text || '')
      .split('\n')
      .filter((l) => !/^\s*```/.test(l))
      .join('\n')
      .trim();

  async function attempt(job, model, source, changedNear) {
    const system = RULES + '\n\n<skill>\n' + (await skillText()) + '\n</skill>';
    let prompt = 'Título: ' + model.title + '\n\n<guion>\n' + source.text + '\n</guion>';
    if (changedNear) prompt += '\n\nTu respuesta anterior cambió el texto cerca de «' + changedNear + '». Esta vez copia cada palabra exactamente.';
    job.run = TP.uid();
    job.heard = '';
    job.progress = 0;
    changed();
    const res = await TP.native.call('claude.run', {
      run: job.run,
      model: MODEL,
      system,
      prompt,
      // Long scripts take longer to write back.
      timeout: TP.clamp(Math.round(150 + model.wordCount * 0.25), 240, 900),
    });
    if (!res || !res.ok) return { error: (res && res.error) || 'failed', detail: (res && res.detail) || '' };
    const marked = TP.parseScript({ kind: 'text', content: unfence(res.text) }, model.title);
    if (!marked.sections.some((s) => s.label)) return { error: 'empty' };
    return project(marked, source.tokens);
  }

  TP.native.on('claude-text', (m) => {
    const job = AI.job;
    if (!job || m.run !== job.run) return;
    job.heard += m.text;
    // The emotion lines are Claude's own: they do not count as script written back.
    const done = key(job.heard.split('\n').filter((l) => !/^\s*#/.test(l)).join(' ')).length;
    const progress = Math.min(0.99, done / job.total);
    if (progress - job.progress >= 0.01) {
      job.progress = progress;
      changed();
    }
  });

  // ---------- public ----------

  /** {installed, loggedIn, plan}: whether Claude Code is there and signed in. */
  AI.status = async function () {
    try {
      return (await TP.native.call('claude.status')) || { installed: false };
    } catch (e) {
      return { installed: false };
    }
  };

  AI.cancel = function () {
    if (!AI.job) return;
    AI.job.stopped = true;
    if (AI.job.run) TP.native.call('claude.cancel', { run: AI.job.run });
  };

  /** Whether the library offers to adapt this script without having read it. */
  AI.offers = function (file) {
    if (file.builtin) return false;
    if (TP.library.adaptedOf(file)) return false;
    const marked = (TP.state.scripts[file.path] || {}).marked;
    if (marked === true) return false;
    if (marked === false) return true;
    return TP.formatOf(file.ext) !== 'html';
  };

  /**
   * Adapts a script: asks Claude, checks the text, saves the new file and shows it.
   * Resolves with the new file, or null when nothing was saved.
   */
  AI.adapt = async function (file) {
    if (AI.job) {
      TP.toast('Ya hay una adaptación en marcha. Espera a que termine.');
      return null;
    }
    let model;
    try {
      model = TP.parseScript(await TP.native.call('script.read', { path: file.path }), file.name);
    } catch (e) {
      TP.toast('No se puede abrir «' + file.name + '»: ' + (e.message || e));
      return null;
    }
    if (!model.wordCount) {
      TP.toast('«' + file.name + '» no tiene texto que adaptar.');
      return null;
    }
    if (!file.builtin) TP.meta(file.path).marked = model.marked;
    if (model.marked) {
      TP.saveState();
      TP.toast('«' + file.name + '» ya lleva las marcas de musicalidad.');
      return null;
    }

    const source = plain(model);
    const job = (AI.job = { path: file.path, name: file.name, progress: 0, run: null, heard: '', total: source.tokens.map(key).join('').length || 1 });
    changed();
    let outcome;
    try {
      const status = await AI.status();
      if (!status.installed) outcome = { error: 'no-cli' };
      else if (status.loggedIn === false) outcome = { error: 'login' };
      else {
        outcome = await attempt(job, model, source, null);
        // Claude changed a word: one more try, telling it where.
        if (outcome.error === 'changed' && !job.stopped) outcome = await attempt(job, model, source, outcome.near);
      }
    } catch (e) {
      outcome = { error: 'failed', detail: e.message || String(e) };
    }

    let saved = null;
    if (!outcome.error) {
      try {
        const ext = file.ext ? '.' + file.ext : '';
        saved = await TP.native.call('script.saveAdapted', { source: file.path, folder: destFor(file), html: render(outcome.sections, model.title, file.name + ext) });
      } catch (e) {
        outcome = { error: 'save', detail: e.message || String(e) };
      }
    }
    AI.job = null;
    if (!saved) {
      changed();
      await explain(file, outcome);
      return null;
    }

    // The adapted copy takes the original's place in the library: same category, same tags,
    // and opening the original opens it from now on.
    const from = TP.meta(file.path);
    from.adapted = saved.path;
    const meta = TP.meta(saved.path);
    meta.marked = true;
    meta.probed = saved.mtime;
    meta.source = file.path;
    meta.category = from.category || null;
    meta.tags = (from.tags || []).slice();
    TP.saveState();
    await TP.library.refresh(true);
    changed();
    const fresh = TP.library.files.find((f) => f.path === saved.path) || saved;
    const where = '«' + (TP.library.folderName(saved.folder) || 'Mis textos') + ' › Adaptados con Claude»';
    const P = TP.prompter;
    if (!P.open || (P.path() === file.path && !P.busy())) {
      await P.show(fresh);
      TP.toast('Guion adaptado. Guardado en ' + where + '.', 4200);
    } else {
      TP.toast('«' + file.name + '» ya está adaptado: guardado en ' + where + '.', 4200);
    }
    return fresh;
  };

  /**
   * The folder of scripts the adapted version goes into: the one that holds the original or,
   * for a text of the app, the first folder the user added. Null: with the app's own texts.
   */
  function destFor(file) {
    const own = TP.state.folders.map((f) => f.path);
    const blocked = TP.library.blocked || [];
    const missing = TP.library.missing || [];
    const usable = own.filter((p) => !blocked.includes(p) && !missing.includes(p));
    if (usable.includes(file.folder)) return file.folder;
    return usable[0] || null;
  }

  // ---------- what went wrong, in the user's words ----------

  async function explain(file, outcome) {
    const retry = async (title, text) => {
      if (await TP.confirm({ title, text, ok: 'Reintentar', cancel: 'Cerrar' })) AI.adapt(file);
    };
    const tell = (title, text) => TP.confirm({ title, text, ok: 'Entendido', cancel: false });
    switch (outcome.error) {
      case 'cancelled':
        return;
      case 'no-cli':
        if (
          await TP.confirm({
            title: 'Falta Claude Code',
            text: 'TeleProm adapta los guiones con el Claude Code de este Mac y tu cuenta de Claude. Instálalo, inicia sesión y vuelve a pulsar «Adaptar».',
            ok: 'Cómo instalarlo',
            cancel: 'Cerrar',
          })
        )
          TP.native.call('url.open', { url: INSTALL_URL });
        return;
      case 'login':
        if (
          await TP.confirm({
            title: 'Inicia sesión en Claude',
            text: 'Claude Code está instalado, pero sin sesión. Se abrirá tu navegador para que entres con tu cuenta de Claude. TeleProm no ve ni guarda tu contraseña.',
            ok: 'Iniciar sesión',
          })
        ) {
          if (await AI.login()) AI.adapt(file);
        }
        return;
      case 'limit':
        return tell('Has llegado al límite de tu plan de Claude', 'Claude no acepta más peticiones por ahora. Vuelve a intentarlo más tarde. No se ha guardado nada.');
      case 'old-cli':
        return tell('Actualiza Claude Code', 'La versión de Claude Code de este Mac es antigua para TeleProm. Actualízala (en Terminal: claude update) y vuelve a pulsar «Adaptar».');
      case 'changed':
        return retry('Claude ha cambiado el texto', 'TeleProm solo guarda una adaptación si el texto es idéntico al original, y esta vez no lo era' + (outcome.near ? ' (cerca de «' + outcome.near + '»)' : '') + '. No se ha guardado nada.');
      case 'timeout':
        return retry('Claude ha tardado demasiado', 'La adaptación no ha terminado a tiempo. No se ha guardado nada.');
      case 'save':
        return tell('No se ha podido guardar', outcome.detail || 'macOS no ha dejado escribir el archivo.');
      default:
        return retry('No se ha podido adaptar', (outcome.error === 'empty' ? 'Claude no ha devuelto un guion marcado.' : sentence(outcome.detail) || 'Claude no ha respondido.') + ' No se ha guardado nada.');
    }
  }

  const shorten = (s) => {
    const text = String(s || '').replace(/\s+/g, ' ').trim();
    return text.length > 220 ? text.slice(0, 220) + '…' : text;
  };
  /** The CLI's own words, closed with a full stop so the app's sentence can follow. */
  const sentence = (s) => {
    const text = shorten(s);
    return !text || /[.!?…]$/.test(text) ? text : text + '.';
  };

  /** Signs in through Claude Code (the browser opens). Resolves true when it worked. */
  AI.login = async function () {
    const back = h(
      'div.backdrop',
      h(
        'div.dialog',
        h('h3', 'Esperando a que inicies sesión'),
        h('p.dialog-text', 'Entra con tu cuenta de Claude en la ventana del navegador que se acaba de abrir. TeleProm sigue solo cuando termines.'),
        h('div.dialog-wait', h('i.spin')),
        h('div.dialog-actions', h('button.btn.ghost', { onclick: () => TP.native.call('claude.login.cancel') }, 'Cancelar'))
      )
    );
    document.getElementById('overlays').append(back);
    let res;
    try {
      res = await TP.native.call('claude.login');
    } catch (e) {
      res = { ok: false, error: 'failed', detail: e.message || String(e) };
    }
    back.remove();
    if (res && res.ok) return true;
    if (res && res.error === 'no-cli') await explain(null, { error: 'no-cli' });
    else if (!res || res.error !== 'cancelled')
      await TP.confirm({
        title: 'No se ha podido iniciar sesión',
        text: (sentence(res && res.detail) || 'Claude Code no ha completado el inicio de sesión.') + ' También puedes abrir Terminal y escribir: claude auth login',
        ok: 'Entendido',
        cancel: false,
      });
    return false;
  };
})();
