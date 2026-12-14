"""Build data/game/partner-recommendations.json from Sproot's "Partner Info" tab and Prydwen's
archived character pages.

Usage (from the project folder):
  py -I scripts/data-extraction/build_partner_recommendations.py . <prydwen txt dir>

Inputs
  data/sources/sproot/partner-info.csv   Sproot's Nightmare Spreadsheet, tab "Partner Info" (CSV export)
  data/game/partners.json                partner ids and names
  data/game/characters.json              character ids, names, classes
  <prydwen txt dir>                      html2text output of archived Prydwen character pages
  data/sources/curated/prydwen-manual-profiles.json  Prydwen partner picks copied by the owner (characters without an archived page)

Sproot is the primary source, Prydwen secondary. Everything here is community opinion.
"""
import csv
import json
import os
import re
import sys

ROOT = sys.argv[1]
PRYDWEN_DIR = sys.argv[2] if len(sys.argv) > 2 else None


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


partners = load("data/game/partners.json")["partners"]
characters = load("data/game/characters.json")["characters"]
partner_by_norm = {norm(p["name"]): p["id"] for p in partners}
# Spellings used by the sources.
PARTNER_ALIASES = {"serenthia": "serithea", "westmaccot": "westmacott", "ritochika": "ritochka", "lilian": "lillian"}
for a, real in PARTNER_ALIASES.items():
    partner_by_norm[a] = partner_by_norm[norm(real)]
char_by_norm = {norm(c["name"]): c for c in characters}
CHAR_ALIASES = {"serenial": "sereniel", "magn": "magna", "babybell": "maribell", "adhd": "adelheid"}
for a, real in CHAR_ALIASES.items():
    char_by_norm[a] = char_by_norm[real]
# The sheet lists "Lillian" a second time under Vanguard, but the text describes Rachel's kit;
# that entry is kept as a note but not attached to either partner.
AMBIGUOUS = {("vanguard", "lillian")}

problems = []
GAME_ONLY = set(load("data/sources/curated/team-roles.json").get("gameOnly", []))

# ---------------------------------------------------------------- Sproot
rows = list(csv.reader(open(os.path.join(ROOT, "data/sources/sproot/partner-info.csv"), encoding="utf-8")))
sproot_comments = []  # {partnerId, section, comment}
section = None
i = 0
while i < len(rows):
    row = rows[i] + [""] * 5
    names = [row[1].strip(), row[3].strip()]
    heading = next((c.strip() for c in row if c.strip().endswith("Partners")), None)
    if heading:
        # Section heading rows (the first rows are a table of contents; the last heading wins).
        if not any(n and not n.endswith("Partners") for n in names):
            section = heading.replace("Partners", "").strip().lower()
            i += 1
            continue
    if any(names) and i + 1 < len(rows):
        nxt = rows[i + 1] + [""] * 5
        for name, comment in ((names[0], nxt[2]), (names[1], nxt[3])):
            if not name:
                continue
            if (section, norm(name)) in AMBIGUOUS:
                problems.append(f"Sproot lists '{name}' under {section}, but the text describes another partner; not applied.")
                continue
            pid = partner_by_norm.get(norm(name))
            if not pid:
                problems.append(f"Sproot partner name not recognised: {name}")
                continue
            sproot_comments.append({"partnerId": pid, "section": section, "comment": comment.strip()})
        i += 2
        continue
    i += 1

recs = {c["id"]: [] for c in characters}
for entry in sproot_comments:
    text = entry["comment"]
    first = text.splitlines()[0] if text else ""
    for m in re.finditer(r"([A-Z][A-Za-z ]+?)'s Sig Partner", text):
        who = norm(m.group(1).split()[-1])
        ch = char_by_norm.get(who)
        if not ch:
            problems.append(f"Sproot: signature partner for unknown character '{m.group(1)}'")
            continue
        recs[ch["id"]].append({"partnerId": entry["partnerId"], "source": "sproot-sheet", "kind": "signature", "note": "Signature partner (Sproot's spreadsheet)"})
    m = re.search(r"\b(Controller|Hunter|Psionic|Ranger|Striker|Vanguard)\b[^\n]*?Standard", first)
    if m:
        cls = m.group(1).lower()
        for c in characters:
            # Sproot has not covered a gameOnly character (Dahlia, 2026-12-01), so a class-wide Sproot pick is not offered for her.
            if c["class"] == cls and c["id"] not in GAME_ONLY:
                recs[c["id"]].append({"partnerId": entry["partnerId"], "source": "sproot-sheet", "kind": "class-standard", "note": f"Standard pick for {cls.title()} characters (Sproot's spreadsheet)"})

