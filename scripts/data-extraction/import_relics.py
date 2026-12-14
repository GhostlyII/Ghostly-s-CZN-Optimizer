"""Build data/game/relics.json from a full CZN Ripper extraction (run 5, 2026-11-22).

Usage (from the app folder):
  py -I scripts/data-extraction/import_relics.py . "..\\tools\\CZN Ripper\\11202026_Rip" [--dry-run] [--out <folder>]
  --dry-run prints what would be added / changed / removed and writes nothing; --out writes the file into <folder>\\data\\game\\ instead
  of the app (see importer_diff.py).

What the game calls "relics" is Exploration (Chaos) equipment: Weapon, Armor, Accessory. Read from db\\<workbook>@<sheet>.json
and text\\en\\text.json (the plain <name>.json files are empty twins):

  items        relic@relic, relic(assault)@relic, relic(disaster)@relic, relic(multi)@relic (Joint Operation)  (+ cs, skill_eff, nb_eff of each workbook) and text
  statTiers    equip_stat_define (Attack/Defense/Health per tier) and tier_monster_stat (monster level band of each tier)
  rarityRates  constant_meta equ_stat_rarity_*_rate (flat stat = tier value x rarity rate, rounded)
  reinforce    relic_reinforce (ARENA / LUX / UMBRA refinement effects) with disaster_collection_reinforce (season)
  collection   chaos_collection_relic, assault_collection_relic (points per star); chaosWorlds = the Chaos worlds where collection, season or stage equipment rewards include the piece
  chaosNames   chaos@chaos titles in the game's order; newestChaos = the world of the live season (chaos.link_savedata_season_id -> savedata_season)
  saveData     savedata_entity (premade Save Data: relics with star grade per character)

Every effect line of an item (the text between <br>) gets: its resolved text (placeholders #rev_i_j#, #nbev_N#, #cs_ev_i_j# filled from the
effect sheets), a scope (team when the line says ally/allies, the app's rule, 2026-11-22, else self), the structured target that the effect sheets
give (for audit), kinds (stat, damage, shield, heal, card, stress, energy, status, other), keywords (the $...$ words of the game text) and,
for plain stat lines, the stat and value. Developer test rows (eq_dpt_test_*) are dropped. Nothing is scored here.
"""
import glob
import json
import os
import re
import sys
import importlib.util

sys.dont_write_bytecode = True  # no __pycache__ in the scripts folder
_spec = importlib.util.spec_from_file_location("importer_diff", os.path.join(os.path.dirname(os.path.abspath(__file__)), "importer_diff.py"))
importer_diff = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(importer_diff)

_spec = importlib.util.spec_from_file_location("legacy_text", os.path.join(os.path.dirname(os.path.abspath(__file__)), "legacy_text.py"))
legacy_text = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(legacy_text)

ARGS, OPTS = importer_diff.parse_args(sys.argv[1:])
APP = ARGS[0] if ARGS else "."
RIP = ARGS[1] if len(ARGS) > 1 else os.path.join(APP, "..", "tools", "CZN Ripper", "11202026_Rip")
DB = os.path.join(RIP, "db")
REL_OUT = os.path.join("data", "game", "relics.json")

# These prologue rewards also appear in normal Chaos equipment pools.
CHAOS_PROLOGUE_RELICS = {"eq_pub_015", "eq_pub_016", "eq_pub_017"}


TABLES = {"base": "relic", "assault": "relic(assault)", "disaster": "relic(disaster)", "multi": "relic(multi)"}
SLOTS = {"EQUIP_WEAPON": "weapon", "EQUIP_ARMOR": "armor", "EQUIP_ACC": "accessory"}
RARITIES = {"RARITY_COMMON": "common", "RARITY_UNCOMMON": "uncommon", "RARITY_RARE": "rare", "RARITY_LEGEND": "legend", "RARITY_UNIQUE": "unique"}
STAT_WORDS = {
    "attack": "atkPct",
    "defense": "defPct",
    "max hp": "hpPct",
    "max health": "hpPct",
    "critical chance": "critRate",
    "critical damage": "critDmg",
    "damage amount": "damageAmount",
    # 5.0.125: Shield Gain Amount and Heal Amount (the rip's SKILL_EFF_SHIELD_VALUE_ADD / SKILL_EFF_CURE_VALUE_ADD, see the vault note
    # "CZN - Heal and Shield Formula Research 2026-11-27"). Heal Amount raises Heal (DEF-based), never Recover (% of max HP).
    "shield gain amount": "shieldGain",
    "heal amount": "healAmount",
}


def rows(name, optional=False):
    path = os.path.join(DB, name)
    if optional and not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, list) else data.get("rows") or data.get("data") or list(data.values())


def listof(value):
    return [x for x in re.sub(r"[\[\]\s]", "", str(value or "")).split(",") if x and x != "none"]


# the owner's rule (2026-12-01): the math keeps reading the old wording (TEXT), the screen shows the game's current wording (TEXT_GAME -> gameText).
# Numbers still come from this rip's tables. Next patch the parsers move to the new wording and the overlay goes away.
TEXT_GAME, TEXT, _LEGACY = legacy_text.load(APP, RIP)

CONSTANTS = {r["id"]: r["value"] for r in rows("constant_metagame@constant_meta.json")}


def needs_trigger(encounter):
    """True when the encounter only appears after a trigger / condition happened (a positive, not "!"-negated, id in
    cond_link_encounter_trigger_id), e.g. an event follow-up; such rewards are not part of a world's ordinary pool."""
    tokens = [t.strip() for t in re.split(r"[\[\],&|]", str(encounter.get("cond_link_encounter_trigger_id") or ""))]
    return any(t and t != "none" and not t.startswith("!") for t in tokens)


def index(pattern):
    return {r["id"]: r for path in sorted(glob.glob(os.path.join(DB, pattern)))
            for r in rows(os.path.basename(path))}


def encounter_rewards(option, effects, rewards):
    for outcome in ("success", "fail"):
        effect = effects.get(option.get(outcome + "_link_encounter_option_eff_id"), {})
        for i in range(6):
            if effect.get(f"reward{i}_type") == "REWARD_ID":
                yield rewards.get(effect.get(f"reward{i}_multiple_link"), {})


def drop_worlds(chaos_rows):
    """Follow stage merchants and the stage's own encounter options to their equipment rewards."""
    stages = index("stage_component@stage_component.json")
    encounters = index("*@encounter.json")
    options = index("*@encounter_option.json")
    effects = index("*@encounter_option_eff.json")
    rewards = index("*@encounter_reward.json")
    merchants = index("*@merchant.json")
    sets = index("*@merchant_product_set.json")
    products = index("*@merchant_product.json")
    nb = index("nb_eff*@nb_eff.json")
    filters = index("*@relic_filter.json")
    result = {}
    faction_worlds = {}
    direct_encounters, random_encounters, delang_filters = {}, {}, {}
    for world in chaos_rows:
        stage = stages.get(world.get("link_stage_component_id"), {})
        for role in ("main", "sub"):
            faction = stage.get(f"{role}_link_faction_id")
            if faction and faction != "none":
                faction_worlds.setdefault(faction, set()).add(world["id"])
        selected = set(listof(stage.get("link_encounter_pack_id")))
        merchant_ids = {stage.get("link_merchant_id")}
        gear, filter_ids = set(), set()
        direct, random = {}, {}
        delang = set()
        for option in options.values():
            encounter = encounters.get(option.get("link_encounter_id"), {})
            if encounter.get("link_encounter_pack_id") not in selected or needs_trigger(encounter):
                continue
            merchant_ids.add(option.get("link_merchant_id"))
            encounter_type = encounter["encounter_type_new"].removeprefix("ENCOUNTER_TYPE_")
            for reward in encounter_rewards(option, effects, rewards):
                kind, link = reward.get("reward_type"), reward.get("reward_multiple_link")
                if kind == "EQUIPMENT_ID":
                    gear.add(link)
                    direct.setdefault(link, set()).add(encounter_type)
                elif kind in ("EQUIPMENT_RANDOM", "EQUIPMENT_PRE_RANDOM"):
                    filter_ids.add(link)
                    random.setdefault(link, set()).add(encounter_type)
        for merchant_id in merchant_ids:
            for key, set_id in merchants.get(merchant_id, {}).items():
                if not key.endswith("_link_merchant_product_set_id"):
                    continue
                for field, product_id in sets.get(set_id, {}).items():
                    if field.endswith("_link_merchant_product_id"):
                        effect = nb.get(products.get(product_id, {}).get("product_link_nb_eff_id"), {})
                        if effect.get("nb_eff") == "EFF_EQUIPMENT_GET":
                            links = listof(effect.get("filter_multiple_link"))
                            filter_ids.update(links)
                            if "delang" in set_id or "delang" in product_id:
                                delang.update(links)
        result[world["id"]] = (set(listof(stage.get("link_extra_tag_id"))), gear, [filters[f] for f in sorted(filter_ids - {None}) if f in filters])
        direct_encounters[world["id"]] = direct
        random_encounters[world["id"]] = [(filters[f], kinds) for f, kinds in sorted(random.items()) if f in filters]
        delang_filters[world["id"]] = [filters[f] for f in sorted(delang) if f in filters]
    return result, faction_worlds, direct_encounters, random_encounters, delang_filters


