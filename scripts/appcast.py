#!/usr/bin/env python3
"""Writes the appcast: the small feed an installed TeleProm reads to learn there is a new version.

Called by scripts/release.sh once the disk image exists and is signed. The feed holds one
item, the version being released: its numbers, where to download it, its EdDSA signature
and its notes, taken from that version's section of CHANGELOG.md.
"""
import argparse
import html
import re
import sys
from email.utils import formatdate


def notes_for(changelog, version):
    """The lines under `## <version> …`, up to the next `## ` heading."""
    lines, inside = [], False
    for line in changelog.splitlines():
        if line.startswith("## "):
            if inside:
                break
            inside = re.match(r"## %s(\s|$)" % re.escape(version), line) is not None
        elif inside:
            lines.append(line)
    return lines if inside or lines else None


def inline(text):
    """The little Markdown the changelog uses inside a line: `code`, **bold** and [links](url)."""
    text = html.escape(text, quote=False)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    return re.sub(r"\[([^\]]+)\]\((https?://[^)\s]+)\)", r'<a href="\2">\1</a>', text)


def to_html(lines):
    out, in_list = [], False
    for line in lines:
        line = line.strip()
        item = line[2:] if line.startswith("- ") else None
        if in_list and item is None:
            out.append("</ul>")
            in_list = False
        if item is not None:
            if not in_list:
                out.append("<ul>")
                in_list = True
            out.append("<li>%s</li>" % inline(item))
        elif line:
            out.append("<p>%s</p>" % inline(line))
    if in_list:
        out.append("</ul>")
    return "\n".join(out)


STYLE = "<style>body{font:13px -apple-system,sans-serif;line-height:1.45}ul{padding-left:18px}li{margin:0 0 7px}code{font-size:12px}</style>"

FEED = """<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>TeleProm</title>
    <link>{repo}</link>
    <description>Versiones de TeleProm</description>
    <language>es</language>
    <item>
      <title>TeleProm {version}</title>
      <pubDate>{date}</pubDate>
      <sparkle:version>{build}</sparkle:version>
      <sparkle:shortVersionString>{version}</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>{min_os}</sparkle:minimumSystemVersion>
      <sparkle:fullReleaseNotesLink>{repo}/blob/main/CHANGELOG.md</sparkle:fullReleaseNotesLink>
      <description><![CDATA[
{notes}
]]></description>
      <enclosure url="{url}" length="{length}" type="application/octet-stream" sparkle:edSignature="{signature}"/>
    </item>
  </channel>
</rss>
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("version", "build", "min-os", "repo", "url", "length", "signature", "changelog", "out"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()

    with open(args.changelog, encoding="utf-8") as f:
        lines = notes_for(f.read(), args.version)
    if not lines or not any(line.strip() for line in lines):
        sys.exit("error: %s has no notes under a '## %s' heading" % (args.changelog, args.version))
    notes = STYLE + "\n" + to_html(lines)
    if "]]>" in notes:
        sys.exit("error: the notes cannot contain ']]>'")

    feed = FEED.format(
        repo=html.escape(args.repo), version=html.escape(args.version), build=html.escape(args.build),
        min_os=html.escape(args.min_os), date=formatdate(usegmt=True), notes=notes,
        url=html.escape(args.url), length=html.escape(args.length), signature=html.escape(args.signature),
    )
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(feed)


if __name__ == "__main__":
    main()
