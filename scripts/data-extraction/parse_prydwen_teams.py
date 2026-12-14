"""Write data/sources/prydwen/teams.extract.json: the example teams on Prydwen's character pages (Decks & Teams tab).

Prydwen blocks automated access, so the pages are saved from a browser (one per character, after
the Teams section has loaded) and turned into text with html2text.py. Each team on a page reads:

    [img:Olga]  Olga  [img:Instinct]Instinct   (three members, each with their attribute)
    H2O Trio Carry                              (team name)
    T0.5                                        (Prydwen's team tier)

Only those three facts are kept, never descriptions or deck lists. The same team on several pages is
kept once, with every page it appeared on.

Usage (from the project folder):
    py -I scripts/data-extraction/html2text.py <folder of saved .htm pages> <txt folder>
    py -I scripts/data-extraction/parse_prydwen_teams.py <txt folder> . <retrieved date YYYY-MM-DD>
Then run build_teams.py, which merges it with Sproot's teams into data/game/teams.json.
"""
import json
import os
import re
import sys

ATTRS = ("Passion", "Order", "Justice", "Void", "Instinct")
ATTR_LINE = re.compile(r"^\[img:(%s)\]\1$" % "|".join(ATTRS))
TIER = re.compile(r"^T\d+(?:\.\d+)?$")


def key(s):
    return re.sub(r"[^a-z]", "", s.lower())


def main():
    src, root = sys.argv[1], sys.argv[2]
    retrieved = sys.argv[3] if len(sys.argv) > 3 else None
    with open(os.path.join(root, "data", "game", "characters.json"), encoding="utf-8") as fh:
        chars = json.load(fh)
    chars = chars.get("characters", chars)
    by_name = {key(c["name"]): c["id"] for c in chars}
    for c in chars:
        by_name.setdefault(key(c["id"]), c["id"])

    teams, unknown, pages = {}, set(), []
    for fn in sorted(os.listdir(src)):
        page = fn.split(".")[0]
        with open(os.path.join(src, fn), encoding="utf-8") as fh:
            lines = [l.strip() for l in fh if l.strip()]
        found = 0
        i = 0
        while i < len(lines):
            members = []
            j = i
            # A member: "[img:Name]", "Name", "[img:Attr]Attr".
            while j + 2 < len(lines) and lines[j] == f"[img:{lines[j + 1]}]" and ATTR_LINE.match(lines[j + 2]):
                members.append((lines[j + 1], ATTR_LINE.match(lines[j + 2]).group(1)))
                j += 3
            if len(members) >= 2 and j + 1 < len(lines) and TIER.match(lines[j + 1]):
                name, tier = lines[j], lines[j + 1]
                ids = [by_name.get(key(n)) for n, _ in members]
                if None in ids:
                    unknown.update(n for n, _ in members if not by_name.get(key(n)))
                else:
                    k = (name, tuple(ids))
                    t = teams.setdefault(k, {"name": name, "tier": tier, "members": ids, "pages": []})
                    if page not in t["pages"]:
                        t["pages"].append(page)
                    found += 1
                i = j + 2
            else:
                i += 1
        pages.append((page, found))

    out = sorted(teams.values(), key=lambda t: (float(t["tier"][1:]), t["name"]))
    doc = {
        "source": "prydwen-teams",
        "retrieved": retrieved,
        "note": "Example teams from the Decks & Teams tab of Prydwen's character pages (saved by the app owner): members, team name and Prydwen's team tier (T0 best). Pages listed in 'pagesWithoutTeams' were saved before their Teams section loaded.",
        "pagesWithoutTeams": [p for p, n in pages if n == 0],
        "teams": out,
    }
    dest = os.path.join(root, "data", "sources", "prydwen", "teams.extract.json")
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"{len(out)} teams from {sum(1 for _, n in pages if n)} pages -> {dest}")
    print("pages without teams:", ", ".join(doc["pagesWithoutTeams"]) or "none")
    if unknown:
        print("unknown names (team skipped):", ", ".join(sorted(unknown)))


if __name__ == "__main__":
    main()