def pool_worlds(item, pools, *, fixed_encounter=False):
    tags = set(listof(item.get("reward_tag")))
    found = set()
    if "tutorial" in tags or ("prologue" in tags and item["id"] not in CHAOS_PROLOGUE_RELICS):
        return found
    seasons = {tag for tag in listof(item.get("link_extra_tag_id")) if not re.fullmatch(r"ds\d{2}_ban", tag)}
    for world, (stage_tags, gear, filters) in pools.items():
        if item["id"] in gear and not (seasons and not seasons.intersection(stage_tags)):
            found.add(world)
            continue
        if fixed_encounter or not number(item.get("reward_ratio")) or (seasons and not seasons.intersection(stage_tags)):
            continue
        if any(matches_equipment_filter(item, tags, f) for f in filters):
            found.add(world)
    return found


def matches_equipment_filter(item, tags, rule):
    if rule.get("provide_type", "PROVIDE_ALL") != "PROVIDE_ALL" or rule.get("relic_category") != "EQUIPMENT":
        return False
    if rule.get("relic_type") not in ("NONE", item["relic_type"]):
        return False
    for key, field in (("relic_rarity", "rarity"), ("rarity", "rarity"), ("sort", "sort"), ("link_relic_id", "id")):
        allowed = listof(rule.get(key))
        if allowed and item.get(field) not in allowed:
            return False
    return bool(tags.intersection(listof(rule.get("tag"))))


def battle_relic_drops(chaos_rows, break_in):
    """Find named monsters in battle rows with equipment reward filters."""
    stages = index("stage_component@stage_component.json")
    rewards = index("map_battle_reward@map_battle_reward.json")
    filters = index("map_battle_reward_filter@map_battle_reward_filter.json")
    monsters = index("monster(*)@monster.json")
    lists = index("battle@battle_monster_list.json")
    # A named lead is the battle's named boss or elite. For unmarked battles use the authored slots.
    names_by_model = {}
    for monster_id, monster in monsters.items():
        name = TEXT_GAME.get(monster.get("name"))
        if name and monster_id.endswith("_01"):
            names_by_model[monster_id[:-3]] = name
    break_in_battles = {
        battle_id for battle_id, ratio in zip(listof(break_in.get("link_battle_id")), listof(break_in.get("ratio")))
        if (number(ratio) or 0) > 0
    }
    routes = []
    for battle in rows("battle@battle.json", optional=True):
        battle_tags = set(listof(battle.get("battle_tag")))
        if (number(battle.get("ratio")) or 0) <= 0 or "dpt_test" in battle_tags:
            continue
        is_break_in = battle["id"] in break_in_battles
        faction = battle.get("link_faction_id")
        eligible = set()
        for world in chaos_rows:
            stage = stages.get(world.get("link_stage_component_id"), {})
            stage_tags = set(listof(stage.get("battle_tag")))
            # A base tag alone cannot admit a fight that also requires a special stage tag.
            if not battle_tags or not battle_tags.issubset(stage_tags):
                continue
            if not any(faction == stage.get(f"{role}_link_faction_id") and (number(stage.get(f"{role}_faction_pick_ratio")) or 0) > 0
                       for role in ("main", "sub")):
                continue
            eligible.add(world["id"])
        if not eligible and not is_break_in:
            continue
        lead = names_by_model.get(battle.get("boss_link_model_define_id"))
        names = {lead} if lead else set()
        if not names:
            for i in range(5):
                link = battle.get(f"slot{i}_monster_multiple_link")
                slot_type = battle.get(f"slot{i}_type")
                ids = listof(lists.get(link, {}).get("link_monster_id")) if slot_type == "BATTLE_SLOT_TYPE_GROUP" else [link]
                names.update(TEXT_GAME.get(monsters.get(mid, {}).get("name")) for mid in ids)
            names.discard(None)
        if not names:
            continue
        for i in range(4):
            reward = rewards.get(battle.get(f"reward{i}_link_map_battle_reward_id"), {})
            if reward.get("reward_type") != "EQUIPMENT" or not number(battle.get(f"reward{i}_pct")):
                continue
            for j in range(3):
                rule = filters.get(reward.get(f"reward{j}_link_map_battle_reward_filter_id"))
                if rule and number(reward.get(f"map_battle_reward_filter_pct_{j}")):
                    # The Deep Trauma break-in has a linked battle pool, without a per-world mapping.
                    routes.append((None if is_break_in else eligible, names, reward, rule))
    return routes


def matching_battle_routes(item, tags, routes):
    if not number(item.get("reward_ratio")):
        return
    rarity = RARITIES.get(item["rarity"])
    for eligible, monsters, reward, rule in routes:
        if not matches_equipment_filter(item, tags, rule):
            continue
        if reward.get("reward_rarity_use_flag") == "YES" and not number(reward.get(f"rarity_{rarity}_pct")):
            continue
        yield eligible, monsters


def monster_drops_of(item, tags, worlds, routes):
    by_world = {}
    unassigned = set()
    for eligible, monsters in matching_battle_routes(item, tags, routes):
        if eligible is None:
            unassigned.update(monsters)
            continue
        for world in eligible.intersection(worlds):
            by_world.setdefault(world, set()).update(monsters)
    all_monsters = unassigned.union(*by_world.values())
    return sorted(all_monsters), {world: sorted(by_world[world]) for world in sorted(by_world)}


def clean(text):
    text = re.sub(r"</?cc>|</?color[^>]*>|</?i>|</?b>|</>", "", text or "")
    return re.sub(r"\s+", " ", text.replace("$", "")).strip()


def keywords(raw):
    return sorted({m.strip().lower() for m in re.findall(r"\$([^$#]+?)\$", raw or "") if m.strip()})


def number(value):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return int(v) if v == int(v) else v


# 5.0.128: many pieces pass their value to a shared buff of the card workbooks (Amorphous Cube: eq_pub_031_01 -> "set buff" cs00_0267 in
# cs(card1)@cs.json -> DAMAGE_VALUE_ADD). Without these tables 44 pieces had no effects and the estimate showed no gain for them.
SHARED_CS, SHARED_SE = {}, {}
for _fn in sorted(os.listdir(DB)):
    if re.fullmatch(r"cs\(.+\)@cs\.json", _fn):
        SHARED_CS.update({r["id"]: r for r in rows(_fn)})
    elif re.fullmatch(r"cs\(.+\)@skill_eff\.json", _fn):
        SHARED_SE.update({r["id"]: r for r in rows(_fn)})


class Workbook:
    def __init__(self, prefix):
        # The workbook's own rows win over a shared row with the same id.
        # Every relic workbook counts as the piece's own: a Sortie piece reuses the normal piece's buff row (Harmonization: Amorphous Cube
        # -> eq_pub_031_01 of relic@cs.json).
        own = {r["id"]: r for p in [*TABLES.values(), prefix] for r in rows(p + "@cs.json", optional=True)}
        own.update({r["id"]: r for r in rows(prefix + "@cs.json")})
        self.own_cs = set(own)
        self.cs = {**SHARED_CS, **own}
        own_se = {r["id"]: r for p in TABLES.values() for r in rows(p + "@skill_eff.json", optional=True)}
        self.se = {**SHARED_SE, **own_se, **{r["id"]: r for r in rows(prefix + "@skill_eff.json")}}
        self.nb = {r["id"]: r for r in rows(prefix + "@nb_eff.json", optional=True)}


def resolve(raw, relic, wb, star="s5"):
    """Fill #rev_i_j#, #nbev_N# in a relic description. rev_i_j: i-th buff of the star, j-th effect of that buff; the value is the buff's cs_value[i]
    when the buff passes its value on (VALUE_CATEGORY_EFF_VALUE), otherwise the effect's own eff_value. nbev_N: nb_eff_value[N]."""
    cs_ids = listof(relic.get(star + "_link_cs_id"))
    cs_values = listof(relic.get(star + "_cs_value"))
    nb_values = listof(relic.get(star + "_nb_eff_value"))
    unresolved = 0

    def rev(m):
        nonlocal unresolved
        i, j = int(m.group(1)), int(m.group(2))
        cs = wb.cs.get(cs_ids[i]) if i < len(cs_ids) else None
        if cs:
            effs = listof(cs.get("link_skill_eff_id"))
            invoke = listof(cs.get("invoke_value_category"))
            if j < len(invoke) and invoke[j] == "VALUE_CATEGORY_EFF_VALUE" and i < len(cs_values):
                return cs_values[i]
            if j < len(effs) and effs[j] in wb.se and wb.se[effs[j]].get("eff_value") not in (None, ""):
                return str(wb.se[effs[j]]["eff_value"])
        if i < len(cs_values) and j == 0:
            return cs_values[i]
        unresolved += 1
        return m.group(0)

    def nbev(m):
        nonlocal unresolved
        n = int(m.group(1))
        if n < len(nb_values):
            return nb_values[n]
        unresolved += 1
        return m.group(0)

    out = re.sub(r"#rev_(\d+)_(\d+)#", rev, raw)
    out = re.sub(r"#nbev_(\d+)#", nbev, out)
    return out, unresolved


TEAM_RE = re.compile(r"\ballies\b|\bally\b", re.I)


