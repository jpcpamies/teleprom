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

  // Texts added with «+»: path → {file, content}.
  const texts = () => JSON.parse(localStorage.getItem(TEXTS_KEY) || '{}');
  const keep = (dir, name, ext, content) => {
    const all = texts();
    let path = dir + '/' + name + '.' + ext;
    for (let n = 2; all[path]; n++) path = dir + '/' + name + ' ' + n + '.' + ext;
    const file = { path, name: path.slice(dir.length + 1, -ext.length - 1), ext, folder: dir, dir, mtime: Date.now(), size: content.length };
    all[path] = { file, content };
    localStorage.setItem(TEXTS_KEY, JSON.stringify(all));
    return file;
  };
  TP.mock = {
    speechOn: false,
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
          if (own) return { kind: 'text', content: own.content };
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
        case 'text.trash': {
          const all = texts();
          delete all[args.path];
          localStorage.setItem(TEXTS_KEY, JSON.stringify(all));
          return true;
        }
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
