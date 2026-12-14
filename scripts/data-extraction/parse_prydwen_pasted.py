"""Parse Prydwen build sections the owner copied from prydwen.gg into Notepad (2026-10-22).

Usage (from the project folder):
    py -I scripts/data-extraction/parse_prydwen_pasted.py . <dir with "First 10.txt" ...>

Writes data/sources/curated/prydwen-builds.json: per character the partner ranking,
Memory Fragment options (Default/Specialist, with Prydwen's performance % where given),
stat profiles (main stats per slot, substats, the guide's stat-goal paragraph) and the
Potential priority line. Stat goals (character-screen breakpoints) are typed by hand into
data/game/stat-goals.json from the "statNotes" kept here.

The copied text has a fixed shape per character:
    [Name] / Partners / <Name> Best Partners / [group] / Partner(Performance)Notes /
    entries: "NameName", "E4", ["123.70%"], note or "-"
    Memory Fragments / <Name> Fragment Ranking / Default|Specialist / Set(Performance)Notes /
    options: ("Set", "Set [N-PC]")+, ["Flex"], ["100.00%"], note
    Main Stats / <Name> Stats[ — Profile] / Ideal / v / Desire / v / Imagination / v / Substats / v / notes
    Investment / <Name> Potential Priority / ...
It fails loudly on anything unexpected.
"""
import json
import os
import re
import sys

ROOT = sys.argv[1]
SRC = sys.argv[2]
FILES = ["First 10.txt", "Second 10.txt", "Third 10.txt", "Final 9.txt"]


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


chars = {norm(c["name"]): c["id"] for c in load("data/game/characters.json")["characters"]}
partners = {norm(p["name"]): p["id"] for p in load("data/game/partners.json")["partners"]}
for a, real in {"lilian": "lillian", "serenthia": "serithea", "westmaccot": "westmacott"}.items():
    if norm(real) in partners:
        partners[a] = partners[norm(real)]

PCT = re.compile(r"^\d+(\.\d+)?%$")
SET_PC = re.compile(r"^(.+?) \[(\d)-PC\]$")
EGO = re.compile(r"^E\d$")


UNKNOWN = set()  # partners not in data/game/partners.json yet (kept by name)