PURE_STAT = re.compile(
    r"^\+?\s*(-?\d+(?:\.\d+)?)\s*%\s*(attack|defense|max hp|max health|critical chance|critical damage|damage amount|shield gain amount|heal amount)$"
    r"|^(attack|defense|max hp|max health|critical chance|critical damage|damage amount|shield gain amount|heal amount)\s*\+?\s*(-?\d+(?:\.\d+)?)\s*%$"
)
CONDITION_START = re.compile(r"^(in |on |if |when |at |for |during |upon )", re.I)
ALLY_STAT = re.compile(r"^\+?\s*(\d+(?:\.\d+)?)\s*%\s*ally (attack|defense|max hp|max health|critical chance|critical damage)$", re.I)


CARD_PLACEHOLDER = re.compile(r"(?:\b\d+(?:\.\d+)?\s+)?\^card@([^^]*)\^")


def card_name(card_id, matched, table=None):
    """The English name of a ^card@<id>^ placeholder (text table "card@name@<id>"), keeping the count in front of it ("create 1 Rocket Punch").
    An id with no name reads "a special card", and its leading count is dropped ("create a special card")."""
    name = clean((table or TEXT).get("card@name@" + card_id, ""))
    if not name:
        return "a special card"
    count = re.match(r"(\d+(?:\.\d+)?)\s+", matched)
    return f"{count.group(1)} {name}" if count else name


def name_cards(line, source, table=None):
    """5.0.139: put the card names into the text of a classified line. The kinds and keywords were read with "a special card" in the text, so a
    card named "Shield Blast" does not make its piece a Shield piece."""
    if "^card@" not in source:
        return line
    names = [card_name(m.group(1), m.group(0), table) for m in CARD_PLACEHOLDER.finditer(source)]
    it = iter(names)
    line["text"] = re.sub(r"(?:\b\d+(?:\.\d+)?\s+)?a special card", lambda m: next(it, m.group(0)), line["text"])
    # The names are only for reading: the advisor and the keyword tips skip them (a card called "Shield Blast" is not a Shield effect).
    created = [n for n in (clean((table or TEXT).get("card@name@" + m.group(1), "")) for m in CARD_PLACEHOLDER.finditer(source)) if n]
    if created and table is None:
        line["createdCards"] = created
    return line


# A line reaches another combatant only when its own words name one (the piece-wide target list holds every effect of the piece).
OTHER_COMBATANT_RE = re.compile(r"combatant|allies|ally|party|teammate|other character", re.I)


def settle_scope(line, structured_targets):
    """Scope comes from the game's own text (gameText when it differs): team only when it says ally/allies.
    scopeHint team only when this line names another combatant and the piece has a character-targeted effect."""
    shown = line.get("gameText") or line["text"]
    line.pop("scopeHint", None)
    if "flavor" in line.get("kinds", []):
        return line
    line["scope"] = "team" if TEAM_RE.search(shown) else "self"
    if line["scope"] == "self" and any(t.startswith("TARGET_UNIT_CHAR_") for t in structured_targets) and OTHER_COMBATANT_RE.search(shown):
        line["scopeHint"] = "team"
    return line


def classify_line(text, raw, structured_targets, nb_kinds, flavor=False):
    text = re.sub(r"(?<=[A-Za-z])#\d+", "", text)
    text = re.sub(r"\^card@[^^]*\^", "a special card", text)
    scope = "team" if TEAM_RE.search(text) else "self"
    lowered = text.lower().rstrip(".")
    if flavor:
        return {"text": text, "scope": "self", "kinds": ["flavor"], "keywords": [], "structuredTargets": []}
    # Plain stat parts: "+18% Attack", "On odd turns, +8% Attack, +12% Defense", "In Chaos Order battles, +10% Defense", "+8% ally Attack".
    stats, rest, condition = [], [], []
    segments = [x.strip() for x in lowered.split(",") if x.strip()]
    # "At the start of battle, +20% Shield" (Absolute Zero Tetrahedron eq_pub_030 / eq_pub_ca_030) is Shield Gain Amount for the whole
    # battle: the rip gives it the same SKILL_EFF_SHIELD_VALUE_ADD status as The Golden Rule (cs00_0269), see the vault note
    # "CZN - Heal and Shield Formula Research 2026-11-27". Only this exact wording is read this way.
    bs = re.fullmatch(r"at the start of battle, \+(\d+(?:\.\d+)?)\s*% shield", lowered)
    if bs:
        segments = ["+" + bs.group(1) + "% shield gain amount"]
    # "Increase Shield Gain Amount by 25%" reads the same as "+25% Shield Gain Amount".
    segments = [re.sub(r"^increase (shield gain amount|heal amount) by (\d+(?:\.\d+)?)\s*%$", r"+\2% \1", x) for x in segments]
    for seg in segments:
        m = PURE_STAT.match(seg)
        am = ALLY_STAT.match(seg)
        if m and not rest:
            num, word = (m.group(1), m.group(2)) if m.group(1) else (m.group(4), m.group(3))
            stats.append({"stat": STAT_WORDS[word], "value": number(num)})
        elif rest and (m or am):
            rest.append(seg)
        elif am:
            stats.append({"stat": STAT_WORDS[am.group(2).lower()], "value": number(am.group(1))})
        elif not stats and CONDITION_START.match(seg):
            condition.append(seg)
        else:
            rest.append(seg)
    kinds = []
    if any(x["stat"] not in ("damageAmount", "shieldGain", "healAmount") for x in stats):
        kinds.append("stat")
    checks = [
        ("damage", r"damage|fixed damage|punishment|aftershock|tenacity"),
        ("crit", r"critical (chance|damage|hit)|\bcrit"),
        ("shield", r"shield"),
        ("heal", r"\bheal\b|\brecover(y)?\b|\bcure\b|regenerat"),
        ("card", r"\bdraw\b|exhaust|retain|discard|\bcards? in hand|\bcreate\b|graveyard|stockpile|upgrade card|attack card"),
        ("stress", r"stress"),
        ("energy", r"\bap\b|\benergy\b"),
        ("status", r"action count|vulnerable|weaken|agony|thorns|morale|haste|resonance|ravage|break|counterattack|immunity|inspiration|scorched|impair|surge|bind|quietus"),
    ]
    for kind, pattern in checks:
        if re.search(pattern, lowered):
            kinds.append(kind)
    if not kinds:
        kinds.append("status" if keywords(raw) else "other")
    line = {"text": text, "scope": scope, "kinds": kinds, "keywords": keywords(raw)}
    if stats:
        line["stats"] = stats
        line["statsOnly"] = not rest
    if condition and stats:
        line["condition"] = ", ".join(condition)
    freq = None
    fm = re.search(r"\(\s*(\d+)\s*time\(?s?\)?\s*per\s*(turn|battle|activation)", lowered)
    if fm:
        freq = f"{fm.group(1)} per {fm.group(2)}"
    if freq:
        line["frequency"] = freq
    for pattern, label in [
        (r"at the start of (the )?battle", "battle start"),
        (r"at the start of (the )?turn", "turn start"),
        (r"at the end of (the )?turn", "turn end"),
        (r"at the end of (the )?battle", "battle end"),
        (r"on odd turns", "odd turns"),
        (r"on even turns", "even turns"),
    ]:
        if re.search(pattern, lowered):
            line["timing"] = label
            break
    line["structuredTargets"] = sorted(set(structured_targets))
    # scope and scopeHint are settled per line by settle_scope() once the game's own wording (gameText) is known.
    if nb_kinds:
        line["nbEff"] = sorted(set(nb_kinds))
    return line


# 5.0.127 (the owner, kit-aware relic estimate): the piece's effects read from the game's own effect rows, not from the text. The chain is
# relic s5_link_cs_id -> cs (buff) -> skill_eff rows; a "set a buff" row (SKILL_EFF_CS_SET_ADD*) links further buffs. A buff that passes its
# value on (invoke VALUE_CATEGORY_EFF_VALUE) multiplies the row's eff_value by it (Rune Lance 1 x 25 = 25; Branch of Eternity 50 x 1 = 50;
# Harmonization: Heart of the Jewel 2 x 1 = X+2). The first condition id on the way down is the effect's condition.
EFFECT_KEEP = {
    "DAMAGE_VALUE_ADD": "damageAmount", "SHIELD_VALUE_ADD": "shieldGain", "CURE_VALUE_ADD": "healAmount",
    "CRITICAL_DAMAGE_VALUE_ADD": "critDmg", "CRITICAL_PCT_VALUE_ADD": "critRate", "STAT_ATK_VALUE_ADD": "atkPct", "STAT_DEF_VALUE_ADD": "defPct",
    "X_COST_RUN_ADD": "xAdd", "DMG_IGNORE_COND": "procDamage", "DMG": "procDamage", "SHIELD_IGNORE_COND": "procShield",
    "HEAL": "procRecover", "CURE_IGNORE_COND": "procHeal",
}
TEXT_WORD = {"damageAmount": r"damage amount", "shieldGain": r"shield", "healAmount": r"heal", "critDmg": r"critical damage", "critRate": r"critical chance",
             "atkPct": r"attack", "defPct": r"defense",
             # Triggered effects (review 5.0.127): the shown text is the number the game resolves for the piece.
             "procDamage": r"(?:fixed )?damage", "procShield": r"(?:fixed )?shield", "procHeal": r"(?:fixed )?heal", "procRecover": r"recover"}
PROC_KINDS = {"procDamage", "procShield", "procHeal", "procRecover"}
# The word a piece's text uses next to the number of an effect reached through a shared buff ("+20% Damage" for Damage Amount).
SHARED_WORD = {"damageAmount": r"damage", "shieldGain": r"shield", "healAmount": r"heal", "critDmg": r"critical damage", "critRate": r"critical",
               "atkPct": r"attack", "defPct": r"defense", "procDamage": r"damage", "procShield": r"shield", "procHeal": r"heal", "procRecover": r"recover"}
