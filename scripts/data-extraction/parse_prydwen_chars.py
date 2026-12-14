"""Parse Prydwen CZN character page text (from html2text.py) into structured JSON.

Usage: py -I parse_prydwen_chars.py <txt_dir> <index_csv> [<index_csv2> ...] <out_json> <out_review_txt>
The index CSVs (from wayback-latest.ps1) supply the archive timestamp per page.
"""
import csv
import json
import os
import re
import sys

STAT_HEAD = re.compile(r"^Stats \(level (\d+)\)$")
PCT_LINE = re.compile(r"^(\d+(?:\.\d+)?)%$")
SET_LINE = re.compile(r"^(.+?) \[ ?(\d)-PC ?\]$")
INTRO = re.compile(
    r"is a (\d) \S+ character from the (\S+) class and (\S+) attribute(?: , who belongs to the (.+?) faction)?"
)
POT_STAT = re.compile(r"^\+?([\d.]+)/([\d.]+)% (.+?)\.?$")


def read_lines(path):
    with open(path, encoding="utf-8") as fh:
        return [ln.strip() for ln in fh.read().split("\n")]


def find(lines, value, start=0):
    for i in range(start, len(lines)):
        if lines[i] == value:
            return i
    return -1


def parse_potentials(lines):
    pots = []
    start = find(lines, "Potential")
    end = find(lines, "Manifest Ego (dupes)", start)
    if start < 0 or end < 0:
        return pots
    i = start + 1
    while i < end:
        m = re.match(r"^Potential (\d(?:-\d)?)$", lines[i])
        if m:
            name = lines[i - 2] if i >= 2 else ""
            desc = []
            j = i + 1
            while j < end and not re.match(r"^\d(?:-\d)?$", lines[j]):
                if lines[j]:
                    desc.append(lines[j])
                j += 1
            pots.append({"rank": m.group(1), "name": name, "desc": " ".join(desc)})
            i = j
        else:
            i += 1
    return pots


def parse_ego(lines):
    out = []
    start = find(lines, "Manifest Ego (dupes)")
    end = -1
    for i in range(max(start, 0), len(lines)):
        if STAT_HEAD.match(lines[i]):
            end = i
            break
    if start < 0 or end < 0:
        return out
    i = start + 1
    while i < end:
        m = re.match(r"^Manifest Ego (\d)$", lines[i])
        if m:
            desc = []
            j = i + 1
            while j < end and not re.match(r"^E \d$", lines[j]):
                if lines[j]:
                    desc.append(lines[j])
                j += 1
            out.append({"rank": "E" + m.group(1), "name": lines[i - 2], "desc": " ".join(desc)})
            i = j
        else:
            i += 1
    return out


def parse_stats(lines):
    for i, ln in enumerate(lines):
        m = STAT_HEAD.match(ln)
        if m:
            vals = {}
            j = i + 1
            while j < len(lines) and len(vals) < 3 and j < i + 20:
                if lines[j] in ("HP", "DEF", "ATK"):
                    k = j + 1
                    while k < len(lines) and not lines[k]:
                        k += 1
                    try:
                        vals[lines[j]] = float(lines[k])
                    except ValueError:
                        pass
                    j = k
                j += 1
            return {"level": int(m.group(1)), **vals}
    return None


