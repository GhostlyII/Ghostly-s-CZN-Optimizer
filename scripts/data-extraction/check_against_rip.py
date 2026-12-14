r"""Check the app's game data against a CZN Ripper extraction of the game, and list what is new.

Usage (from the app folder):  py -I scripts/data-extraction/check_against_rip.py . "<rip folder>"
The rip folder defaults to the newest "..\tools\CZN Ripper\SSRA Rip *" folder.

Compares, value by value:
  formula constants   base Critical Chance / Damage, Ego, weakness bonus, damage and shield constants  (formulas.json)
  base stats          every character's level-1 and level-60 ATK / DEF / HP                            (characters.json)
  fragment stats      sub-stat roll values and main-stat ranges for every rarity                       (stat-tables.json)
  sets                pieces needed and the always-on stat bonus of every set                          (sets.json)
  potentials          the stat Potential nodes (5 levels) of every character                           (characters.json)
and lists what the game has that the app does not: new characters, partners and sets.
Partner stats, passives, Affinity, main stats per level and sub-stat odds come straight from the rip
through import_game_tables.py, so they cannot drift.

Only reads; changes nothing. Exit code 1 when a value differs, so a script can stop on it.
"""
import glob
import json
import os
import re
import sys

APP = sys.argv[1] if len(sys.argv) > 1 else "."


def newest_rip():
    rips = sorted(glob.glob(os.path.join(APP, "..", "tools", "CZN Ripper", "SSRA Rip *")), key=os.path.getmtime)
    return rips[-1] if rips else None


RIP = sys.argv[2] if len(sys.argv) > 2 else newest_rip()
if not RIP or not os.path.isdir(os.path.join(RIP, "db")):
    sys.exit("No rip folder with db\\ found. Pass it as the second argument.")
db = lambda name: json.load(open(os.path.join(RIP, "db", name), encoding="utf-8"))
data = lambda name: json.load(open(os.path.join(APP, "data", "game", name), encoding="utf-8"))
text = {t["id"]: t["text"] for t in json.load(open(os.path.join(RIP, "text", "en", "text.json"), encoding="utf-8"))}
norm = lambda s: re.sub(r"[’']", "'", s or "").lower().strip()
lst = lambda s: [x.strip() for x in str(s).strip("[]").split(",") if x.strip()]

STAT = {
    "S_ATK_INC_ADD_OUT": "atkFlat", "S_DEF_INC_ADD_OUT": "defFlat", "S_HP_INC_ADD_OUT": "hpFlat",
    "S_ATK_INC_RATE_OUT": "atkPct", "S_DEF_INC_RATE_OUT": "defPct", "S_HP_INC_RATE_OUT": "hpPct",
    "S_CRI_INC_ADD": "critRate", "S_CRI_DMG_RATE_INC_ADD": "critDmg", "S_CHARGING_POWER_INC_ADD": "egoRecovery",
    "S_ADDI_ATK_DMG_RATE_INC_ADD": "extraDmg", "S_DOT_ATK_DMG_RATE_INC_ADD": "dotDmg",
    "S_RED_DMG_RATE_INC_ADD": "passionDmg", "S_ORANGE_DMG_RATE_INC_ADD": "instinctDmg", "S_BLUE_DMG_RATE_INC_ADD": "justiceDmg",
    "S_PURPLE_DMG_RATE_INC_ADD": "voidDmg", "S_GREEN_DMG_RATE_INC_ADD": "orderDmg",
}
RARITY = {"legendary": "legend", "rare": "rare", "uncommon": "uncommon"}

results = []  # (section, checked, differences)


def section(name):
    print(f"\n== {name}")
    return {"name": name, "checked": 0, "diff": 0}


def report(sec, ok, message):
    sec["checked"] += 1
    if not ok:
        sec["diff"] += 1
        print(f"  DIFF {message}")


def close(sec):
    print(f"  {sec['checked'] - sec['diff']} of {sec['checked']} match")
    results.append(sec)


