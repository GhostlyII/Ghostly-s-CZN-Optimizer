"""Build data/game/game-tables.json from a full CZN Ripper extraction of the game (db\\ tables as JSON).

Usage (from the app folder):
  py -I scripts/data-extraction/import_game_tables.py . "..\\tools\\CZN Ripper\\SSRA Rip 10162026"

The rip's data tables are db\\<workbook>@<sheet>.json (the plain <name>.json files are empty) and the
English text is text\\en\\text.json. Read from the game's own tables:

  characters      level-1 and level-60 (ascension 5) ATK/DEF/HP      char_base@char_combatant, combatant_level, combatant_ascend
  partnerGrowth   card ATK/DEF/HP start + level and ascension groups  partner_base@char_partner, partner_level, partner_ascend
  partnerPassives passive text per Ego level (E0-E4), game wording    partner_passive*@partner_passive + text
  affinity        ATK/DEF/HP bonus per Affinity level (0-40)          combatant_friendship_bonus (same for every character)
  mainStats       main stat at +0 and gain per upgrade, per rarity    piece_option (main_piece_*)
  substatWeights  how likely each sub-stat is to be added (relative)  piece_option (random_option "ratio")
  potentialText   each Potential's name and text, game wording        potential_node (game id + node + level rows) + text
  egoText         each Ego Manifestation's title and text (E1-E6)     combatant_limit_break + text
Also rewrites data/game/sets.json "effectText" with the game's own set description (2026-10-23, the owner:
use the game's wording, not paraphrases). Lines stay separate as in the game.
  levelExp        total EXP to reach each level, partners by rarity    char_growth@char_exp (require_exp per level)
                  (3/4/5 stars) and characters (4/5 stars)

It also fills Emilie's unknown E1-E4 passive values in partners.json from the game text.
"""
import glob
import json
import os
import re
import sys
import importlib.util

APP = sys.argv[1] if len(sys.argv) > 1 else "."
RIP = sys.argv[2] if len(sys.argv) > 2 else os.path.join(APP, "..", "tools", "CZN Ripper", "SSRA Rip 10212026")
DB = os.path.join(RIP, "db")


def table(name):
    with open(os.path.join(DB, name), encoding="utf-8") as fh:
        return json.load(fh)


def app_json(*parts):
    with open(os.path.join(APP, *parts), encoding="utf-8") as fh:
        return json.load(fh)