def doubled(line):
    n = len(line)
    return n % 2 == 0 and n > 0 and line[: n // 2] == line[n // 2:]


def split_chars(text):
    blocks = re.split(r"^\[([^\]]+)\]\s*$", text, flags=re.M)
    out = []
    for i in range(1, len(blocks), 2):
        out.append((blocks[i].strip(), blocks[i + 1]))
    return out


def sections(lines):
    """Split a character's lines into (kind, lines) by the section headers."""
    out, cur = [], None
    for ln in lines:
        if ln in ("Partners", "Memory Fragments", "Main Stats", "Investment"):
            cur = (ln, [])
            out.append(cur)
        elif ln == "///":
            continue
        elif cur is not None:
            cur[1].append(ln)
    return out


def parse_partners(name, ls):
    res, group, i = [], None, 0
    while i < len(ls):
        ln = ls[i]
        if ln.endswith("Best Partners") or ln.startswith("Partner") and ln.endswith("Notes"):
            i += 1
            continue
        if doubled(ln) and i + 1 < len(ls) and EGO.match(ls[i + 1]):
            pname = ln[: len(ln) // 2]
            pid = partners.get(norm(pname))
            if not pid:
                UNKNOWN.add(pname)
            ego = int(ls[i + 1][1:])
            i += 2
            perf = None
            if i < len(ls) and PCT.match(ls[i]):
                perf = float(ls[i].rstrip("%"))
                i += 1
            note = ""
            if i < len(ls) and not (doubled(ls[i]) and i + 1 < len(ls) and EGO.match(ls[i + 1])):
                note = "" if ls[i] == "-" else ls[i]
                i += 1
            res.append({"partnerId": pid, "name": pname, "ego": ego, "performance": perf, "group": group, "note": note})
            continue
        group = ln  # a group label such as "Support" or "DPS"
        i += 1
    return res


def parse_fragments(name, ls):
    res, group, i = [], None, 0
    while i < len(ls):
        ln = ls[i]
        if ln.endswith("Fragment Ranking") or ln.startswith("Set") and ln.endswith("Notes"):
            i += 1
            continue
        if i + 1 < len(ls) and SET_PC.match(ls[i + 1]) and SET_PC.match(ls[i + 1]).group(1) == ln:
            sets = []
            while i + 1 < len(ls) and SET_PC.match(ls[i + 1]) and SET_PC.match(ls[i + 1]).group(1) == ls[i]:
                m = SET_PC.match(ls[i + 1])
                sets.append([m.group(1), int(m.group(2))])
                i += 2
            flex = 0
            while i < len(ls) and ls[i] == "Flex":
                flex += 1
                i += 1
            perf = None
            if i < len(ls) and PCT.match(ls[i]):
                perf = float(ls[i].rstrip("%"))
                i += 1
            note = ""
            if i < len(ls) and not (i + 1 < len(ls) and SET_PC.match(ls[i + 1])) and ls[i] not in ("Default", "Specialist"):
                note = ls[i]
                i += 1
            fixed = sum(n for _, n in sets)
            # "Flex" means the remaining pieces are free (Anika: one 2-PC set + "Flex" = 4 free pieces).
            if flex:
                flex = (6 - fixed) // 2
            if fixed + 2 * flex != 6 or (fixed < 6 and not flex):
                raise SystemExit(f"{name}: set option adds up to {fixed} pieces: {sets} flex {flex}")
            res.append({"group": group, "sets": sets, "flex": flex, "performance": perf, "note": note})
            continue
        if ln in ("Default", "Specialist") or len(ln) < 40:
            group = ln
            i += 1
            continue
        raise SystemExit(f"{name}: unexpected fragment line {ln!r}")
    return res


def parse_stats(name, ls):
    head = ls[0]
    m = re.match(r"^.+? Stats(?:\s+[—-]\s+(.+))?$", head)
    if not m:
        raise SystemExit(f"{name}: unexpected stats header {head!r}")
    prof = {"name": (m.group(1) or "").strip() or None}
    i = 1
    for key in ("Ideal", "Desire", "Imagination", "Substats"):
        if ls[i] != key:
            raise SystemExit(f"{name}: expected {key}, got {ls[i]!r}")
        prof[key.lower()] = ls[i + 1]
        i += 2
    prof["statNotes"] = ls[i:]
    return prof


def parse_investment(ls):
    lines = [l for l in ls if not l.endswith("Potential Priority")]
    prio = next((l for l in lines if ">" in l and len(l) < 160 and not re.match(r"^\d", l)), None)
    return prio


def main():
    out = {}
    for fn in FILES:
        with open(os.path.join(SRC, fn), encoding="utf-8") as fh:
            text = fh.read()
        for raw_name, body in split_chars(text):
            cid = chars.get(norm(raw_name))
            if not cid:
                raise SystemExit(f"Unknown character {raw_name!r} in {fn}")
            lines = [l.strip() for l in body.splitlines() if l.strip()]
            rec = {"file": fn, "partners": [], "setOptions": [], "profiles": [], "potentialPriority": None}
            for kind, ls in sections(lines):
                if kind == "Partners":
                    rec["partners"] += parse_partners(raw_name, ls)
                elif kind == "Memory Fragments":
                    rec["setOptions"] += parse_fragments(raw_name, ls)
                elif kind == "Main Stats":
                    rec["profiles"].append(parse_stats(raw_name, ls))
                elif kind == "Investment":
                    rec["potentialPriority"] = parse_investment(ls)
            if not rec["profiles"] or not rec["setOptions"] or not rec["partners"]:
                raise SystemExit(f"{raw_name}: missing a section ({len(rec['partners'])} partners, {len(rec['setOptions'])} set options, {len(rec['profiles'])} profiles)")
            out[cid] = rec
    doc = {
        "description": "Prydwen build sections (partners, Memory Fragments, main stats, substats, stat notes) copied by the owner from prydwen.gg on 2026-10-22 and parsed by parse_prydwen_pasted.py from reference/prydwen/pasted-2026-10-22. Replaces the archived Prydwen extract (mostly 2026-06) for builds. Community opinion.",
        "retrieved": "2026-10-22",
        "characters": out,
    }
    with open(os.path.join(ROOT, "data/sources/curated/prydwen-builds.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"characters: {len(out)}")
    if UNKNOWN:
        print("partners not in partners.json (kept by name):", ", ".join(sorted(UNKNOWN)))
    for cid, r in out.items():
        print(f"{cid}: partners {len(r['partners'])}, sets {len(r['setOptions'])}, profiles {[p['name'] for p in r['profiles']]}")


main()