# 5.0.128: passive stat rows (relic nb_eff EFF_STAT_UP_OWNER, opt "atk_inc_rate_10" = +10% Attack, "cri_dec_5" = -5% Critical Chance). Dull Bone
# Blade, Corrupted Core, Singing Sword... keep their stat only here.
NB_STAT = [(r"atk_inc_rate_(\d+)", "atkPct", 1), (r"def_inc_rate_(\d+)", "defPct", 1), (r"cri_dmg_(\d+)", "critDmg", 1), (r"cri_dec_(\d+)", "critRate", -1),
           (r"cri_(\d+)", "critRate", 1)]


def nb_stats(relic, wb):
    out = []
    for nb_id in listof(relic.get("s5_link_nb_eff_id")):
        nb = wb.nb.get(nb_id)
        # EFF_STAT_UP_TEAM raises the whole team, the wearer included (Tentacles of a Ruined Age: 8% Attack).
        if not nb or nb.get("nb_eff") not in ("EFF_STAT_UP_OWNER", "EFF_STAT_UP_TEAM"):
            continue
        opt = str(nb.get("opt_multiple_link") or "")
        for pattern, kind, sign in NB_STAT:
            m = re.fullmatch(pattern, opt)
            if m:
                out.append({"kind": kind, "eff": "NB_STAT_UP_OWNER", "value": sign * int(m.group(1)), "valueType": "VALUE_COMMON", "attrs": [],
                            "condition": None, "target": "TARGET_UNIT_OWNER"})
                break
    return out


# 5.0.129: statuses (Punishment, Vulnerable, Mark...) and the game's own description of each keyword in the pieces' text. A status is a
# shared buff with a tooltip title (tooltip@title@t_<cs id>); a piece applies it with a "set buff" row (Flame of Purification: 1 x cs00_0207).
STATUS_NAME = {k[len("tooltip@title@t_"):]: clean(re.sub(r"<[^>]+>", "", v)) for k, v in TEXT.items() if k.startswith("tooltip@title@t_cs")}
# Review 5.0.131: a buff names its status through its own tooltip id (link_tooltip_id): Scorched des_cs_20000 -> T_DES_CS_20000, Aftershock
# eid_cs_00006, the "Morale for 1 turn" variant cs00_0057 -> Morale's T_CS00_0001. A buff without one (cs00_0267, "+N% Damage") is no status.
TOOLTIP_OF = {cid: str(r.get("link_tooltip_id")).lower() for cid, r in SHARED_CS.items() if str(r.get("link_tooltip_id") or "none").lower() != "none"}
for _cid, _tid in TOOLTIP_OF.items():
    _title = TEXT.get("tooltip@title@" + _tid)
    if _title and _cid not in STATUS_NAME:
        STATUS_NAME[_cid] = clean(re.sub(r"<[^>]+>", "", _title))
STATUS_NAME_LOWER = {v.lower(): k for k, v in STATUS_NAME.items() if k.startswith("cs00_")}
# Status words a random pick can name that have no status tooltip with numbers (still listed so "one of these" is complete).
KNOWN_STATUS_WORDS = {"scorched"}
# Words a piece uses for a boost of a status (Wings of Light: "3 Counter Surge" raises Counterattack).
BOOST_WORDS = {"counterattack": ("counter surge",)}
# Keywords whose text form differs from the tooltip title.
KEYWORD_ALIAS = {"exhausted": "exhaust", "weakened": "weaken", "action point": "ap", "action points": "ap"}


def calc(expr):
    """{cal}100-75{/} in a tooltip: + - * / left to right, numbers only."""
    parts = re.findall(r"\d+(?:\.\d+)?|[-+*/]", expr)
    if not parts or not re.fullmatch(r"[\d.\s+\-*/]+", expr):
        return None
    total, op = float(parts[0]), None
    for p in parts[1:]:
        if p in "+-*/":
            op = p
            continue
        v = float(p)
        total = total + v if op == "+" else total - v if op == "-" else total * v if op == "*" else total / v if op == "/" and v else total
    return number(total)


def status_rows(cs_id):
    cs = SHARED_CS.get(cs_id)
    return [SHARED_SE.get(x) for x in listof((cs or {}).get("link_skill_eff_id"))]


def tooltip_text(tid, table=None):
    """The game's tooltip text with the status's own numbers filled in (#result_coeff_ev_0# = 200%, #ev_0# = 50, {cal}100-75{/} = 25)."""
    raw = (table or TEXT).get("tooltip@desc@" + tid, "")
    effs = status_rows(tid[2:]) if tid.startswith("t_cs") else []

    def ev(n):
        e = effs[n] if n < len(effs) else None
        return number(e.get("eff_value")) if e else None

    missing = []

    def need(v):
        if v is None:
            missing.append(1)
            return ""
        return v

    raw = re.sub(r"#result_coeff_ev_(\d+)#", lambda m: need(f"{ev(int(m.group(1)))}%" if ev(int(m.group(1))) is not None else None), raw)
    raw = re.sub(r"#ev_(\d+)#", lambda m: need(str(ev(int(m.group(1)))) if ev(int(m.group(1))) is not None else None), raw)
    raw = re.sub(r"\{cal\}([^{]*)\{/\}", lambda m: need(str(calc(m.group(1))) if calc(m.group(1)) is not None else None), raw)
    # Review 5.0.129: a number the data does not give (Aftershock "% Fixed Damage") leaves the description out rather than half-filled;
    # #tv# (turns) is the only token dropped on purpose.
    raw = raw.replace("#tv#", "")
    if re.search(r"#[^#\s]+#", raw):
        missing.append(1)
    if missing:
        return ""
    raw = raw.replace("--", "-")  # "-#ev_0#%" with a negative value (Fortitude -20)
    raw = re.sub(r"<br\s*/?>|\\n|\n", ". ", raw)
    text = clean(re.sub(r"<[^>]+>|\[/?[a-z]+\]", "", raw))
    text = re.sub(r"(?<=[a-z0-9%)])(?=[A-Z][a-z])", ". ", text)  # sentences the game joins without a space ("by 1Upon activation")
    text = re.sub(r"\s+([.,])", r"\1", re.sub(r"\s*\.\s*\.", ".", re.sub(r"\(\s*\)", "", text))).strip(" .")
    return text + "." if text else ""


def status_info(cs_id):
    """What a status does, for the estimate: its damage parts (card % x stat, Fixed / Defense-Based / Extra Attack / DoT, no crit) and, read
    from the game's own text, whether it raises damage taken (Vulnerable) or Damage Amount per stack (Morale). Others are defensive."""
    tid = TOOLTIP_OF.get(cs_id, "t_" + cs_id)
    text = tooltip_text(tid)
    if not text and cs_id in STATUS_NAME:
        # A status without a tooltip of its own (Scorched): the keyword tooltip with the same title.
        tid = next((k[len("tooltip@title@"):] for k, v in TEXT.items() if k.startswith("tooltip@title@") and clean(re.sub(r"<[^>]+>", "", v)) == STATUS_NAME[cs_id]
                    and ("tooltip@desc@" + k[len("tooltip@title@"):]) in TEXT), None)
        text = tooltip_text(tid) if tid else ""
    parts = []
    for e in status_rows(cs_id):
        if not e or e.get("eff") not in ("SKILL_EFF_DMG", "SKILL_EFF_DMG_IGNORE_COND"):
            continue
        attrs = listof(e.get("eff_attr"))
        parts.append({"value": number(e.get("eff_value")) or 0, "fixed": "DMG_ATTR_FIX" in attrs, "def": "DMG_ATTR_BASE_ON_DEF" in attrs,
                      "extra": "DMG_ATTR_ADDITIONAL_ATTACK" in attrs, "dot": "DMG_ATTR_DOT_ATTACK" in attrs, "noCrit": "DMG_ATTR_NO_STAT_CRI" in attrs})
    info = {"name": STATUS_NAME.get(cs_id, cs_id), "text": text, "parts": parts}
    game = tooltip_text(tid, TEXT_GAME) if tid and text else ""
    if game and game != text:
        info["gameText"] = game
    # A status that raises another status's damage per stack (Counter Surge: +30% Counterattack each).
    for e in status_rows(cs_id):
        if e and e.get("eff") == "SKILL_EFF_TARGET_CS_VALUE_ADD" and listof(e.get("link_cs_id")):
            info["boosts"] = {"status": listof(e["link_cs_id"])[0], "value": number(e.get("eff_value")) or 0}
            break
    m = re.search(r"damage taken increased by (\d+(?:\.\d+)?)%", text.lower())
    if m:
        info["damageTaken"] = number(m.group(1))
    m = re.search(r"\+(\d+(?:\.\d+)?)% damage amount for each", text.lower())
    if m:
        info["damageAmountPerStack"] = number(m.group(1))
    return info


