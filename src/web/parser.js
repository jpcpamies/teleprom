// TeleProm web app · parser: turns any script file into one model the prompter can draw.
//
// Model:
//   { title, marked, sections: [ { emotion, label, intensity, note, title, lines: [
//       { words: [{ t, e }], arrow: 'up'|'down'|'hold'|'peak'|null, pause: 0..3, gap: 0..2 } ] } ] }
//
// Understood formats ("musicalidad", Jordi Querol's technique):
//   · TeleProm HTML   <section data-emotion data-intensity data-note> <p data-arrow data-pause>text <b>apoyo</b></p>
//   · Skill HTML      inline-styled <p> ending in ▲ ▼ ► ▲▲ and / // ///, sections opened by "◆ EMOCIÓN ●●○ · nota ◆"
//   · Marked Markdown "## EMOCIÓN 2 | nota" and "▲ / texto con *apoyo*"
//   · Safe TXT        "◆ EMOCIÓN ●●○ · nota ◆" and "texto con APOYO ▲ /"
//   · Anything else   one line per paragraph or line break; bold (or *asterisks*) is the word to lean on
(function () {
  const TP = window.TP;

  /** Emotions of the technique: colour on paper / on dark, and how they bend the karaoke pace. */
  TP.EMOTIONS = {
    curiosidad: { label: 'CURIOSIDAD', paper: '#7B1FA2', dark: '#CE93D8', tempo: 1.0, pause: 1.0 },
    cercania: { label: 'CERCANÍA', paper: '#00838F', dark: '#4DD0E1', tempo: 0.96, pause: 1.0 },
    conviccion: { label: 'CONVICCIÓN', paper: '#AD1457', dark: '#F48FB1', tempo: 0.9, pause: 1.35 },
    claridad: { label: 'CLARIDAD', paper: '#8D6E00', dark: '#FFD54F', tempo: 1.08, pause: 0.9 },
    complicidad: { label: 'COMPLICIDAD', paper: '#4E342E', dark: '#BCAAA4', tempo: 0.97, pause: 1.1 },
    calidez: { label: 'CALIDEZ', paper: '#00695C', dark: '#80CBC4', tempo: 0.88, pause: 1.2 },
    ilusion: { label: 'ILUSIÓN', paper: '#6A1B9A', dark: '#E1BEE7', tempo: 1.08, pause: 0.9 },
    empatia: { label: 'EMPATÍA', paper: '#37474F', dark: '#B0BEC5', tempo: 0.92, pause: 1.2 },
    urgencia: { label: 'URGENCIA', paper: '#B71C1C', dark: '#EF9A9A', tempo: 1.15, pause: 0.75 },
    serenidad: { label: 'SERENIDAD', paper: '#455A64', dark: '#90A4AE', tempo: 0.86, pause: 1.3 },
  };

  const ARROWS = { '▲▲': 'peak', '▲': 'up', '▼': 'down', '►': 'hold', '▶': 'hold', '▸': 'hold' };
  const ARROW_NAMES = { up: 'up', sube: 'up', down: 'down', baja: 'down', hold: 'hold', sostiene: 'hold', peak: 'peak', pico: 'peak' };
  const A = '(▲▲|▲|▼|►|▶|▸)';
  const RE_LEAD = new RegExp('^\\s*' + A + '\\s*(/{1,3})?\\s+(?=\\S)');
  const RE_TRAIL = new RegExp('\\s*' + A + '\\s*(/{1,3})?\\s*$');
  const RE_TRAIL_PAUSE = /\s+(\/{1,3})\s*$/;
  // "◆ CERCANÍA ●●○ · calma ◆"   or   "## CERCANÍA 2 | calma"
  const RE_EMO_DIAMOND = /^\s*◆\s*([^●○◆·|0-9]+?)\s*([●○]{1,3}|[123])?\s*(?:[·|]\s*(.*?))?\s*◆?\s*$/;
  const RE_EMO_HASH = /^\s*#{1,6}\s*([A-ZÁÉÍÓÚÜÑÇ][A-ZÁÉÍÓÚÜÑÇ ]*?)\s+([123])\s*(?:[|·]\s*(.*?))?\s*$/;
  const RE_HEADING = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/;

  function emotionHeader(text) {
    const diamond = RE_EMO_DIAMOND.exec(text);
    const m = diamond || RE_EMO_HASH.exec(text);
    if (!m) return null;
    const label = m[1].trim();
    const key = TP.norm(label);
    // "## PARTE 2" is a plain heading, not an emotion: a # line needs a known emotion or a note.
    if (!diamond && !TP.EMOTIONS[key] && !m[3]) return null;
    let intensity = 2;
    if (m[2]) intensity = /[123]/.test(m[2]) ? Number(m[2]) : (m[2].match(/●/g) || []).length || 2;
    return { type: 'emotion', emotion: TP.EMOTIONS[key] ? key : null, label: label.toUpperCase(), intensity, note: (m[3] || '').trim() };
  }

  // ---------- blocks ----------
  // Every format is first reduced to blocks:
  //   {type:'line', runs:[{text,bold}], arrow?, pause?}   {type:'blank'}
  //   {type:'emotion', …}   {type:'title', text}

  const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'TR', 'PRE', 'UL', 'OL', 'HEADER', 'FOOTER', 'MAIN', 'BODY', 'TABLE', 'TBODY', 'DT', 'DD', 'FIGCAPTION', 'ASIDE']);
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'HEAD', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'IFRAME', 'OBJECT', 'LEGEND']);

  function isBold(el, inherited) {
    const tag = el.tagName;
    if (tag === 'B' || tag === 'STRONG' || tag === 'MARK') return true;
    const w = el.style && el.style.fontWeight;
    if (w) return w === 'bold' || w === 'bolder' || Number(w) >= 600;
    return inherited;
  }

  function htmlBlocks(doc) {
    const blocks = [];
    let runs = [];
    let lineAttrs = null;
    const flush = (allowBlank) => {
      const text = runs.map((r) => r.text).join('');
      if (text.trim()) blocks.push({ type: 'line', runs, ...(lineAttrs || {}) });
      else if (allowBlank) blocks.push({ type: 'blank' });
      runs = [];
    };
    const walk = (node, bold) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          const text = child.nodeValue.replace(/\s+/g, ' ');
          if (text) runs.push({ text, bold });
          continue;
        }
        if (child.nodeType !== 1 || SKIP_TAGS.has(child.tagName)) continue;
        const tag = child.tagName;
        if (child.hidden || child.getAttribute('aria-hidden') === 'true' || child.hasAttribute('data-teleprom-skip')) continue;
        if (tag === 'BR') {
          flush(true);
          continue;
        }
        if (tag === 'HR') {
          flush(false);
          blocks.push({ type: 'blank' }, { type: 'blank' });
          continue;
        }
        if (BLOCK_TAGS.has(tag)) {
          flush(false);
          if (tag === 'SECTION' && child.hasAttribute('data-emotion')) {
            const raw = child.getAttribute('data-emotion') || '';
            const key = TP.norm(raw);
            blocks.push({
              type: 'emotion',
              emotion: TP.EMOTIONS[key] ? key : null,
              label: (TP.EMOTIONS[key] ? TP.EMOTIONS[key].label : raw).toUpperCase(),
              intensity: TP.clamp(Number(child.getAttribute('data-intensity')) || 2, 1, 3),
              note: child.getAttribute('data-note') || '',
            });
          }
          if (/^H[1-6]$/.test(tag)) {
            const text = child.textContent.replace(/\s+/g, ' ').trim();
            if (text) blocks.push(emotionHeader(text) || { type: 'title', text, level: Number(tag[1]) });
            continue;
          }
          const saved = lineAttrs;
          if (child.hasAttribute('data-arrow') || child.hasAttribute('data-pause')) {
            lineAttrs = {
              arrow: ARROW_NAMES[(child.getAttribute('data-arrow') || '').toLowerCase()] || null,
              pause: TP.clamp(Number(child.getAttribute('data-pause')) || 0, 0, 3),
              explicit: true,
            };
          }
          const before = blocks.length;
          walk(child, isBold(child, bold));
          flush(false);
          lineAttrs = saved;
          // An empty paragraph is a blank line (Word and PDF conversions rely on it).
          if (tag === 'P' && blocks.length === before) blocks.push({ type: 'blank' });
          continue;
        }
        walk(child, isBold(child, bold));
      }
    };
    walk(doc.body, false);
    flush(false);
    return blocks;
  }

  function inlineRuns(text) {
    // **bold**, __bold__ and *apoyo* become emphasised runs.
    const runs = [];
    // (No lookbehind: older WebKit versions do not parse it.)
    const re = /(\*\*|__)(\S(?:.*?\S)?)\1|\*(\S(?:[^*]*?\S)?)\*/g;
    let last = 0,
      m;
    while ((m = re.exec(text))) {
      if (m.index > last) runs.push({ text: text.slice(last, m.index), bold: false });
      runs.push({ text: m[2] || m[3], bold: true });
      last = re.lastIndex;
    }
    if (last < text.length) runs.push({ text: text.slice(last), bold: false });
    return runs;
  }

  function textBlocks(text) {
    const blocks = [];
    const lines = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').split('\n');
    // YAML front matter is not part of the script.
    if (lines[0] && lines[0].trim() === '---') {
      const end = lines.indexOf('---', 1);
      if (end > 0) lines.splice(0, end + 1);
    }
    for (const raw of lines) {
      const line = raw.replace(/\t/g, ' ');
      if (!line.trim()) {
        blocks.push({ type: 'blank' });
        continue;
      }
      const emo = emotionHeader(line);
      if (emo) {
        blocks.push(emo);
        continue;
      }
      const head = RE_HEADING.exec(line);
      if (head) {
        blocks.push({ type: 'title', text: head[2], level: head[1].length });
        continue;
      }
      if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        blocks.push({ type: 'blank' }, { type: 'blank' });
        continue;
      }
      blocks.push({ type: 'line', runs: inlineRuns(line.replace(/^\s*>\s?/, '')) });
    }
    return blocks;
  }

  // ---------- lines ----------

  function buildLine(block, opts) {
    // Flatten runs into text plus a per-character emphasis flag.
    let text = '';
    const bold = [];
    for (const r of block.runs) {
      for (const ch of r.text) {
        text += ch;
        bold.push(r.bold);
      }
    }
    const chars = Array.from(text);
    let start = 0,
      end = chars.length;
    let arrow = block.arrow || null,
      pause = block.pause || 0,
      marked = !!block.explicit;

    const joined = chars.join('');
    let m = RE_LEAD.exec(joined);
    if (m) {
      arrow = ARROWS[m[1]];
      pause = m[2] ? m[2].length : pause;
      start = Array.from(m[0]).length;
      marked = true;
    }
    let rest = chars.slice(start, end).join('');
    m = RE_TRAIL.exec(rest);
    if (m && m.index > 0) {
      arrow = ARROWS[m[1]];
      pause = m[2] ? m[2].length : pause;
      end = start + Array.from(rest.slice(0, m.index)).length;
      marked = true;
    } else if ((m = RE_TRAIL_PAUSE.exec(rest)) && m.index > 0) {
      pause = m[1].length;
      end = start + Array.from(rest.slice(0, m.index)).length;
      marked = true;
    }

    const words = [];
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(chars[i])) i++;
      if (i >= end) break;
      let j = i,
        emph = false,
        letters = 0,
        boldLetters = 0;
      while (j < end && !/\s/.test(chars[j])) {
        if (/[\p{L}\p{N}]/u.test(chars[j])) {
          letters++;
          if (bold[j]) boldLetters++;
        }
        j++;
      }
      const t = chars.slice(i, j).join('');
      emph = letters > 0 && boldLetters * 2 >= letters;
      // Safe TXT: the word to lean on is written in CAPITALS.
      if (!emph && opts.capsEmphasis && /\p{Lu}{2,}/u.test(t) && t === t.toUpperCase() && t !== t.toLowerCase()) emph = true;
      // Some exporters put the closing punctuation in its own tag ("karaoke" + " ."):
      // it belongs to the word before it, it is not a word.
      if (!letters && words.length && /^[.,;:!?…»”’)\]]+$/.test(t)) words[words.length - 1].t += t;
      else words.push({ t, e: emph });
      i = j;
    }
    return { words, arrow, pause, gap: 0, marked };
  }

  const LEGEND = /Musicalidad del texto|el texto es exactamente|Negrita azul\s*=|pausa corta.*pausa larga|^\s*Emociones:.*▌/i;

  function assemble(blocks, opts) {
    const sections = [];
    let current = null;
    let blanks = 0;
    let marked = false;
    let docTitle = null;
    const section = (props) => {
      current = { emotion: null, label: null, intensity: 2, note: '', title: null, lines: [], ...props };
      sections.push(current);
    };
    const lastLine = () => {
      for (let s = sections.length - 1; s >= 0; s--) {
        const lines = sections[s].lines;
        if (lines.length) return lines[lines.length - 1];
      }
      return null;
    };
    for (const b of blocks) {
      if (b.type === 'blank') {
        blanks++;
        continue;
      }
      if (b.type === 'line') {
        const flat = b.runs.map((r) => r.text).join('');
        // The colour legend the skill prints at the top is not part of the script.
        if (/la voz sube/i.test(flat) && /la voz baja/i.test(flat)) continue;
        // Nor is the rest of that header (Word and RTF exports carry it as plain paragraphs).
        if (!lastLine() && LEGEND.test(flat)) continue;
        const emo = emotionHeader(flat.trim());
        if (emo) {
          b.type = 'emotion';
          Object.assign(b, emo);
        }
      }
      if (blanks) {
        const prev = lastLine();
        if (prev) prev.gap = Math.max(prev.gap, Math.min(2, blanks));
        blanks = 0;
      }
      if (b.type === 'emotion') {
        marked = true;
        section({ emotion: b.emotion, label: b.label, intensity: b.intensity, note: b.note });
        continue;
      }
      if (b.type === 'title') {
        if (!docTitle && b.level === 1 && !sections.some((s) => s.lines.length)) {
          docTitle = b.text;
          continue;
        }
        section({ title: b.text });
        continue;
      }
      if (!current) section({});
      const line = buildLine(b, opts);
      if (!line.words.length) continue;
      if (line.marked) marked = true;
      if (line.pause === 3) line.gap = Math.max(line.gap, 1);
      current.lines.push(line);
    }
    return { sections: sections.filter((s) => s.lines.length), marked, title: docTitle };
  }

  // ---------- public ----------

  /** Number of syllables of a word, good enough to pace Spanish and Catalan. */
  TP.syllables = function (word) {
    const n = TP.norm(word);
    if (!n) return 0;
    if (/^\d+$/.test(n)) return Math.max(2, n.length * 2);
    const groups = n.match(/[aeiou]+/g);
    if (!groups) return 1;
    let count = 0;
    for (const g of groups) {
      // Two strong vowels together are two syllables (a-é-re-o); with a weak one they stay together.
      const strong = (g.match(/[aeo]/g) || []).length;
      count += Math.max(1, strong);
    }
    return count;
  };

  /**
   * raw: {kind: 'html'|'text', content}. Returns the model (see top of file).
   */
  TP.parseScript = function (raw, fallbackTitle) {
    let blocks,
      title = null;
    const opts = { capsEmphasis: false };
    if (raw.kind === 'html') {
      const doc = new DOMParser().parseFromString(raw.content, 'text/html');
      const t = doc.querySelector('title');
      if (t && t.textContent.trim()) title = t.textContent.trim().replace(/^Musicalidad del texto\s*·\s*/i, '');
      blocks = htmlBlocks(doc);
    } else {
      blocks = textBlocks(raw.content);
      // Capitals only mean "lean on this word" in files that carry the arrows.
      opts.capsEmphasis = /[▲▼►]/.test(raw.content) && !/\*\S/.test(raw.content);
    }
    const model = assemble(blocks, opts);
    model.title = model.title || title || fallbackTitle || 'Guion';
    let words = 0;
    for (const s of model.sections) for (const l of s.lines) words += l.words.length;
    model.wordCount = words;
    return model;
  };
})();
