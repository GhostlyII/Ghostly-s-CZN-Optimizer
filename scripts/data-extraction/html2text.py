"""Convert archived HTML pages to readable text (one file per page).

Usage: py -I html2text.py <in_dir> <out_dir>
Skips <script>/<style>/<svg>/<noscript> contents, keeps image alt text (Prydwen
uses icons with alt text for stats/sets), and inserts newlines at block elements.
"""
import os
import sys
from html.parser import HTMLParser

BLOCK = {"p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "br", "section", "ul", "ol", "table", "td", "th"}
SKIP = {"script", "style", "svg", "noscript", "head"}


class Extractor(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.skip_depth = 0

    def handle_starttag(self, tag, attrs):
        if tag in SKIP:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in BLOCK:
            self.out.append("\n")
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.out.append("#" * int(tag[1]) + " ")
        if tag == "td" or tag == "th":
            self.out.append(" | ")
        if tag == "img":
            alt = dict(attrs).get("alt")
            if alt:
                self.out.append(f"[img:{alt}]")

    def handle_endtag(self, tag):
        if tag in SKIP:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth:
            return
        if tag in BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if self.skip_depth:
            return
        text = " ".join(data.split())
        if text:
            self.out.append(text + " ")


def convert(path):
    with open(path, "rb") as fh:
        raw = fh.read().decode("utf-8", errors="replace")
    ex = Extractor()
    ex.feed(raw)
    lines = [ln.strip() for ln in "".join(ex.out).split("\n")]
    collapsed = []
    for ln in lines:
        if ln or (collapsed and collapsed[-1]):
            collapsed.append(ln)
    return "\n".join(collapsed)


def main():
    in_dir, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    for name in sorted(os.listdir(in_dir)):
        src = os.path.join(in_dir, name)
        if not os.path.isfile(src) or name.endswith(".csv"):
            continue
        text = convert(src)
        with open(os.path.join(out_dir, name + ".txt"), "w", encoding="utf-8") as fh:
            fh.write(text)
        print(f"{name}: {len(text)} chars")


if __name__ == "__main__":
    main()