def keyword_glossary(keywords):
    """keyword -> the game's tooltip (status tooltips first, they carry the numbers)."""
    titles = {}
    for k, v in TEXT.items():
        if k.startswith("tooltip@title@") and ("tooltip@desc@" + k[len("tooltip@title@"):]) in TEXT:
            titles.setdefault(clean(re.sub(r"<[^>]+>", "", v)).lower(), []).append(k[len("tooltip@title@"):])
    out = {}
    for kw in sorted(keywords):
        ids = titles.get(KEYWORD_ALIAS.get(kw, kw), [])
        if not ids:
            continue
        tid = next((i for i in ids if i.startswith("t_cs")), ids[0])
        text = tooltip_text(tid)
        if text:
            out[kw] = {"name": clean(re.sub(r"<[^>]+>", "", TEXT["tooltip@title@" + tid])), "text": text, "status": tid[2:] if tid.startswith("t_cs") else None}
            game = tooltip_text(tid, TEXT_GAME)
            if game and game != text:
                out[kw]["gameText"] = game
    return out


def effects_of(relic, wb, line_texts, lines=(), *, chaos_equipment=False):
    keywords = {k for line in lines for k in line.get("keywords") or []}
    cs_ids = listof(relic.get("s5_link_cs_id"))
    cs_values = listof(relic.get("s5_cs_value"))
    text = " | ".join(line_texts)  # a separator, so a pattern never runs from one line into the next
    lowered = text.lower()
    text_numbers = {float(x) for x in re.findall(r"(\d+(?:\.\d+)?)", text)}
    out = []
    status_seen = {}

    def shown_in_text(kind, value):
        word = SHARED_WORD.get(kind)
        num = re.escape(str(number(value)))
        return bool(word) and any(re.search(r"(?<![\d.])" + num + r"\s*%[^|.]*?" + word, t.lower()) or re.search(word + r"[^|.]*?(?<![\d.])" + num + r"\s*%", t.lower()) for t in line_texts)

    def walk(cs_id, inherited, cond, depth, shared=False, raws=()):
        cs = wb.cs.get(cs_id)
        if not cs or depth > 3:
            return
        shared = shared or cs_id not in wb.own_cs
        invoke = listof(cs.get("invoke_value_category"))
        cap = cs.get("overlay_value_max")
        for j, se_id in enumerate(listof(cs.get("link_skill_eff_id"))):
            se = wb.se.get(se_id)
            if not se:
                continue
            value = number(se.get("eff_value")) or 0
            if j < len(invoke) and invoke[j] == "VALUE_CATEGORY_EFF_VALUE" and inherited is not None:
                value = number(value * inherited)
            c = se.get("eff_link_condition_id")
            c = c if c and c != "none" else cond
            eff = se["eff"].replace("SKILL_EFF_", "")
            if eff.startswith("CS_SET_ADD") and listof(se.get("link_cs_id")):
                for sub in listof(se["link_cs_id"]):
                    # 5.0.129: a status the piece's text names is kept as "applies N x <status>" (its own numbers are in relic-keywords.json).
                    name = STATUS_NAME.get(sub, "").lower()
                    # A status counts when the text names it, also when the line's keyword list misses it (Voracious Swarm: Morale).
                    if name and (re.search(r"\b" + re.escape(name) + r"\b", lowered) or name in keywords or KEYWORD_ALIAS.get(name) in keywords or any(KEYWORD_ALIAS.get(k) == name for k in keywords)):
                        # Review 5.0.129: the n-th application of a status takes the n-th line that names it (Bug Killer: "1 Agony" and "If it is
                        # an Invader battle, add 1 Agony"), so stacks and frequency come from its own line.
                        naming = [ln for ln in lines if name in ln["text"].lower()]
                        nth = status_seen.get(sub, 0)
                        status_seen[sub] = nth + 1
                        line = naming[min(nth, len(naming) - 1)] if naming else None
                        st = {"kind": "status", "eff": eff, "value": value, "valueType": se.get("eff_value_type_1"), "attrs": [], "condition": c,
                              "target": se.get("target_unit_type"), "status": sub}
                        if line and line.get("frequency"):
                            st["frequency"] = line["frequency"]
                        # The stacks the text names win ("1 Punishment ... (2 times per turn)": the chain also carries the per-turn count).
                        m = re.search(r"(\d+)\s+" + re.escape(name), line["text"].lower()) if line else None
                        if m:
                            st["value"] = int(m.group(1))
                        # "3 random effects among Vulnerable, Weaken or Impair", "1 of either Vulnerable or Mark": one of them per trigger.
                        if line and re.search(r"random(ly)? (effect|inflict)|\beither\b|random effect", line["text"].lower()):
                            st["random"] = True
                            # Every status the line offers, also those without numbers (Scorched), so the pick reads right.
                            offered = sorted(line.get("keywords") or [], key=len, reverse=True)
                            if offered:
                                found = re.findall(r"\b(" + "|".join(re.escape(k) for k in offered) + r")\b", line["text"].lower())
                                st["randomFrom"] = [w.title() for w in dict.fromkeys(found) if STATUS_NAME_LOWER.get(w) or w in KNOWN_STATUS_WORDS]
                        m = re.search(r"(\d+)% chance", line["text"].lower()) if line else None
                        if m:
                            st["chance"] = int(m.group(1))
                        out.append(st)
                        continue
                    walk(sub, value, c, depth + 1, shared, raws + (number(se.get("eff_value")),))
                continue
            # 5.0.131: a piece that raises a status's own damage ("Increase Damage Amount of Counterattack by 40%", Wings of Light "3 Counter
            # Surge" = 3 x 30%) when the text names that status.
            if eff == "TARGET_CS_VALUE_ADD" and listof(se.get("link_cs_id")):
                sub = listof(se["link_cs_id"])[0]
                name = STATUS_NAME.get(sub, "").lower()
                if name and (name in lowered or any(w in lowered for w in BOOST_WORDS.get(name, ()))):
                    boost = {"kind": "statusBoost", "eff": eff, "value": value, "valueType": se.get("eff_value_type_1"), "attrs": [], "condition": c,
                             "target": se.get("target_unit_type"), "status": sub}
                    # Stacks the text names for a boost word ("3 Counter Surge": 3 x 30%).
                    for w in BOOST_WORDS.get(name, ()):
                        m = re.search(r"(\d+)\s+" + re.escape(w), lowered)
                        if m:
                            boost["stacks"] = int(m.group(1))
                            boost["boostName"] = w.title()
                    out.append(boost)
                continue
            kind = EFFECT_KEEP.get(eff)
            if not kind or (kind == "procDamage" and se.get("target_unit_type", "").startswith("TARGET_UNIT_OWNER")):
                continue
            # A shared buff is also how statuses work (Vulnerable, Weaken, Damage Reduction, Morale reach DAMAGE_VALUE_ADD with their own
            # numbers): such an effect counts only when the piece's text shows its number with the matching word (Amorphous Cube "+25%
            # Damage Amount" yes; Viadeus's Reactor "1 Damage Reduction" -> 85 no).
            if shared and not shown_in_text(kind, value):
                # A shared buff that already holds the piece's number (Light Combat Suit: cs00_0008 = 20, the piece passes 20 on, 20 x 20
                # = 400): the plain number when the text shows that one.
                plain = number(se.get("eff_value")) or 0
                # 5.0.131: or the number the piece passes on (Trumpet of Revelation: the row says 1, the piece 20: "+20% Damage").
                passed = number(inherited) if inherited is not None else None
                match = next((v for v in (plain, passed, *raws) if v is not None and shown_in_text(kind, v)), None)
                if match is None:
                    continue
                value = match
            e = {"kind": kind, "eff": eff, "value": value, "valueType": se.get("eff_value_type_1"), "attrs": listof(se.get("eff_attr")), "condition": c,
                 "target": se.get("target_unit_type")}
            types, talents, egos = listof(se.get("target_card_set_card_type")), listof(se.get("target_card_set_talent")), listof(se.get("target_card_set_ego_type"))
            rarity = listof(se.get("target_card_set_opt_rarity"))
            if types or talents or egos or rarity:
                e["cards"] = {"types": types, "talents": talents, "egoTypes": egos, "rarity": rarity}
            if cap and str(cap).isdigit() and int(cap) > 1:
                e["maxStacks"] = int(cap)
            if "MONSTER_AMOUNT" in str(se.get("eff_value_type_1")):
                e["perEnemy"] = True
            out.append(e)

    for i, cs_id in enumerate(cs_ids):
        walk(cs_id, number(cs_values[i]) if i < len(cs_values) else None, None, 0, raws=(number(cs_values[i]) if i < len(cs_values) else None,))
    walked = {(e["kind"], e["value"]) for e in out}
    out += [e for e in nb_stats(relic, wb) if (e["kind"], e["value"]) not in walked]
    # 5.0.131 (the owner: "every card calculated if possible"): two effects the game keeps as passive card attributes, read with their numbers from
    # the text (the data holds one row per star): DMG-Based Recovery (Bloodstone of the Void: DMG_ATTR_LEECH_HP_PCT_6) and extra hits
    # (Bloom: Resolute Gauntlets "+1 Hit Count to Basic Attack Cards", Mountain of Corpses, The Destruction of Erysichthon "5% chance").
    for ln in lines:
        t = ln["text"].lower()
        freq = {"frequency": ln["frequency"]} if ln.get("frequency") else {}
        m = re.search(r"(\d+)% dmg-based recovery", t)
        if m:
            out.append({"kind": "leech", "eff": "DMG_ATTR_ADD_PASSIVE", "value": int(m.group(1)), "valueType": "VALUE_COMMON", "attrs": [],
                        "condition": "cd_atk_use_oc" if "attack card is activated" in t else None, "target": "TARGET_UNIT_OWNER", **freq})
        # Max HP % (Sphere of Randomness): only Recover amounts use it.
        m = re.search(r"\+(\d+)% max (?:hp|health)|max (?:hp|health) \+(\d+)%|decrease max (?:hp|health) by (\d+)%", t)
        if m:
            out.append({"kind": "hpPct", "eff": "HP_MAX_UP_PCT", "value": int(m.group(1) or m.group(2)) if (m.group(1) or m.group(2)) else -int(m.group(3)), "valueType": "VALUE_COMMON", "attrs": [], "condition": None,
                        "target": "TARGET_UNIT_OWNER"})
        m = re.search(r"\+(\d+) hit count|add (\d+) hit", t)
        if m:
            hit = {"kind": "hitAdd", "eff": "COUNT_VALUE_ADDITIONAL", "value": int(m.group(1) or m.group(2)), "valueType": "VALUE_COMMON", "attrs": [],
                   "condition": None, "target": "TARGET_UNIT_OWNER",
                   "cards": {"types": ["CARD_ATK"], "talents": [], "egoTypes": [], "rarity": [], **({"basicOnly": True} if "basic attack" in t else {})}, **freq}
            ch = re.search(r"(\d+)% chance", t)
            if ch:
                hit["chance"] = int(ch.group(1))
            # Review 5.0.131: "add 1 Hit to the first Attack Card activated" works once (per battle / turn), not on every hit.
            if "first attack card" in t:
                hit["once"] = True
            out.append(hit)
    # 1. A row that says 0 takes the number the text shows for that kind of effect (Formica's Broken Spear: 6% for each enemy). A triggered
    # effect whose number is not in the text at all takes the text's number too (Incomprehensible Holy Object: the rows multiply to 12800,
    # the piece says 80% Fixed Shield; Branch of the Sacred Tree: 35% of the Recover Amount).
    for e in out:
        word = TEXT_WORD.get(e["kind"])
        if word and (e["value"] == 0 or (e["kind"] in PROC_KINDS and float(e["value"]) not in text_numbers)):
            m = re.search(r"(\d+(?:\.\d+)?)\s*%[^.,|]*?" + word, lowered) or re.search(word + r"[^.,|]*?(\d+(?:\.\d+)?)\s*%", lowered)
            if m:
                e["value"] = number(m.group(1))
                e["fromText"] = True
    # 2. Identical effects (same kind, value and cards) count as many times as their number appears in the text, at least once: the
    # trigger chains differ (Raider's Scanning Gear: start of turn / first Attack Card) but the piece gives the bonus once.
    unique, seen = [], {}
    for e in out:
        # A status keeps its condition in the key: two applications with different triggers are two effects (Bug Killer).
        key = json.dumps({k: v for k, v in e.items() if k not in ("maxStacks", "fromText") and (k != "condition" or e["kind"] == "status")}, sort_keys=True)
        times = max(1, len(re.findall(r"(?<![\d.])" + re.escape(str(e["value"])) + r"\s*%", lowered)))
        if seen.get(key, 0) < times:
            seen[key] = seen.get(key, 0) + 1
            unique.append(e)
    out = unique
    # 3. "Per enemy" also when the text puts it right after this effect's number; ~ when the number is not in the text at all. A bonus the data
    # gives no card filter, while its text line limits it to Attack Cards or All-Target Attacks, gets that filter from the text (review 5.0.127:
    # Invader Observation Logs, Formica's Perfect Spear).
    for e in out:
        if e["kind"] in ("damageAmount", "critDmg", "critRate") and "cards" not in e:
            line = next((t.lower() for t in line_texts if re.search(r"(?<![\d.])" + re.escape(str(e["value"])) + r"\s*%", t)), "")
            if re.search(r"all-target", line):
                e["cards"] = {"types": ["CARD_ATK"], "talents": [], "egoTypes": [], "rarity": [], "allTarget": True}
                e["cardsFromText"] = True
            elif re.search(r"\battack cards?\b", line) and not re.search(r"ally attack|allies", line):
                e["cards"] = {"types": ["CARD_ATK"], "talents": [], "egoTypes": [], "rarity": []}
                e["cardsFromText"] = True
        # 5.0.128: limits only the text states: "to Extra Attacks" (Second Method), "Cost of 1 or less" / "Cost of 0" / "2-Cost or higher".
        if e["kind"] in ("damageAmount", "critDmg", "critRate"):
            line = next((t.lower() for t in line_texts if re.search(r"(?<![\d.])" + re.escape(str(e["value"])) + r"\s*%", t)), "")
            # Only the clause with this effect's number: "Damage Amount by 20% per enemy, +10% Critical Chance for 1-Cost or lower Attack
            # Cards" limits the Critical Chance, not the Damage Amount (Mutation: Formica's Perfect Spear).
            line = next((c for c in line.split(",") if re.search(r"(?<![\d.])" + re.escape(str(e["value"])) + r"\s*%", c)), line)
            limits = {}
            if chaos_equipment and e.get("cards") and re.search(r"\bbasic attack cards?\b", line):
                limits["basicOnly"] = True
            if re.search(r"\bextra attacks?\b", line) and not re.search(r"(when|on|after|if)[^,|]*extra attack", line):
                limits["extraOnly"] = True
            # Not a trigger's cost ("When a 2-Cost or higher card is Exhausted, ... the next card": Dream of the Devourer).
            def cost(pattern):
                m = re.search(pattern, line)
                if not m or re.search(r"\b(when|if|after|on)\b[^,|]*(?:" + pattern + ")", line):
                    return None
                return int(next(g for g in m.groups() if g is not None))
            low = cost(r"(?:cost of |cost |with cost )(\d+) or (?:less|lower)|(\d+)-cost or (?:less|lower)")
            high = cost(r"(?:cost of )(\d+) or (?:higher|more)|(\d+)-cost or (?:higher|more)")
            exact = cost(r"(?:cost of |with cost )(\d+)(?! or)")
            if low is not None:
                limits["maxCost"] = low
            if high is not None:
                limits["minCost"] = high
            if exact is not None and low is None and high is None:
                limits["maxCost"] = limits["minCost"] = exact
            # Review 5.0.128: "ally Arena cards" (Bangle of Valor) are the special cards the piece creates, never a kit card.
            if re.search(r"\barena cards?\b", line):
                e["cards"] = {**e.get("cards", {"types": [], "talents": [], "egoTypes": [], "rarity": []})}
                e["cards"]["talents"] = sorted(set(e["cards"].get("talents", [])) | {"TALENT_ARENA"})
                e["cardsFromText"] = True
            if limits:
                e["cards"] = {**e.get("cards", {"types": [], "talents": [], "egoTypes": [], "rarity": []}), **limits}
                e["cardsFromText"] = True
        if re.search(r"(?<![\d.])" + re.escape(str(e["value"])) + r"\s*%[^.,;|]*?(for each|per) enem", lowered):
            e["perEnemy"] = True
        if TEXT_WORD.get(e["kind"]) and float(e["value"]) not in text_numbers:
            e["approx"] = True
    return out


