// TeleProm web app · development stand-in for the native shell.
// Only used when the page is opened in a normal browser (no `webkit.messageHandlers.native`):
//   python3 -m http.server 8765      (from the repo root)
//   http://localhost:8765/src/web/index.html
// The library lives in localStorage and the "folder" is the repo's samples/ directory.
(function () {
  const TP = window.TP;
  if (TP.native.available) return;

  const KEY = 'teleprom.mock.state';
  const TEXTS_KEY = 'teleprom.mock.texts';
  const TEXTS = '/demo/Mis textos';
  const DEMO = '/demo/Guiones de ejemplo';
  const SAMPLES = [
    'bienvenida-teleprom.html',
    'bienvenida-marcado.md',
    'bienvenida-txt-seguro.txt',
    'texto-sin-marcas.txt',
    'formato-skill-18-dic.html',
  ];

  // Texts added with «+» and adapted copies: path → {file, content}.
  const texts = () => JSON.parse(localStorage.getItem(TEXTS_KEY) || '{}');
  const keep = (dir, name, ext, content) => {
    const all = texts();
    let path = dir + '/' + name + '.' + ext;
    for (let n = 2; all[path]; n++) path = dir + '/' + name + ' ' + n + '.' + ext;
    const folder = dir.startsWith(TEXTS) ? TEXTS : dir;
    const file = { path, name: path.slice(dir.length + 1, -ext.length - 1), ext, folder, dir, mtime: Date.now(), size: content.length };
    all[path] = { file, content };
    localStorage.setItem(TEXTS_KEY, JSON.stringify(all));
    return file;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  /** What a stand-in Claude answers: the same words, marked by punctuation alone. */
  function fakeMarks(prompt) {
    const text = (/<guion>\n([\s\S]*?)\n<\/guion>/.exec(prompt) || [])[1] || '';
    const out = ['## CERCANÍA 2 | calma, de tú a tú'];
    text.split(/\n\s*\n/).forEach((para, p) => {
      const lines = para.split('\n').filter((l) => l.trim() && !/^# /.test(l)).join(' ').match(/[^,.;:!?…]+[,.;:!?…]*\s*/g) || [];
      if (!lines.length) return;
      if (p === 2) out.push('', '## CONVICCIÓN 3 | firme, mirando a cámara');
      else if (p) out.push('');
      lines.forEach((l) => {
        const line = l.trim();
        const end = line.slice(-1);
        const words = line.split(' ');
        const i = words.reduce((best, w, k) => (w.length > words[best].length ? k : best), 0);
        words[i] = words[i].replace(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u, '$1*$2*$3');
        out.push((end === '.' || end === '!' ? '▼ //' : end === ':' ? '► //' : end === '?' ? '▲ //' : '▲ /') + ' ' + words.join(' '));
      });
    });
    return out.join('\n');
  }

  TP.mock = {
    speechOn: false,
    /** Claude Code as the app finds it. `answer` replaces what the stand-in Claude writes. */
    claude: { installed: true, loggedIn: true, plan: 'max', answer: null, error: null, delay: 1200 },
    /** macOS permissions as the guide sees them: 'undetermined' | 'granted' | 'denied' | 'restricted'. */
    perms: { mic: 'undetermined', speech: 'undetermined' },
    /** Pretend the microphone heard this text (voice mode tests). */
    say(text) {
      if (this.speechOn) TP.native.emit({ type: 'speech', seg: 1, text, final: false });
    },
    async call(cmd, args) {
      switch (cmd) {
        case 'state.load':
          return localStorage.getItem(KEY) || '';
        case 'state.save':
          localStorage.setItem(KEY, args.json);
          return true;
        case 'folder.pick':
          return [DEMO];
        case 'library.scan': {
          const files = [];
          for (const folder of args.folders) {
            if (folder === TEXTS) Object.values(texts()).forEach((t) => files.push(t.file));
            if (folder !== DEMO) continue;
            SAMPLES.forEach((file, i) => {
              const dot = file.lastIndexOf('.');
              files.push({ path: folder + '/' + file, name: file.slice(0, dot), ext: file.slice(dot + 1), folder, dir: folder, mtime: Date.now() - i * 86400000, size: 1000 });
            });
          }
          return { files, missing: args.folders.filter((f) => f !== DEMO && f !== TEXTS), blocked: [] };
        }
        case 'script.read': {
          const own = texts()[args.path];
          if (own) return { kind: own.file.ext === 'html' ? 'html' : 'text', content: own.content };
          const url = args.path.startsWith('builtin:') ? 'builtin/' + args.path.slice(8) : '../../samples/' + args.path.split('/').pop();
          const res = await fetch(url);
          if (!res.ok) throw new Error('No se encuentra ' + url);
          const content = await res.text();
          return { kind: /\.html?$/.test(url) ? 'html' : 'text', content };
        }
        case 'skills.list': {
          const res = await fetch('../skills/guion-teleprom/SKILL.md');
          const content = res.ok ? await res.text() : '';
          const pick = (k) => (content.match(new RegExp('^' + k + ':\\s*(.*)$', 'm')) || [])[1] || '';
          return [{ id: 'guion-teleprom', name: pick('name') || 'guion-teleprom', description: pick('description'), files: ['SKILL.md', 'teleprom.py'], content }];
        }
        case 'text.save':
          return keep(TEXTS, args.title || 'Texto', 'txt', args.text);
        case 'script.saveAdapted': {
          const name = (args.source.split('/').pop() || 'Guion').replace(/\.[^.]+$/, '');
          // The demo folder is not a real one: adapted copies go with the app's texts.
          const file = keep(TEXTS + '/Adaptados con Claude', name, 'html', args.html);
          return { ...file, folder: TEXTS };
        }
        case 'text.trash': {
          const all = texts();
          delete all[args.path];
          localStorage.setItem(TEXTS_KEY, JSON.stringify(all));
          return true;
        }
        case 'claude.status':
          return { installed: this.claude.installed, loggedIn: this.claude.loggedIn, plan: this.claude.plan };
        case 'claude.login':
          await wait(this.claude.delay);
          this.claude.loggedIn = true;
          return { ok: true };
        case 'claude.run': {
          this.claude.stop = false;
          if (this.claude.error) return { ok: false, error: this.claude.error, detail: '' };
          const text = this.claude.answer || fakeMarks(args.prompt);
          const lines = text.split('\n');
          for (let i = 0; i < lines.length; i++) {
            if (this.claude.stop) return { ok: false, error: 'cancelled' };
            TP.native.emit({ type: 'claude-text', run: args.run, text: lines[i] + '\n' });
            await wait(this.claude.delay / lines.length);
          }
          return { ok: true, text };
        }
        case 'claude.cancel':
          this.claude.stop = true;
          return true;
        case 'skills.save':
          return '/demo/Descargas/' + args.id;
        case 'speech.start':
          this.speechOn = true;
          return { ok: true, onDevice: true };
        case 'speech.stop':
          this.speechOn = false;
          return true;
        case 'app.info':
          return { version: 'dev', statePath: 'localStorage › ' + KEY, textsPath: TEXTS, osMajor: this.osMajor || 15 };
        case 'permissions.status':
          return { ...this.perms };
        case 'permissions.request':
          this.perms[args.kind] = 'granted';
          return { ...this.perms };
        case 'window.exitFullscreen':
          if (!document.fullscreenElement) return false;
          document.exitFullscreen();
          return true;
        case 'window.fullscreen':
          if (document.fullscreenElement) document.exitFullscreen();
          else document.documentElement.requestFullscreen().catch(() => {});
          return true;
        default:
          return true;
      }
    },
  };
})();