# ---- Formula constants
s = section("Formula constants")
formulas = data("formulas.json")
const = {r["id"]: float(r["value"]) for r in db("constant_meta(stat_formula)@constant_meta.json")}
comb = db("char_base@char_combatant.json")
values = lambda key: {float(r[key]) for r in comb}
report(s, values("s_cri") == {formulas["baseCritRate"]["value"]}, f"base Critical Chance: game {values('s_cri')} app {formulas['baseCritRate']['value']}")
report(s, values("s_cri_dmg_rate") == {formulas["baseCritDmg"]["value"]}, f"base Critical Damage: game {values('s_cri_dmg_rate')} app {formulas['baseCritDmg']['value']}")
report(s, values("s_charging_power") == {formulas["baseEgoRecovery"]["value"]}, f"base Ego Recovery: game {values('s_charging_power')} app {formulas['baseEgoRecovery']['value']}")
report(s, values("s_weak_ego_dmg_rate") == {formulas["damage"]["elementalAdvantage"] * 100}, f"weakness bonus: game {values('s_weak_ego_dmg_rate')} app {formulas['damage']['elementalAdvantage'] * 100}")
report(s, const.get("dmg_revise_rate") == formulas["damage"]["atkCoefficient"], f"damage constant: game {const.get('dmg_revise_rate')} app {formulas['damage']['atkCoefficient']}")
report(s, const.get("shield_revise_rate") == formulas["shieldHeal"]["coefficient"], f"shield constant: game {const.get('shield_revise_rate')} app {formulas['shieldHeal']['coefficient']}")
report(s, const.get("shield_cal_rate_for_add_def") == formulas["shieldHeal"]["additionalDefEfficiency"], f"shield added-DEF rate: game {const.get('shield_cal_rate_for_add_def')} app {formulas['shieldHeal']['additionalDefEfficiency']}")
close(s)

# ---- Base stats
s = section("Base stats (level 1 and level 60 with all ascensions)")
assets = data("assets.json")["characters"]
chars = data("characters.json")["characters"]
combatants = {r["id"]: r for r in comb}
levels, ascends = db("char_base@combatant_level.json"), db("char_base@combatant_ascend.json")
FLAT = {"S_ATK": "atk", "S_DEF": "def", "S_HP": "hp"}


def stats_at(c, level, ascend):
    out = {"atk": float(c["s_atk"]), "def": float(c["s_def"]), "hp": float(c["s_hp"])}
    for rows, group, key, upto in ((levels, c["link_combatant_level_group"], "level", level), (ascends, c["link_combatant_ascend_group"], "ascend", ascend)):
        for r in rows:
            if r["group"] == group and (1 if key == "level" else 0) < int(r[key]) <= upto:
                for k in (1, 2, 3):
                    stat = FLAT.get(r.get(f"stat{k}_link_stat_list_id"))
                    if stat:
                        out[stat] += float(r[f"stat{k}_value"])
    return tuple(round(out[k]) for k in ("atk", "def", "hp"))


max_ascend = max(int(r["ascend"]) for r in ascends)
for c in chars:
    g = combatants.get(str(assets.get(c["id"], {}).get("gameId")))
    if not g:
        report(s, False, f"{c['id']}: not in the game's character table")
        continue
    b, l1 = c.get("baseStats") or {}, c.get("level1Stats") or {}
    g60, g1 = stats_at(g, 60, max_ascend), stats_at(g, 1, 0)
    if not b:
        # Too new for the published sources: the app uses the game's own numbers (game-tables.json).
        print(f"  note {c['id']}: no published base stats yet; the app uses the game's {g60}")
        continue
    report(s, (b.get("atk"), b.get("def"), b.get("hp")) == g60, f"{c['id']} level 60: game {g60} app {(b.get('atk'), b.get('def'), b.get('hp'))}")
    if l1:
        report(s, (l1.get("atk"), l1.get("def"), l1.get("hp")) == g1, f"{c['id']} level 1: game {g1} app {(l1.get('atk'), l1.get('def'), l1.get('hp'))}")
close(s)

# ---- Fragment stats
s = section("Fragment stats (sub-stat rolls, main-stat ranges)")
tables = data("stat-tables.json")
rarities = {r["id"]: r for r in data("rarities.json")["rarities"]}
opts = db("piece_option@piece_option.json")
first = lambda v: json.loads(v)[0] if str(v).startswith("[") else float(v)
for r in opts:
    if r["group"] != "random_option":
        continue
    sid = STAT[r["link_stat_list_id"]]
    for ar, gr in RARITY.items():
        game = [round(x, 2) for x in json.loads(r[f"{gr}_value"])]
        a = tables["substatRolls"]["values"].get(sid, {}).get(ar)
        steps = [round(a["min"] + k * a["step"], 2) for k in range(round((a["max"] - a["min"]) / a["step"]) + 1)] if a else None
        report(s, steps == game, f"{sid} {ar} roll: game {game} app {steps}")
seen = set()
for r in opts:
    if not r["group"].startswith("main_piece") or r["link_stat_list_id"] not in STAT:
        continue
    sid = STAT[r["link_stat_list_id"]]
    for ar, gr in RARITY.items():
        if (sid, ar) in seen:
            continue
        seen.add((sid, ar))
        base, inc = first(r[f"{gr}_value"]), first(r[f"{gr}_reinforce_value"])
        top = base + inc * rarities[ar]["maxLevel"]
        a = tables["mainStatRanges"]["values"].get(sid, {}).get(ar)
        report(s, a is not None and abs(a[0] - base) < 0.06 and abs(a[1] - top) < 0.51, f"{sid} {ar} main: game {base} to {round(top, 2)} app {a}")