def source_of(item_id, reward_tags):
    if "prologue" in reward_tags and item_id not in CHAOS_PROLOGUE_RELICS:
        return "tutorial"
    # Key to the Twisted Dream is a story piece (Adelheid's story_map_contents, uk_evt_s06), though its id is an event id.
    if item_id == "eq_event_1055_01":
        return "story"
    families = [
        ("eq_tut", "tutorial"), ("eq_story", "story"), ("eq_event", "event"), ("eq_arena", "arena"), ("eq_pub", "public"), ("eq_chr", "character"),
        ("eq_p_", "camp-public"), ("eq_inv", "invader"), ("eq_nih", "nihilum"), ("eq_sec", "sekred"), ("eq_dll", "diallos"), ("eq_var", "variant"),
    ]
    for prefix, name in families:
        if item_id.startswith(prefix):
            return name
    m = re.match(r"eq_(ds|g)(\d\d)", item_id)
    if m:
        return "season" if m.group(1) == "ds" else "season-general"
    return "other"


def main():
    meta_rows = rows("tier_monster_stat@tier_monster_stat.json")
    bands = {}
    for r in meta_rows:
        key = r["link_equip_stat_define_id"]
        if key == "9999":
            continue
        lv = int(r["monster_level"])
        lo, hi = bands.get(key, (lv, lv))
        bands[key] = (min(lo, lv), max(hi, lv))
    tiers = []
    for r in rows("equip_stat_define@equip_stat_define.json"):
        if r["id"] == "9999":
            continue
        lo, hi = bands.get(r["id"], (None, None))
        tiers.append({"tier": int(r["id"]), "levelFrom": lo, "levelTo": hi, "attack": number(r["s_atk"]), "defense": number(r["s_def"]), "health": number(r["s_hp"])})
    rates = {k: float(CONSTANTS[f"equ_stat_rarity_{k}_rate"]) for k in ("common", "uncommon", "rare", "legend", "unique")}

    collection = {}
    # 5.0.133 (the owner's tester): relics are filed by the Chaos world whose collection book lists them (chaos_collection_relic ids start
    # with the world, chaos_NN_relic_MM). A piece in no world's book is General (not tied to one world).
    worlds_of = {}
    for tname, pointfile in (("chaos", "chaos_collection_relic@chaos_collection_relic.json"), ("assault", "assault_collection_relic@assault_collection_relic.json")):
        for r in rows(pointfile):
            collection.setdefault(r["link_relic_id"], {})[tname] = [number(x) for x in listof(r["point"])]
            m = re.match(r"(chaos_\d+)_relic", str(r.get("id")))
            if tname == "chaos" and m:
                worlds_of.setdefault(r["link_relic_id"], set()).add(m.group(1))
    chaos_rows = sorted(rows("chaos@chaos.json", optional=True), key=lambda r: int(r.get("sort") or 0))
    pools, faction_worlds, direct_encounters, random_encounters, delang_filters = drop_worlds(chaos_rows)
    break_in = index("break_in@break_in.json").get(CONSTANTS.get("deep_trauma_break_in"), {})
    battle_routes = battle_relic_drops(chaos_rows, break_in)
    chaos_names = {r["id"]: TEXT.get(r["title"], r["id"]) for r in chaos_rows}
    world_of_savedata = {r["link_savedata_season_id"]: r["id"] for r in chaos_rows if r.get("link_savedata_season_id") not in (None, "", "none")}
    world_of_season = {r["link_disaster_season_id"]: world_of_savedata.get(r["id"]) for r in rows("savedata_season@savedata_season.json", optional=True)}

    # Relics new in each Chaos season (event_disaster.new_link_relic_id); the highest season id is the live one.
    new_in = {}
    live_season = None
    for r in rows("event_disaster@event_disaster.json"):
        for rid in listof(r["new_link_relic_id"]):
            new_in[rid] = r["link_disaster_season_id"]
        if live_season is None or r["link_disaster_season_id"] > live_season:
            live_season = r["link_disaster_season_id"]

    # Season tags (including Arena) and season bans both use the map in meta.seasonWorlds.
    def season_worlds_of(season_tags, tname):
        if tname in ("assault", "multi"):
            return set()
        return {world_of_season.get(f"disaster_s{t[2:]}") for t in season_tags} - {None}

    def chaos_worlds_of(item, tname, seasons, bans):
        relic_id = item["id"]
        tags = set(listof(item.get("reward_tag")))
        if tname not in ("base", "disaster") or source_of(relic_id, tags) == "tutorial" or "tutorial" in tags:
            return []
        banned_worlds = season_worlds_of(
            [tag.removesuffix("_ban") for tag in bans if re.fullmatch(r"ds\d{2}_ban", tag)], tname)
        season_worlds = season_worlds_of(seasons, tname)
        book_worlds = worlds_of.get(relic_id, set())
        if season_worlds:
            found = season_worlds
        elif tags - {"prologue"} == {"fgt", "delang"}:
            found = set(chaos_names)
        # Rune Code uses the Diallos book to scope its verified pool routes.
        elif {"delang", "encounter"} < tags and len(tags) == 3 and relic_id != "eq_dll_007":
            faction = (tags - {"delang", "encounter"}).pop()
            found = faction_worlds.get("chaos_religion" if faction == "chr" else faction, set())
        else:
            found = book_worlds | pool_worlds(item, pools, fixed_encounter="encounter" in tags)
        if relic_id == "eq_p_inv_001":
            # Twin Swords also shares the Invader equipment pool in seasonal stages.
            found |= {world for eligible, _ in matching_battle_routes(item, tags, battle_routes)
                      for world in eligible or ()}
        return sorted(found - banned_worlds)

    def obtain_of(item, worlds, source, tname):
        tags = set(listof(item.get("reward_tag")))
        fixed_encounter = ("encounter" in tags and "delang" not in tags
                           and item["id"] != "eq_p_inv_001")
        kinds = set()
        shop = False
        for world in worlds:
            kinds.update(direct_encounters[world].get(item["id"], ()))
            # Follow the random pools for relics with a verified pool route.
            if fixed_encounter or not number(item.get("reward_ratio")):
                continue
            for rule, encounter_types in random_encounters[world]:
                if matches_equipment_filter(item, tags, rule):
                    kinds.update(encounter_types)
            if "delang" in tags and any(matches_equipment_filter(item, tags, rule) for rule in delang_filters[world]):
                shop = True
        # Core of Chimework is a Golden Music Box reward (uk_805_s02, ms_chap05_00 maps).
        # Key to the Twisted Dream is from Adelheid's story_map_contents (uk_evt_s06).
        if item["id"] == "eq_event_1055_01":
            kinds.add("EVENT_STORY")
        elif source == "story":
            kinds.add("STORY")
        chaos_equipment = tname in ("base", "disaster") and source not in ("tutorial", "story", "event")
        drops, drops_by_world = monster_drops_of(item, tags, worlds, battle_routes) if chaos_equipment and not fixed_encounter else ([], {})
        # the owner confirmed in game (2026-12-13): Kentris shares Criticism of Discord's
        # Senectus drop. The variant tag misses this route. No world list is confirmed.
        kentris = item["id"] == "eq_p_var_006"
        if kentris and "Senectus" not in drops:
            drops = sorted([*drops, "Senectus"])
        single_drop = chaos_equipment and item["rarity"] == "RARITY_UNIQUE" and number(break_in.get("break_in_max_cnt")) == 1 and (
            kentris or any(
                eligible is None and number(reward.get("choice_value")) == 1 and matches_equipment_filter(item, tags, rule)
                for eligible, _, reward, rule in battle_routes
            )
        )
        return {
            **({"exclusiveDropGroup": "deep-trauma"} if single_drop else {}),
            "encounterTypes": sorted(kinds),
            "delangShop": shop,
            "worlds": worlds,
            "monsterDrops": drops,
            "monsterDropsByWorld": drops_by_world,
        }

    items = []
    unresolved_total = 0
    new_wording_used, old_wording_only = [], []
    for tname, prefix in TABLES.items():
        # Joint Operation (relic(multi)) exists only in rips from 12012026 on: an older rip simply has no such pieces.
        if tname == "multi" and not os.path.exists(os.path.join(DB, prefix + "@relic.json")):
            continue
        wb = Workbook(prefix)
        for r in rows(prefix + "@relic.json"):
            if r["relic_type"] not in SLOTS or "_test_" in r["id"]:
                continue
            raw = TEXT.get(r["s5_description"], "")
            resolved, unresolved = resolve(raw, r, wb)
            # The game's current wording for the screen, resolved with the same row values.
            game_raw = TEXT_GAME.get(r["s5_description"], "")
            game_resolved = None
            if game_raw != raw:
                g_resolved, g_unresolved = resolve(game_raw, r, wb)
                if unresolved and not g_unresolved:
                    # The old wording cannot be filled in for this piece (its placeholders changed): the new wording is the only one that reads.
                    raw, resolved, unresolved = game_raw, g_resolved, 0
                    new_wording_used.append(r["id"])
                elif not g_unresolved:
                    # A new wording with unresolved placeholders must not reach the screen: keep only text for this piece.
                    game_resolved = (game_raw, g_resolved)
            unresolved_total += unresolved
            raw_lines = [x for x in re.split(r"<br\s*/?>", raw, flags=re.I) if clean(x)]
            res_lines = [x for x in re.split(r"<br\s*/?>", resolved, flags=re.I) if clean(x)]
            targets = []
            for cs_id in listof(r["s5_link_cs_id"]):
                cs = wb.cs.get(cs_id)
                if not cs:
                    continue
                for se_id in listof(cs.get("link_skill_eff_id")):
                    se = wb.se.get(se_id)
                    if se and se.get("target_unit_type"):
                        targets.append(se["target_unit_type"])
            # Card filters of the effect rows (which cards a buff reaches): card type, talent and ego type (BLUE = Justice), all required together.
            card_filters = []
            for cs_id in listof(r["s5_link_cs_id"]):
                cs = wb.cs.get(cs_id)
                for se_id in listof((cs or {}).get("link_skill_eff_id")):
                    se = wb.se.get(se_id)
                    if not se:
                        continue
                    types, talents, egos = listof(se.get("target_card_set_card_type")), listof(se.get("target_card_set_talent")), listof(se.get("target_card_set_ego_type"))
                    if types or talents or egos:
                        card_filters.append({"eff": se["eff"], "value": number(se.get("eff_value")), "cardTypes": types, "talents": talents, "egoTypes": egos})
            nb_kinds = [wb.nb[i]["nb_eff"] for i in listof(r["s5_link_nb_eff_id"]) if i in wb.nb]
            flavor = not listof(r["s5_link_cs_id"]) and not listof(r["s5_link_nb_eff_id"])
            lines = [name_cards(classify_line(clean(res_lines[i]), raw_lines[i] if i < len(raw_lines) else "", targets, nb_kinds, flavor), clean(res_lines[i])) for i in range(len(res_lines))]
            if game_resolved:
                g_raw_lines = [x for x in re.split(r"<br\s*/?>", game_resolved[0], flags=re.I) if clean(x)]
                g_res_lines = [x for x in re.split(r"<br\s*/?>", game_resolved[1], flags=re.I) if clean(x)]
                if len(g_res_lines) != len(lines):
                    old_wording_only.append(r["id"])
                else:
                    for i, line in enumerate(lines):
                        shown = name_cards(classify_line(clean(g_res_lines[i]), g_raw_lines[i] if i < len(g_raw_lines) else "", targets, nb_kinds, flavor), clean(g_res_lines[i]), TEXT_GAME)["text"]
                        if shown != line["text"]:
                            line["gameText"] = shown
            for line in lines:
                settle_scope(line, targets)
            tag = listof(r["link_extra_tag_id"])
            seasons = sorted({t for t in tag if re.fullmatch(r"ds\d\d", t)})
            assault_seasons = sorted({t for t in tag if re.fullmatch(r"ca_ds\d\d", t)})
            ban = sorted({t for t in tag if t.endswith("_ban")})
            source = source_of(r["id"], listof(r.get("reward_tag")))
            worlds = chaos_worlds_of(r, tname, seasons, ban)
            items.append(
                {
                    "id": r["id"],
                    "name": TEXT.get(r["name"], r["name"]),
                    "slot": SLOTS[r["relic_type"]],
                    "rarity": RARITIES.get(r["rarity"], r["rarity"]),
                    "table": tname,
                    "source": source,
                    "seasons": seasons,
                    "assaultSeasons": assault_seasons,
                    "ban": ban,
                    "tags": [t for t in tag if t not in seasons and t not in assault_seasons and t not in ban],
                    "assaultTags": listof(r.get("assault_tag")),
                    "hammerUse": r.get("hammer_use") == "y",
                    "icon": (r.get("icon_name") or "").split("/")[-1],
                    "rewardTag": listof(r.get("reward_tag")),
                    "noStack": any("cannot stack" in line["text"].lower() for line in lines) or any((wb.cs.get(c) or {}).get("overlay_rule") == "OVERLAY_GLOBAL_UNIQUE" for c in listof(r["s5_link_cs_id"])),
                    "cardFilters": card_filters,
                    "effects": effects_of(r, wb, [line["text"] for line in lines], lines, chaos_equipment=tname in ("base", "disaster")),
                    "stackTalents": sorted({"TALENT_" + m.upper() for line in lines for m in re.findall(r"for each (\w+) card of this unit stacked", line["text"])}),
                    "sortieOnly": tname == "assault",
                    "jointOnly": tname == "multi",
                    "newInSeason": new_in.get(r["id"]),
                    "chaosWorlds": worlds,
                    "obtain": obtain_of(r, worlds, source, tname),
                    "lines": lines,
                    "collectionPoints": collection.get(r["id"]),
                }
            )
    items.sort(key=lambda x: (x["table"], x["id"]))

    reinforce = []
    seasons_of = {}
    for r in rows("disaster_collection_reinforce@disaster_collection_reinforce.json"):
        seasons_of[r["link_relic_reinforce_id"]] = r["link_disaster_season_id"]
    wb = Workbook("relic_reinforce")
    for r in rows("relic_reinforce@relic_reinforce.json"):
        raw = TEXT.get(r["description"], "")
        game_raw = TEXT_GAME.get(r["description"], "")

        def cs_ev(m, r=r):
            cs = wb.cs.get((listof(r["link_cs_id"]) or [None])[0])
            if cs:
                effs = listof(cs.get("link_skill_eff_id"))
                j = int(m.group(2))
                if j < len(effs) and effs[j] in wb.se:
                    return str(wb.se[effs[j]].get("eff_value"))
            return m.group(0)

        text = clean(re.sub(r"#cs_ev_(\d+)_(\d+)#", cs_ev, raw))
        game_text = clean(re.sub(r"#cs_ev_(\d+)_(\d+)#", cs_ev, game_raw))
        if re.search(r"#\w+#", text) and not re.search(r"#\w+#", game_text):
            raw, text = game_raw, game_text  # the old wording cannot be filled in: use the new one
            new_wording_used.append(r["id"])
        row = {
            "id": r["id"],
            "type": r["reinforce_type"],
            "season": seasons_of.get(r["id"]),
            "text": text,
            "scope": "team" if TEAM_RE.search(text) else "self",
            "keywords": keywords(raw),
            "unresolved": bool(re.search(r"#\w+#", text)),
        }
        if game_text != text and not re.search(r"#\w+#", game_text):
            row["gameText"] = game_text
        reinforce.append(row)

    entities = []
    for r in rows("savedata_entity@savedata_entity.json"):
        try:
            equips = json.loads(r["equip_datas"]) if r["equip_datas"] else []
        except ValueError:
            equips = []
        entities.append(
            {
                "id": r["id"],
                "characterId": r["link_char_base_id"],
                "type": r["entity_type"],
                "title": TEXT.get(r["title"], r["title"]),
                "relics": [{"id": e.get("res_id"), "star": number(e.get("star_grade"))} for e in equips],
            }
        )

    if new_wording_used:
        print("new wording used (old placeholders unresolved): " + ", ".join(new_wording_used))
    if old_wording_only:
        print("old wording only (line count differs): " + ", ".join(old_wording_only))
    unresolved_lines = sum(1 for it in items for ln in it["lines"] if re.search(r"#\w+#", ln["text"]))
    data = {
        "meta": {
            "rip": os.path.basename(os.path.normpath(RIP)),
            "items": len(items),
            "bySlot": {s: sum(1 for i in items if i["slot"] == s) for s in SLOTS.values()},
            "unresolvedLines": unresolved_lines,
            "note": "Flat stat of a piece = statTiers[star] x rarityRates[rarity], rounded (star n uses tier n; Weapon gives Attack, Armor Defense, Accessory Health). Confirmed on screen 2026-11-22: Core Disassembler (Rare weapon) 1 star Attack 25; Rune Code (Rare accessory) Health 20 / 54 / 75 at 1 / 3 / 5 stars; Guardian Core (Legend accessory) 3 stars Health 60; Twisted Discipline (Legend armor) 3 stars Defense 23. Scope: team when the line says ally/allies (the app's rule), else self; structuredTargets and scopeHint are kept for audit.",
            "slotStat": {"weapon": "attack", "armor": "defense", "accessory": "health"},
            "liveSeason": live_season,
            "chaosNames": chaos_names,
            "newestChaos": world_of_season.get(live_season),
            # Chaos season (event_disaster id) -> the Chaos world it is played in; the boss lists name the world, not the season number.
            "seasonWorlds": {k: v for k, v in sorted(world_of_season.items()) if v},
            "seasonNames": {f"ds{n:02d}": TEXT.get(f"chaos@title@disaster_s{n:02d}", "") for n in range(1, 10) if TEXT.get(f"chaos@title@disaster_s{n:02d}")},
            "sortieNote": "sortieOnly = the piece is in the relic(assault) table (Sortie equipment); In the game, Sortie relics cannot be acquired or saved. newInSeason = the Chaos season whose event_disaster.new_link_relic_id lists the piece; liveSeason = the newest season id in event_disaster.",
        },
        "statTiers": tiers,
        "rarityRates": rates,
        "items": items,
        "reinforce": reinforce,
        "saveData": entities,
    }
    print(f"relics: {len(items)} items, {sum(len(i['lines']) for i in items)} effect lines ({unresolved_lines} with an unresolved placeholder), "
          f"{len(reinforce)} refinements, {len(entities)} premade Save Data")
    spec = [("items", "id"), ("reinforce", "id"), ("saveData", "id"), ("statTiers", "tier"), ("rarityRates", None)]
    importer_diff.publish_json("relics", data, APP, REL_OUT, spec, OPTS)
    # 5.0.129: the game's description of every keyword in the pieces' text (hover in the app) and what each applied status does.
    used = {e["status"] for i in items for e in i["effects"] if e["kind"] in ("status", "statusBoost") and e.get("status")}
    used = sorted(used | {status_info(s).get("boosts", {}).get("status") for s in used} - {None})
    glossary = {
        "meta": {
            "rip": os.path.basename(os.path.normpath(RIP)),
            "note": "keywords: the game's tooltip for each keyword in relic texts, numbers filled from the status rows. statuses: what each status a "
                    "piece applies does (parts = its damage, card % of Attack or Defense-Based; damageTaken / damageAmountPerStack read from its "
                    "own text). Display only.",
        },
        "keywords": keyword_glossary({k for i in items for line in i["lines"] for k in line.get("keywords") or []}),
        "statuses": {s: status_info(s) for s in used},
    }
    importer_diff.publish_json("relic-keywords", glossary, APP, os.path.join("data", "game", "relic-keywords.json"), [("keywords", None), ("statuses", None)], OPTS)
    # 5.0.132 (the owner: accuracy, enemy defense): the game's enemy stat levels (mon_stat stat_1 .. stat_200) with Defense and the damage multiplier
    # the game applies against them (dmg_decrease_rate: level 135 = 0.3357, level 170 = 0.3226). Fixed Damage ignores it.
    levels = []
    for r in rows("mon_stat@mon_stat.json", optional=True):
        m = re.fullmatch(r"stat_(\d+)", str(r.get("id")))
        if m and r.get("dmg_decrease_rate"):
            levels.append({"level": int(m.group(1)), "def": number(r.get("stat_def")) or 0, "rate": float(r["dmg_decrease_rate"])})
    levels.sort(key=lambda x: x["level"])
    enemy = {
        "meta": {
            "rip": os.path.basename(os.path.normpath(RIP)),
            "note": "mon_stat stat_<level>: the enemy level's Defense and dmg_decrease_rate, which the app applies as a damage multiplier (Fixed Damage left as it is: the game says it ignores persistent effects; stages use their own enemy rows). "
                    "Display only: the Relics compare estimate can apply one level instead of 0 defense.",
        },
        "levels": levels,
    }
    importer_diff.publish_json("enemy-defense", enemy, APP, os.path.join("data", "game", "enemy-defense.json"), [("levels", "level")], OPTS)


if __name__ == "__main__":
    main()