_spec = importlib.util.spec_from_file_location("legacy_text", os.path.join(os.path.dirname(os.path.abspath(__file__)), "legacy_text.py"))
legacy_text = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(legacy_text)
# Stored texts stay in the game's wording (display only); only the Potential 7 step parse reads the old wording of the same node
# (the owner, 2026-12-01: the math keeps the old wording until the next patch).
text, logic_text, _LEGACY = legacy_text.load(APP, RIP)
clean = lambda s: re.sub(r"\$([^$]*)\$", r"\1", re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", "\n", s))).replace("’", "'").strip()
FLAT = {"S_ATK": 0, "S_DEF": 1, "S_HP": 2, "S_ATK_INC_ADD_OUT": 0, "S_DEF_INC_ADD_OUT": 1, "S_HP_INC_ADD_OUT": 2}
STAT = {
    "S_ATK_INC_ADD_OUT": "atkFlat", "S_DEF_INC_ADD_OUT": "defFlat", "S_HP_INC_ADD_OUT": "hpFlat",
    "S_ATK_INC_RATE_OUT": "atkPct", "S_DEF_INC_RATE_OUT": "defPct", "S_HP_INC_RATE_OUT": "hpPct",
    "S_CRI_INC_ADD": "critRate", "S_CRI_DMG_RATE_INC_ADD": "critDmg", "S_CHARGING_POWER_INC_ADD": "egoRecovery",
    "S_ADDI_ATK_DMG_RATE_INC_ADD": "extraDmg", "S_DOT_ATK_DMG_RATE_INC_ADD": "dotDmg",
}
RARITY = {"legendary": "legend", "rare": "rare", "uncommon": "uncommon"}


def cumulative(rows, group, key, upto):
    """[atk, def, hp] summed over rows of `group` with 0 < row[key] <= upto."""
    s = [0.0, 0.0, 0.0]
    for r in rows:
        if r["group"] == group and 0 < int(r[key]) <= upto:
            for k in (0, 1, 2, 3):
                st = r.get(f"stat{k}_link_stat_list_id")
                if st in FLAT:
                    s[FLAT[st]] += float(r[f"stat{k}_value"])
    return s


assets = app_json("data", "game", "assets.json")["characters"]
partners_file = app_json("data", "game", "partners.json")
out = {
    "description": "Values read from the game's own data tables (CZN Ripper extraction). Regenerate with scripts/data-extraction/import_game_tables.py after a game update.",
    "source": {"id": "game-files", "rip": os.path.basename(os.path.normpath(RIP))},
}

# Characters: level 1 and level 60 with all 5 ascensions.
comb = {r["id"]: r for r in table("char_base@char_combatant.json")}
lv, asc = table("char_base@combatant_level.json"), table("char_base@combatant_ascend.json")
out["characters"] = {}
for cid, a in assets.items():
    c = comb.get(str(a.get("gameId")))
    if not c:
        continue
    l1 = [float(c["s_atk"]), float(c["s_def"]), float(c["s_hp"])]
    grow = cumulative(lv, c["link_combatant_level_group"], "level", 60)
    up = cumulative(asc, c["link_combatant_ascend_group"], "ascend", 5)
    out["characters"][cid] = {"level1": [round(x) for x in l1], "level60": [round(l1[i] + grow[i] + up[i]) for i in range(3)]}
    # Base stats at any level and Promotion (2026-10-25: a level-50 Beryl showed level-60 stats). The game adds the
    # level rows above level 1 and the Promotion rows up to the current Promotion: base = start + level[L] + promo[A].
    r2 = lambda v: [round(x, 3) for x in v]
    lvl_rows = [r for r in lv if int(r["level"]) > 1]
    out["characters"][cid]["growth"] = {
        "start": r2(l1),
        "level": [r2(cumulative(lvl_rows, c["link_combatant_level_group"], "level", L)) for L in range(0, 61)],
        "promotion": [r2(cumulative(asc, c["link_combatant_ascend_group"], "ascend", A)) for A in range(0, 6)],
    }

# Protos Synchronization (2026-10-25): each stage, unlocked by Captain level, lifts a synchronized character to a
# combatant level and Potential level (the game uses the higher of its own and these; stat nodes cap at 5, node 7 on).
_presets = {r["id"]: r for r in table("combatant_preset@combatant_preset.json")}
out["synchro"] = []
for r in sorted(table("synchro@synchro.json"), key=lambda r: int(r["level"])):
    pr = _presets.get(r["synchro_link_combatant_preset_id"], {})
    cond = [x.strip() for x in r["link_unlock_condition_state_id"].strip("[]").split(",") if x.strip()]
    captain = int(cond[0].rsplit("_", 1)[1]) if cond and cond[0].startswith("account_level_") else 0
    out["synchro"].append({"stage": int(r["level"]), "captainLevel": captain, "level": int(pr.get("char_level", 1)), "potential": int(pr.get("potential_level", 0))})

# Partners: start values, cumulative level table (index = level) and ascension table (index = ascension).
cp = {r["id"]: r for r in table("partner_base@char_partner.json")}
plv, pasc = table("partner_base@partner_level.json"), table("partner_base@partner_ascend.json")
out["partnerGrowth"], out["partnerLevelTables"], out["partnerAscendTables"] = {}, {}, {}
for p in partners_file["partners"]:
    c = cp.get(str(p["gameId"]))
    if not c:
        continue
    lg, ag = c["link_partner_level_group"], c["link_partner_ascend_group"]
    out["partnerGrowth"][p["id"]] = {"start": [float(c["default_atk_add"]), float(c["default_def_add"]), float(c["default_hp_add"])], "levelTable": lg, "ascendTable": ag}
    if lg not in out["partnerLevelTables"]:
        out["partnerLevelTables"][lg] = [[round(v, 4) for v in cumulative(plv, lg, "level", L)] for L in range(0, 61)]
    if ag not in out["partnerAscendTables"]:
        out["partnerAscendTables"][ag] = [[round(v, 4) for v in cumulative(pasc, ag, "ascend", A)] for A in range(0, 6)]

# Partner passive text per Ego level (level 1-5 in the game = E0-E4), every line of the passive.
passives = [r for f in glob.glob(os.path.join(DB, "partner_passive*@partner_passive.json")) for r in json.load(open(f, encoding="utf-8"))]
by_group = {}
for r in passives:
    by_group.setdefault(r["group"], []).append(r)
out["partnerPassives"] = {}
for p in partners_file["partners"]:
    rows = by_group.get(cp.get(str(p["gameId"]), {}).get("link_partner_passive_group"), [])
    if not rows:
        continue
    per_level = []
    for L in range(1, 6):
        lines = [clean(text.get(r["description"], "")) for r in sorted(rows, key=lambda r: int(r["class"])) if int(r["level"]) == L]
        per_level.append("\n".join(x for x in lines if x))
    if all(per_level):
        out["partnerPassives"][p["id"]] = per_level

# Affinity: one table for every character (the per-character groups only hold rewards).
fb = table("combatant_friendship_bonus@combatant_friendship_bonus.json")
out["affinity"] = [[round(v) for v in cumulative(fb, "friendship_bonus_no_bg", "level", L)] for L in range(0, 41)]
# Affinity EXP: total friendship EXP to reach each level (index = level; level 1 = 0). Sync turns a character's
# friendship_exp into its Affinity level with it (checked 2026-10-23: equals the game's friendship_reward_index).
_fl = sorted(table("friendship_level@friendship_level.json"), key=lambda r: int(r["id"]))
out["affinityExp"] = [0, 0]
for r in _fl:
    if int(r["exp"]) < 0:
        break
    out["affinityExp"].append(out["affinityExp"][-1] + int(r["exp"]))

# Main stats and sub-stat weights.
opts = table("piece_option@piece_option.json")
num = lambda s: json.loads(s)[0]
out["mainStats"] = {}
for r in opts:
    if r["group"].startswith("main_piece") and r["link_stat_list_id"] in STAT:
        out["mainStats"].setdefault(STAT[r["link_stat_list_id"]], {r2: {"base": num(r[f"{g}_value"]), "perLevel": num(r[f"{g}_reinforce_value"])} for r2, g in RARITY.items()})
# Ego colour -> attribute, as the game's characters use them (Olga ORANGE = Instinct; same as hub-czn).
COLOR = {"S_RED_DMG_RATE_INC_ADD": "passionDmg", "S_ORANGE_DMG_RATE_INC_ADD": "instinctDmg", "S_BLUE_DMG_RATE_INC_ADD": "justiceDmg", "S_PURPLE_DMG_RATE_INC_ADD": "voidDmg", "S_GREEN_DMG_RATE_INC_ADD": "orderDmg"}
for r in opts:
    if r["link_stat_list_id"] in COLOR:
        out["mainStats"].setdefault(COLOR[r["link_stat_list_id"]], {r2: {"base": num(r[f"{g}_value"]), "perLevel": num(r[f"{g}_reinforce_value"])} for r2, g in RARITY.items()})
out["substatWeights"] = {STAT[r["link_stat_list_id"]]: int(r["ratio"]) for r in opts if r["group"] == "random_option"}

# The game's own suggestion per character (what its "Equip Recommended" button uses): set combinations,
# the main stats it accepts on slots IV-VI and the sub-stats it counts as useful (a pool, not a ranking).
valid = {r["id"]: r for r in table("piece_valid_setting@piece_valid_setting.json")}
setopt = {r["id"]: r for r in table("piece_set_option@piece_set_option.json")}
norm = lambda x: x.replace("’", "'").lower().strip()
app_sets = {norm(x["name"]): x["id"] for x in app_json("data", "game", "sets.json")["sets"]}
lst = lambda x: [y.strip() for y in x.strip("[]").split(",") if y.strip()]
stat_of = lambda k: STAT.get(k) or COLOR.get(k)
out["recommendations"] = {}
_guide = os.path.join(DB, "growth_guide@growth_guide.json")
GUIDE = {r["link_char_base_id"]: r for r in table("growth_guide@growth_guide.json")} if os.path.exists(_guide) else {}
for cid, a in assets.items():
    g = comb.get(str(a.get("gameId")))
    v = g and valid.get(g["link_piece_valid_setting_id"])
    if not v:
        continue
    sets = []
    for n in (1, 2, 3):
        ids = [app_sets.get(norm(text.get(setopt[x]["name"], ""))) for x in lst(v[f"piece_preset_{n}_link_piece_set_option_id"]) if x in setopt]
        if ids and all(ids):
            sets.append(ids)
    mains = {slot: [stat_of(k) for k in lst(v[f"valid_option_piece_{n}_link_stat_list_id"]) if stat_of(k)] for slot, n in (("ideal", 4), ("desire", 5), ("imagination", 6))}
    subs = [stat_of(k) for k in lst(v["valid_option_list_link_stat_list_id"]) if stat_of(k)]
    out["recommendations"][cid] = {"sets": sets, "mainStats": mains, "substats": subs}
    # The Growth Guide's bar: how many sub-stat rolls in these valid stats the six worn pieces should hold (18, 24 or 30).
    # 5.0.142: newer rips (11292026 on) keep it in growth_guide@growth_guide, one row per character; the old char_combatant column
    # is the fallback for older rips.
    bar = GUIDE.get(str(a.get("gameId")), {}).get("valid_sub_option_count") or g.get("valid_sub_option_count", "")
    if str(bar).isdigit():
        out["recommendations"][cid]["validSubCount"] = int(bar)

# Potential 7 (the unique node): a bonus that switches on when one of the character's stats reaches a
# threshold, sometimes growing with the amount above it. Only the current Potential tree counts (node
# ids <combatant><7001>; the older tree's records are still in the files). Effects the app can apply:
# "stat" (adds to a character-screen stat, e.g. Hugo's Extra DMG%); "skill" adds to specific card effects
# (needs a kit model to know which part of the damage that is); "card" changes cards (not modelled).
CHECK = {"S_ATK": "atk", "S_DEF": "def", "S_HP": "hp", "S_CRI": "critRate", "S_CRI_DMG_RATE": "critDmg",
         "S_CHARGING_POWER": "egoRecovery", "S_ADDI_ATK_DMG_RATE": "extraDmg", "S_DOT_ATK_DMG_RATE": "dotDmg"}
ADDS = {**STAT, **COLOR}
nodes = table("potential_node@potential_node.json")
effects = {r["id"]: r for r in table("potential_node@potential_node_effect.json")}
# Damage tags of every card effect (card(...)@skill_eff tables): an Extra Attack is DMG_ATTR_ADDITIONAL_ATTACK.
skill_attr = {}
for path in glob.glob(os.path.join(DB, "card(*)@skill_eff.json")):
    with open(path, encoding="utf-8") as fh:
        for r in json.load(fh):
            skill_attr[r["id"]] = lst(r.get("eff_attr", "[]"))
out["potential7"] = {}
for cid, a in assets.items():
    gid = str(a.get("gameId"))
    node = next((n for n in nodes if n["link_char_combatant_id"] == gid and n["id"] == f"{gid}7001"), None)
    if not node:
        continue
    eff = []
    for eid in lst(node["link_potential_node_effect_id"]):
        r = effects[eid]
        kind = r["node_type"]
        check = CHECK.get(r["check_link_stat_list_id"])
        threshold = float(r["stat_check_threshold"])
        if kind == "NODE_STAT_ADD":  # unconditional
            e = {"check": None, "threshold": 0, "add": float(r["value"])}
        elif r["stat_check_use_excess"] == "TRUE":  # grows with the amount above the threshold
            e = {"check": check, "threshold": threshold, "perExcess": float(r["value"]) / 100, "max": float(r["stat_add_limit"])}
        else:
            e = {"check": check, "threshold": threshold, "add": float(r["stat_add_limit"])}
        if kind in ("NODE_STAT_ADD", "NODE_STAT_ADD_ANOTHER_STAT"):
            target = ADDS.get(r["link_stat_list_id"]) or ADDS.get(r["link_stat_list_id"] + "_INC_ADD")
            e["target"] = {"kind": "stat", "stat": target} if target else {"kind": "unsupported", "id": r["link_stat_list_id"]}
        elif kind == "NODE_STAT_ADD_SKILL_EFF_VALUE":
            ids = lst(r["link_skill_eff_id"])
            # Extra Attack cards (e.g. Veronica's Ballistas, Renoa's Dirge Bullets) can be matched to the kit's Extra Attack share.
            e["target"] = {"kind": "skill", "skillEffects": ids, "extraAttack": any("DMG_ATTR_ADDITIONAL_ATTACK" in skill_attr.get(x, []) for x in ids)}
        else:
            e["target"] = {"kind": "card", "id": kind}
        if e["check"] is None and r["check_link_stat_list_id"] not in ("none", "S_ATK") and kind != "NODE_STAT_ADD":
            e["target"] = {"kind": "unsupported", "id": f"check {r['check_link_stat_list_id']}"}
        # A threshold of 0 on ATK means "always" (the game writes the unconditional part that way).
        if e["check"] == "atk" and threshold == 0:
            e["check"] = None
        eff.append({"id": eid, **e})
    desc = clean(text.get(node["desc"], ""))
    logic_desc = clean(logic_text.get(node["desc"], ""))
    # Growth comes in the steps the text names (the owner, 2026-10-18: "most potentials scale exactly as the
    # text describes"): "for every 50 Attack exceeding 700" = a step of 50; "if Critical Chance is 40% or
    # higher, add an additional" after a 20% threshold = one step of 20.
    for e in eff:
        if "perExcess" not in e:
            continue
        m = re.search(r"[Ff]or every (\d+(?:\.\d+)?)", logic_desc)
        if m:
            e["step"] = float(m.group(1))
        else:
            later = [float(x) for x in re.findall(r"is (\d+(?:\.\d+)?)%? or higher, add an additional", logic_desc)]
            later = [x for x in later if x > e["threshold"]]
            if later:
                e["step"] = later[0] - e["threshold"]
    out["potential7"][cid] = {"text": desc, "effects": eff}

# Potential names and texts in the game's own wording (2026-10-23: replaces Prydwen's copies in the app).
# The live tree is the 8-digit rows: game id + node ("2" + "0" = node 2, "5" + "1" = node 5-1) + level.
# Rank "5-1" is node "5_1"; "{0}" in the text becomes "first level/max level" values (e.g. "2/20").
type_def = {r["id"]: r for r in table("potential_node_type_define@potential_node_type_define.json")}
out["potentialText"] = {}
for cid, a in assets.items():
    gid = str(a.get("gameId"))
    rows = [n for n in nodes if n["link_char_combatant_id"] == gid and len(n["id"]) == len(gid) + 4]
    by_node = {}
    for n in rows:
        by_node.setdefault(n["node_num"], []).append(n)
    if not by_node:
        continue
    res = {}
    for num, ns in by_node.items():
        ns.sort(key=lambda n: int(n["node_level"]))
        cap = int(ns[0]["max_level"])
        top = next((n for n in ns if int(n["node_level"]) == cap), ns[-1])
        vals = [lst(n["link_potential_node_effect_id"]) for n in (ns[0], top)]
        first, last = [effects[v[0]]["value"] if v and v[0] in effects else "" for v in vals]
        desc = clean(text.get(top["desc"], ""))
        if "{0}" in desc:
            desc = desc.replace("{0}", first if first == last else f"{first}/{last}")
        t = type_def.get(top["link_potential_node_type_define_id"], {})
        name = clean(text.get(t.get("sub_title", ""), "")) or clean(text.get(t.get("main_title", ""), ""))
        major, minor = num.split("_")
        res[major if minor == "0" else f"{major}-{minor}"] = {"name": name, "text": desc}
    out["potentialText"][cid] = res

# Ego Manifestation titles and texts (E1-E6), game wording.
out["egoText"] = {}
for r in table("combatant_limit_break@combatant_limit_break.json"):
    group = r["group"].replace("limit_", "")
    cid = next((c for c, a in assets.items() if str(a.get("gameId")) == group), None)
    level = int(r["break_level"])
    if not cid or level < 1 or r["desc"] == "none":
        continue
    out["egoText"].setdefault(cid, {})[f"E{level}"] = {"name": clean(text.get(r["title"], "")), "text": clean(text.get(r["desc"], ""))}

# Total EXP needed to reach each level (index = level; level 1 = 0), from the EXP each level requires.
# Imports turn a card's EXP into its level with these (2026-10-23: the old estimate gave 59 for level 60).
exp_rows = sorted(table("char_growth@char_exp.json"), key=lambda r: int(r["level"]))
def cumulative_exp(column):
    out, total = [0, 0], 0
    for r in exp_rows:
        need = int(r[column])
        if need < 0 or int(r["level"]) >= 60:
            break
        total += need
        out.append(total)
    return out
out["levelExp"] = {
    "partner": {"3": cumulative_exp("supporter_rarity_r_require_exp"), "4": cumulative_exp("supporter_rarity_sr_require_exp"), "5": cumulative_exp("supporter_rarity_ssr_require_exp")},
    "character": {"4": cumulative_exp("combatant_rarity_sr_require_exp"), "5": cumulative_exp("combatant_rarity_ssr_require_exp")},
}

# When the game data itself is unchanged, keep the file as it is (bug hunt 2026-10-24: a new rip's folder
# name alone counted as a data change, so the update tool re-dated the game data and built a new exe).
tables_path = os.path.join(APP, "data", "game", "game-tables.json")
try:
    previous = json.load(open(tables_path, encoding="utf-8"))
except (OSError, ValueError):
    previous = None
same = previous is not None and {**previous, "source": None} == json.loads(json.dumps({**out, "source": None}, ensure_ascii=False))
if same:
    print("game-tables.json: the game's tables are unchanged (kept as they are)")
else:
    with open(tables_path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(out, fh, indent=1, ensure_ascii=False)
        fh.write("\n")

# Fill partner passive values the app did not know (Emilie E1-E4) from the game text: a value's position
# among the numbers of the E0 text is the same at every Ego level.
nums = lambda s: [float(x) for x in re.findall(r"\d+(?:\.\d+)?", s)]
filled = []
for p in partners_file["partners"]:
    texts = out["partnerPassives"].get(p["id"])
    if not texts:
        continue
    def fill(vals, label):
        known = next(((i, v) for i, v in enumerate(vals) if v is not None), None)
        if not known or all(v is not None for v in vals):
            return vals
        pos = [k for k, x in enumerate(nums(texts[known[0]])) if abs(x - known[1]) < 1e-9]
        if not pos:
            return vals
        new = [v if v is not None else (nums(texts[i])[pos[0]] if pos[0] < len(nums(texts[i])) else None) for i, v in enumerate(vals)]
        filled.append(f"{p['name']} {label}: {new}")
        return [int(x) if isinstance(x, float) and x.is_integer() else x for x in new]
    for key in list(p["passive"].get("values", {})):
        p["passive"]["values"][key] = fill(p["passive"]["values"][key], key)
    for b in p.get("statBonuses", []):
        b["byLimitBreak"] = fill(b["byLimitBreak"], b["stat"])
with open(os.path.join(APP, "data", "game", "partners.json"), "w", encoding="utf-8", newline="\n") as fh:
    json.dump(partners_file, fh, indent=2, ensure_ascii=False)
    fh.write("\n")

# Set descriptions, word for word from the game (only the text; the modelled effects stay as they are).
sets_path = os.path.join(APP, "data", "game", "sets.json")
sets_file = app_json("data", "game", "sets.json")
set_rows = {norm(text.get(r["name"], "")): r for r in table("piece_set_option@piece_set_option.json")}
set_text_changed = []
for st in sets_file["sets"]:
    r = set_rows.get(norm(st["name"]))
    desc = r and r.get(f"set{st['pieces']}_description")
    game = clean(text.get(desc, "")) if desc and desc != "none" else ""
    if not game:
        print(f"set text: {st['name']} has no {st['pieces']}-piece description in the game; kept")
        continue
    if st["effectText"] != game:
        st["effectText"] = game
        set_text_changed.append(st["name"])
with open(sets_path, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(sets_file, fh, indent=2, ensure_ascii=False)
    fh.write("\n")

print(f"game-tables.json: {len(out['characters'])} characters, {len(out['partnerGrowth'])} partner growths, "
      f"{len(out['partnerPassives'])} partner passives, affinity 0-40, {len(out['mainStats'])} main stats, {len(out['substatWeights'])} sub-stat weights")
print("filled from the game:", filled or "nothing")
print("set descriptions updated from the game:", ", ".join(set_text_changed) or "none")