close(s)

# ---- Sets
s = section("Sets (pieces needed, always-on stat bonus)")
setopt = db("piece_set_option@piece_set_option.json")
by_name = {norm(text.get(g["name"], "")): g for g in setopt}
app_sets = data("sets.json")["sets"]
for st in app_sets:
    g = by_name.get(norm(st["name"]))
    if not g:
        report(s, False, f"{st['name']}: not in the game's set table")
        continue
    n = "2" if g["set2_type"] not in ("none", "-1") else "4"
    report(s, st["pieces"] == int(n), f"{st['name']}: pieces app {st['pieces']} game {n}")
    stat_effects = [(e["stat"], float(e["value"])) for e in st["effects"] if e["kind"] == "stat"]
    if g[f"set{n}_type"] == "SET_TYPE_STAT":
        want = [(STAT.get(g[f"set{n}_option_multiple_link"]), float(g[f"set{n}_value"]))]
        report(s, stat_effects == want, f"{st['name']}: bonus app {stat_effects} game {want}")
close(s)

# ---- Potentials
s = section("Potential stat nodes (5 levels)")
nodes = db("potential_node@potential_node.json")
effects = {r["id"]: r for r in db("potential_node@potential_node_effect.json")}
game_nodes = {}
for nd in nodes:
    if not nd["link_potential_node_type_define_id"].startswith("N_ADD_S_"):
        continue
    for e in lst(nd["link_potential_node_effect_id"]):
        r = effects.get(e)
        if r and r["link_stat_list_id"] in STAT:
            game_nodes.setdefault((nd["link_char_combatant_id"], nd["node_num"]), {})[int(nd["node_level"])] = (STAT[r["link_stat_list_id"]], float(r["value"]))
for c in chars:
    gid = str(assets.get(c["id"], {}).get("gameId"))
    multi = {k[1]: v for k, v in game_nodes.items() if k[0] == gid and len(v) >= 5}  # the single-level nodes belong to an older tree
    game = sorted((next(iter(v.values()))[0], max(x[1] for x in v.values())) for v in multi.values())
    app = sorted((p["stat"]["stat"], float(p["stat"]["max"])) for p in c.get("potentials", []) if p.get("stat"))
    report(s, game == app, f"{c['id']}: game {game} app {app}")
close(s)

# ---- New in the game
print("\n== New in the game (not in the app yet)")
known_chars = {str(v.get("gameId")) for v in assets.values()}
class_art = {re.match(r"portrait_character_class_(\d+)\.png$", os.path.basename(f)).group(1) for f in glob.glob(os.path.join(RIP, "face", "character", "portrait_character_class_*.png")) if re.match(r"portrait_character_class_(\d+)\.png$", os.path.basename(f))}
# Names are char_base@name@<id> in the text (2026-11-12: char_partner rows have no name field, so the old
# lookup never listed a new partner, and char_combatant@name@<id> does not exist).
new_chars = [f"{text.get(f'char_base@name@{i}', '?')} ({i})" for i in sorted(class_art - known_chars) if i in combatants]
print(f"  characters with class art: {', '.join(new_chars) or 'none'}")
known_partners = {str(p["gameId"]) for p in data("partners.json")["partners"]}
partner_rows = db("partner_base@char_partner.json")
new_partners = [f"{text.get(f'char_base@name@{p['id']}')} ({p['id']})" for p in partner_rows if p["id"] not in known_partners and text.get(f"char_base@name@{p['id']}")]
print(f"  partners: {', '.join(new_partners) or 'none'}")
app_set_names = {norm(st["name"]) for st in app_sets}
# Only sets that real Memory Fragments use; the table also holds 9 unused entries (Sharp, Atoning, ...).
dropped_sets = {r["link_piece_set_option_id"] for r in db("item_piece@item_piece.json")}
new_sets = sorted({text.get(g["name"], "") for g in setopt if g["id"] in dropped_sets and text.get(g["name"]) and norm(text.get(g["name"])) not in app_set_names})
print(f"  sets: {', '.join(new_sets) or 'none'}")

checked = sum(r["checked"] for r in results)
diff = sum(r["diff"] for r in results)
print(f"\n{checked} values checked against {os.path.basename(os.path.normpath(RIP))}: {diff} differ.")
sys.exit(1 if diff else 0)