# ---------------------------------------------------------------- Prydwen
prydwen_count = 0
if PRYDWEN_DIR:
    for c in characters:
        path = os.path.join(PRYDWEN_DIR, f"chaos-zero-nightmare_characters_{c['id']}.txt")
        if not os.path.exists(path):
            continue
        lines = [l.strip() for l in open(path, encoding="utf-8")]
        try:
            start = lines.index("Partners")
        except ValueError:
            continue
        rank = None
        value = None
        for line in lines[start + 1:]:
            if line in ("Equipment", "Memory Fragments", "Teams") or line.startswith("##"):
                break
            if re.fullmatch(r"\d+", line):
                rank = int(line)
            elif line.startswith("5 Turns"):
                value = line.replace("5 Turns", "").strip()
            else:
                m = re.fullmatch(r"(.+?) \( ?E(\d) ?\)", line)
                if m and rank is not None:
                    pid = partner_by_norm.get(norm(m.group(1)))
                    if not pid:
                        problems.append(f"Prydwen ({c['name']}): partner not recognised: {m.group(1)}")
                        continue
                    recs[c["id"]].append({
                        "partnerId": pid, "source": "prydwen-character-pages", "kind": "ranked",
                        "rank": rank, "ego": int(m.group(2)),
                        "note": f"#{rank}, simulated 5-turn damage {value} at E{m.group(2)} (100% = the reference partner)",
                    })
                    prydwen_count += 1
                    rank = None

# ------------------------------------- Prydwen pages copied by the owner on 2026-10-22
# data/sources/curated/prydwen-builds.json (parse_prydwen_pasted.py): newer than the archived pages,
# so it replaces their ranking wherever it has the character.
pasted = load("data/sources/curated/prydwen-builds.json")["characters"]
for cid, pb in pasted.items():
    recs[cid] = [r for r in recs[cid] if r["source"] != "prydwen-character-pages"]
    rank = 0
    for pr in pb["partners"]:
        if not pr["partnerId"]:
            problems.append(f"Prydwen ({cid}): partner {pr['name']} is not in partners.json yet; skipped")
            continue
        rank += 1
        perf = f", {pr['performance']:.2f}% damage (100% = the reference partner)" if pr["performance"] is not None else ""
        group = f" ({pr['group']})" if pr["group"] else ""
        recs[cid].append({
            "partnerId": pr["partnerId"], "source": "prydwen-character-pages", "kind": "ranked",
            "rank": rank, "ego": pr["ego"],
            # Facts only (no guide wording in the app, 2026-10-23).
            "note": f"#{rank} at E{pr['ego']}{group}{perf}",
        })

# ------------------------------------------- Prydwen picks copied by the owner
# For characters whose archived Prydwen page is missing (data/sources/curated/prydwen-manual-profiles.json).
manual =load("data/sources/curated/prydwen-manual-profiles.json")["characters"]
for cid, m in manual.items():
    if not m.get("partners") or any(r["source"] == "prydwen-character-pages" for r in recs[cid]):
        continue
    for i, pr in enumerate(m["partners"]):
        recs[cid].append({
            "partnerId": pr["partnerId"], "source": "prydwen-character-pages", "kind": "ranked",
            "rank": i + 1, "ego": int(pr["ego"].lstrip("E")),
            "note": f"#{i + 1} at {pr['ego']} ({pr['role']}): {pr['comment']}",
        })

# ------------------------------------------- the game's own pairings (2026-12-01)
# Prydwen and Sproot have not covered Dahlia yet (the owner, 2026-12-01), so her partner is the game's own: Edelyn (30139) is a Hunter partner whose
# passive and Ego card are keyed on Bind and Justice Attack cards (Dahlia's kit), and the game's supporter text calls her Dahlia's adjutant.
# Marked as the game's, not a guide's. Add the guides' picks when Prydwen or Sproot cover Dahlia.
GAME_SIGNATURES = {"dahlia": "edelyn"}
for cid, pid in GAME_SIGNATURES.items():
    recs[cid].append({"partnerId": pid, "source": "game-files", "kind": "signature",
                      "note": "Signature partner by the game's own data (not a guide's pick): her passive and Ego card are built on Bind and Justice Attack cards, and the game calls her Dahlia's adjutant"})

SOURCE_ORDER = {"sproot-sheet": 0, "prydwen-character-pages": 1, "game-files": 2}
KIND_ORDER = {"signature": 0, "ranked": 1, "class-standard": 2}
for cid in recs:
    recs[cid].sort(key=lambda r: (SOURCE_ORDER[r["source"]], KIND_ORDER[r["kind"]], r.get("rank", 0)))

out = {
    "description": "Partner recommendations (community opinion). Sproot's Nightmare Spreadsheet 'Partner Info' tab is the primary source (retrieved 2026-10-12); Prydwen character-page partner rankings are secondary (copied from prydwen.gg by the owner on 2026-10-22).",
    # Sproot's partner comments stay in the private source CSV (no guide wording in the app, 2026-10-23).
    "partnerComments": [],
    "byCharacter": recs,
    "unresolved": problems,
}
with open(os.path.join(ROOT, "data/game/partner-recommendations.json"), "w", encoding="utf-8", newline="\n") as fh:
    json.dump(out, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print(f"sproot partner comments: {len(sproot_comments)}; prydwen ranked entries: {prydwen_count}")
print(f"characters with any recommendation: {sum(1 for v in recs.values() if v)} / {len(recs)}")
for p in problems:
    print("NOTE:", p)
