#!/usr/bin/env python3
"""Turn a marked script (.md) into a TeleProm script (.html).

Usage:
    python3 teleprom.py MARCADO.md [ORIGINAL.txt] [-o SALIDA.html] [--titulo "Título"]

MARCADO.md is the intermediate file of the skill:

    ## CERCANÍA 2 | calma, sonriendo, de tú a tú
    ▲ / Y *antes* de que la veas,
    ▼ // te quiero explicar *por qué*.

When ORIGINAL.txt is given, the words of both files must be identical (only line
breaks and spaces may differ). If they are not, nothing is written and the first
difference is printed: the skill never rewrites the text.

Only the Python standard library is used.
"""
import argparse
import html
import re
import sys
import unicodedata
from pathlib import Path

ARROWS = {"▲▲": "peak", "▲": "up", "▼": "down", "►": "hold", "▶": "hold"}
EMOTIONS = {
    "curiosidad", "cercania", "conviccion", "claridad", "complicidad",
    "calidez", "ilusion", "empatia", "urgencia", "serenidad",
}
RE_EMOTION = re.compile(r"^#{1,6}\s*([^\d|·]+?)\s+([123])\s*(?:[|·]\s*(.*?))?\s*$")
RE_LINE = re.compile(r"^(▲▲|▲|▼|►|▶)\s*(/{1,3})?\s+(.*\S)\s*$")
RE_EMPH = re.compile(r"\*(\S(?:[^*]*?\S)?)\*")

STYLE = """
body{margin:0;padding:6vh 7vw 40vh;background:#000;color:#fff;font:500 42px/1.62 -apple-system,'Helvetica Neue',Arial,sans-serif}
section{margin:0 0 1.2em;padding-left:.5em;border-left:.15em solid #c9b8ff}
section::before{content:"◆ " attr(data-emotion) " " attr(data-intensity) " · " attr(data-note);display:block;margin-bottom:.7em;font-size:.46em;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#c9b8ff}
p{margin:0}
p[data-pause="3"]{margin-bottom:.85em}
b{color:#8eb8ff;font-weight:750}
p::after{font-size:.7em;font-weight:700;margin-left:.3em}
p[data-arrow=up]::after{content:"▲ " attr(data-mark);color:#66bb6a}
p[data-arrow=down]::after{content:"▼ " attr(data-mark);color:#ffa040}
p[data-arrow=hold]::after{content:"► " attr(data-mark);color:#bdbdbd}
p[data-arrow=peak]::after{content:"▲▲ " attr(data-mark);color:#ff5252}
""".strip()


def key(name: str) -> str:
    """Emotion name without accents, lowercase: CERCANÍA → cercania."""
    flat = unicodedata.normalize("NFD", name.strip().lower())
    return "".join(c for c in flat if unicodedata.category(c) != "Mn")


def words(text: str) -> list:
    return text.split()


def parse(marked: str):
    """Returns (sections, plain_lines). A section is (emotion, intensity, note, lines)."""
    sections, plain = [], []
    current = None
    blanks = 0
    for number, raw in enumerate(marked.splitlines(), 1):
        line = raw.strip()
        if not line:
            blanks += 1
            continue
        m = RE_EMOTION.match(line)
        if m:
            current = {"emotion": m.group(1).strip(), "intensity": int(m.group(2)), "note": (m.group(3) or "").strip(), "lines": []}
            sections.append(current)
            blanks = 0
            continue
        m = RE_LINE.match(line)
        if not m:
            sys.exit(f"Línea {number}: falta la flecha al principio (▲ ▼ ► ▲▲) → {line!r}")
        if current is None:
            current = {"emotion": "", "intensity": 2, "note": "", "lines": []}
            sections.append(current)
        if blanks and current["lines"]:
            # A blank line closes the paragraph: the line before breathes long.
            current["lines"][-1]["pause"] = 3
        blanks = 0
        text = m.group(3)
        current["lines"].append({"arrow": ARROWS[m.group(1)], "pause": len(m.group(2) or ""), "text": text})
        plain.append(RE_EMPH.sub(r"\1", text))
    for section in sections:
        if section["lines"]:
            section["lines"][-1]["pause"] = 3
    return [s for s in sections if s["lines"]], plain


def check_identical(plain_lines: list, original: str) -> None:
    ours, theirs = words(" ".join(plain_lines)), words(original)
    for i, (a, b) in enumerate(zip(ours, theirs)):
        if a != b:
            context = " ".join(theirs[max(0, i - 4): i + 5])
            sys.exit(f"El texto NO es idéntico al original.\n  palabra {i + 1}: marcado «{a}» · original «{b}»\n  contexto: …{context}…")
    if len(ours) != len(theirs):
        longer = "marcado" if len(ours) > len(theirs) else "original"
        sys.exit(f"El texto NO es idéntico: el {longer} tiene {abs(len(ours) - len(theirs))} palabras más al final.")


def render(sections: list, title: str) -> str:
    out = [
        "<!doctype html>",
        '<html lang="es">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="generator" content="TeleProm · guion v1">',
        f"<title>{html.escape(title)}</title>",
        f"<style>\n{STYLE}\n</style>",
        "</head>",
        "<body>",
    ]
    for s in sections:
        emotion = key(s["emotion"]) if s["emotion"] else ""
        if emotion and emotion not in EMOTIONS:
            print(f"Aviso: «{s['emotion']}» no es una de las diez emociones; se mostrará sin color propio.", file=sys.stderr)
        attrs = f' data-emotion="{html.escape(emotion or "neutra")}" data-intensity="{s["intensity"]}" data-note="{html.escape(s["note"], quote=True)}"'
        out.append(f"<section{attrs}>")
        for line in s["lines"]:
            body = RE_EMPH.sub(lambda m: f"<b>{m.group(1)}</b>", html.escape(line["text"], quote=False))
            mark = "/" * line["pause"]
            out.append(f'  <p data-arrow="{line["arrow"]}" data-pause="{line["pause"]}" data-mark="{mark}">{body}</p>')
        out.append("</section>")
    out += ["</body>", "</html>", ""]
    return "\n".join(out)


def main() -> None:
    ap = argparse.ArgumentParser(description="Convierte un guion marcado (.md) en un guion de TeleProm (.html).")
    ap.add_argument("marcado", type=Path)
    ap.add_argument("original", type=Path, nargs="?", help="texto original, para comprobar que no ha cambiado ni una palabra")
    ap.add_argument("-o", "--salida", type=Path)
    ap.add_argument("--titulo")
    args = ap.parse_args()

    sections, plain = parse(args.marcado.read_text(encoding="utf-8"))
    if not sections:
        sys.exit("El archivo marcado no tiene ninguna línea de guion.")
    if args.original:
        check_identical(plain, args.original.read_text(encoding="utf-8"))
    out = args.salida or args.marcado.with_suffix(".html")
    title = args.titulo or out.stem.replace("_", " ").replace("-", " ")
    out.write_text(render(sections, title), encoding="utf-8")
    lines = sum(len(s["lines"]) for s in sections)
    checked = "texto idéntico al original (comprobado)" if args.original else "sin comprobar contra el original"
    print(f"{out} · {len(sections)} secciones · {lines} líneas · {checked}")


if __name__ == "__main__":
    main()