def parse_fragments(lines):
    gear = find(lines, "Gear", find(lines, "Divine Epiphanies:") if find(lines, "Divine Epiphanies:") > 0 else 0)
    start = find(lines, "Memory Fragments", gear if gear > 0 else 0)
    if start < 0:
        return None, []
    end = find(lines, "Partners", start)
    block = lines[start:end if end > 0 else start + 200]
    res = {"loadouts": [], "statProfiles": [], "notes": [], "headings": []}
    i = 1
    cur = None
    heading = None
    mode = "loadouts"
    prof = None

    def new_loadout(rank=None, score=None):
        lo = {"heading": heading, "rank": rank, "relativeScore": score, "sets": [], "flex": 0, "comment": []}
        res["loadouts"].append(lo)
        return lo

    while i < len(block):
        ln = block[i]
        if not ln or ln.startswith("[img:"):
            i += 1
            continue
        if ln.startswith("The Memory Fragments & Equipment suggestions"):
            i += 1
            continue
        if ln == "Main and sub-stats":
            mode = "main"
            cur = None
            i += 1
            continue
        if mode == "loadouts":
            if ln.startswith("#####"):
                heading = ln.lstrip("#").strip()
                res["headings"].append(heading)
                cur = None
            elif PCT_LINE.match(ln):
                cur = new_loadout(score=float(PCT_LINE.match(ln).group(1)))
            elif re.match(r"^\d$", ln) or ln == "-":
                cur = new_loadout(rank=None if ln == "-" else int(ln))
            elif SET_LINE.match(ln):
                # A set line after comment text (or with no open loadout) starts a new unranked option.
                if cur is None or cur["comment"]:
                    cur = new_loadout()
                sm = SET_LINE.match(ln)
                cur["sets"].append({"name": sm.group(1).strip(), "pieces": int(sm.group(2))})
            elif ln == "Flex" and cur is not None:
                cur["flex"] += 1
            elif cur is not None:
                cur["comment"].append(ln)
            else:
                res["notes"].append(ln)
        else:
            if ln.startswith("#####"):
                prof = {"name": ln.lstrip("#").strip(), "mainStats": {}, "substats": None, "notes": []}
                res["statProfiles"].append(prof)
                i += 1
                continue
            if ln in ("Ideal", "Desire", "Imagination"):
                if prof is None:
                    prof = {"name": "General", "mainStats": {}, "substats": None, "notes": []}
                    res["statProfiles"].append(prof)
                j = i + 1
                while j < len(block) and not block[j]:
                    j += 1
                prof["mainStats"][ln] = block[j]
                i = j + 1
                continue
            if ln.startswith("Substats:"):
                rest = ln[len("Substats:"):].strip()
                if not rest:
                    j = i + 1
                    while j < len(block) and not block[j]:
                        j += 1
                    rest = block[j]
                    i = j
                prof["substats"] = rest
                i += 1
                continue
            if ln.startswith("In a lot of cases, flat sub-stats are better"):
                res["notes"].append(ln)
            elif prof is not None:
                prof["notes"].append(ln)
            else:
                res["notes"].append(ln)
        i += 1
    return res, block


def main():
    args = sys.argv[1:]
    txt_dir = args[0]
    out_json, out_review = args[-2], args[-1]
    stamps = {}
    for idx in args[1:-2]:
        with open(idx, encoding="utf-8-sig") as fh:
            for row in csv.DictReader(fh):
                stamps[row["file"]] = (row["timestamp"], row["url"])
    chars = []
    review = []
    for name in sorted(os.listdir(txt_dir)):
        if not name.startswith("chaos-zero-nightmare_characters_") or name.endswith("__slug.txt"):
            continue
        slug = name[len("chaos-zero-nightmare_characters_"):-len(".txt")]
        lines = read_lines(os.path.join(txt_dir, name))
        text = "\n".join(lines)
        intro = INTRO.search(text)
        upd = re.search(r"Last updated: ([^\n]+)", text)
        build_upd = re.search(r"Last build update\n+([^\n]+)", text)
        prof_upd = re.search(r"Last profile update\*\n+([^\n]+)", text)
        frag, block = parse_fragments(lines)
        ts, url = stamps.get(name[:-4], ("", ""))
        rec = {
            "slug": slug,
            "name": lines[find(lines, "Characters") + 4] if find(lines, "Characters") >= 0 else slug,
            "rarity": int(intro.group(1)) if intro else None,
            "class": intro.group(2) if intro else None,
            "attribute": intro.group(3) if intro else None,
            "faction": intro.group(4) if intro and intro.group(4) else None,
            "pageLastUpdated": upd.group(1).strip() if upd else None,
            "lastBuildUpdate": build_upd.group(1).strip() if build_upd else None,
            "lastProfileUpdate": prof_upd.group(1).strip() if prof_upd else None,
            "stats": parse_stats(lines),
            "potentials": parse_potentials(lines),
            "ego": parse_ego(lines),
            "fragments": frag,
            "archive": {"timestamp": ts, "url": url},
        }
        chars.append(rec)
        review.append(f"===== {slug} | {rec['rarity']} {rec['class']} {rec['attribute']} | updated {rec['pageLastUpdated']} | build {rec['lastBuildUpdate']} | stats {rec['stats']}")
        review.extend("    " + b for b in block if b and not b.startswith("[img:"))
    with open(out_json, "w", encoding="utf-8") as fh:
        json.dump(chars, fh, indent=1, ensure_ascii=False)
    with open(out_review, "w", encoding="utf-8") as fh:
        fh.write("\n".join(review))
    print(f"parsed {len(chars)} characters")
    for c in chars:
        f = c["fragments"] or {}
        los = f.get("loadouts", [])
        lo_desc = "; ".join(
            f"[{lo['heading'] or '-'}|r{lo['rank']}|{lo['relativeScore']}] " + "+".join(f"{s['name']}{s['pieces']}" for s in lo["sets"]) + (f"+flex{lo['flex']}" if lo["flex"] else "")
            for lo in los
        )
        profs = ", ".join(f"{p['name']}({len(p['mainStats'])}/{'S' if p['substats'] else '-'})" for p in f.get("statProfiles", []))
        print(f"{c['slug']:<11} {lo_desc}\n            profiles: {profs}")


if __name__ == "__main__":
    main()
