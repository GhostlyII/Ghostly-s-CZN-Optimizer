"""Convert hub-czn api/game_data/partners.py into CZNO Optimizer's data/game/partners.json.

Usage: py -I convert_hubczn_partners.py <partners.py> <out.json> [data/sources/curated/game-screens.json]
The source file is parsed with `ast` (never executed). The optional third argument appends partners
typed from in-game screens that hub-czn does not have yet (e.g. Emilie, 30118).
"""
import ast
import json
import re
import sys

src_path, out_path = sys.argv[1], sys.argv[2]
tree = ast.parse(open(src_path, encoding="utf-8-sig").read())
consts = {}
for node in tree.body:
    if isinstance(node, (ast.Assign, ast.AnnAssign)):
        target = node.targets[0] if isinstance(node, ast.Assign) else node.target
        if isinstance(target, ast.Name) and target.id in ("PARTNERS", "PARTNER_BASE_STATS", "PARTNER_DEFAULT_ADD", "SSSR_ASCEND_PARTNERS"):
            consts[target.id] = ast.literal_eval(node.value)

STAT_MAP = {"ATK%": "atkPct", "DEF%": "defPct", "HP%": "hpPct", "CDmg": "critDmg", "CRate": "critRate", "Extra DMG%": "extraDmg"}


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


partners = []
for res_id, p in sorted(consts["PARTNERS"].items()):
    base = consts["PARTNER_BASE_STATS"].get(res_id)
    add = consts["PARTNER_DEFAULT_ADD"].get(res_id, {"atk": 0, "def": 0, "hp": 0})
    stats = []
    for k, vals in p.get("stats", {}).items():
        if k not in STAT_MAP:
            raise SystemExit(f"unknown stat {k} for {p['name']}")
        stats.append({"stat": STAT_MAP[k], "byLimitBreak": list(vals)})
    desc = p["passive_desc"]
    values = {k: list(v) for k, v in p.get("values", {}).items()}
    partners.append({
        "id": slug(p["name"]),
        "gameId": res_id,
        "name": p["name"],
        "rarity": p["grade"],
        "class": p["class"].lower(),
        "levelStatsL60": base,
        "fixedStats": add,
        "ascendHpOnly": res_id in consts["SSSR_ASCEND_PARTNERS"],
        "passive": {"name": p["passive_name"], "template": desc, "values": values},
        "statBonuses": stats,
        "ego": {"name": p["ego_name"], "cost": p["ego_cost"], "description": None if p["ego_desc"] == "TBD" else p["ego_desc"]},
        "portrait": f"faces/{res_id}.png",
        "sources": ["hub-czn"],
        "confidence": "single-source",
    })


def merge_screen_partners(partners, screens_path):
    """Append partners typed from in-game screens (newer than hub-czn's data); never override hub-czn entries."""
    with open(screens_path, encoding="utf-8") as fh:
        extra = json.load(fh).get("partners", [])
    known = {p["gameId"] for p in partners}
    for p in extra:
        if p["gameId"] in known:
            raise SystemExit(f"{p['name']} ({p['gameId']}) is now in hub-czn's data; remove it from game-screens.json")
        partners.append(p)


if len(sys.argv) > 3:
    merge_screen_partners(partners, sys.argv[3])

out = {
    "description": "Partner cards. Converted from hub-czn (MIT, github.com/sostenesfreitas/hub-czn, game_data/partners.py, last updated 2026-06-19), whose values come from the game client database. Partners released after June 2026 are missing.",
    "partners": partners,
}
with open(out_path, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(out, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print(f"wrote {len(partners)} partners; without L60 stats: {[p['name'] for p in partners if p['levelStatsL60'] is None]}")

