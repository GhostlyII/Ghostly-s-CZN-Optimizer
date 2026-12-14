"""Write data/sources/czngg/characters.extract.json: level-1 and level-60 base stats and the
Potential stat nodes of every character, from czn.gg (DotGG).

czn.gg builds its character pages in the browser from DotGG's public data feed
(https://api.dotgg.gg/cgfw/getgacha?game=czn&type=characters). This reads the same feed and
keeps only the stat numbers; descriptions, guides and images are not copied.

Usage (from the project folder):
    py -I scripts/data-extraction/fetch_czngg_stats.py .                    download now
    py -I scripts/data-extraction/fetch_czngg_stats.py . --from-file FEED   use a saved copy of the feed
Then run build_game_data.py and `npm test`.
"""
import datetime
import json
import os
import sys
import urllib.request

FEED = "https://api.dotgg.gg/cgfw/getgacha?game=czn&type=characters"
NODE = {"HP%": "hpPct", "DEF%": "defPct", "ATK%": "atkPct", "CRate": "critRate", "CDmg": "critDmg"}


def block(b):
    return {"atk": b["atk"], "def": b["def"], "hp": b["hp"], "critRate": b["cri"], "critDmg": b["cri_dmg"]}


def main():
    root = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else "."
    if "--from-file" in sys.argv:
        path = sys.argv[sys.argv.index("--from-file") + 1]
        with open(path, encoding="utf-8") as fh:
            raw = json.load(fh)
        fetched = datetime.date.fromtimestamp(os.path.getmtime(path)).isoformat()
    else:
        req = urllib.request.Request(FEED, headers={"User-Agent": "CZNO-Optimizer data maintenance", "Referer": "https://czn.gg/characters/"})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = json.loads(r.read().decode("utf-8"))
        fetched = datetime.date.today().isoformat()
    if not isinstance(raw, list) or not raw:
        raise SystemExit("The feed did not return a list of characters.")

    out = []
    for c in raw:
        st = c.get("stats") or {}
        rec = {"czngg_id": str(c["id"]), "name": c["name"], "slug": c.get("slug"), "released": str(c.get("released")) == "1"}
        if not st.get("l1") or not st.get("l60"):
            out.append({**rec, "level1": None, "level60": None})
            continue
        nodes = {}
        for lvl, n in (st.get("nodes") or {}).items():
            if n not in NODE:
                raise SystemExit(f"{c['name']}: unknown Potential node stat {n!r}")
            nodes[lvl] = NODE[n]
        out.append({**rec, "levelGroup": st.get("level_group"), "level1": block(st["l1"]), "level60": block(st["l60"]), "potentialNodes": nodes})
    out.sort(key=lambda x: int(x["czngg_id"]))

    doc = {
        "source": "czngg",
        "url": "https://czn.gg/characters/",
        "feed": FEED,
        "fetched": fetched,
        "note": "Stat numbers only (level 1, level 60, Potential node stats). Characters without numbers on czn.gg have null stats.",
        "characters": out,
    }
    dest = os.path.join(root, "data", "sources", "czngg", "characters.extract.json")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"{len(out)} characters, {sum(1 for x in out if x['level60'])} with stats -> {dest}")


if __name__ == "__main__":
    main()
