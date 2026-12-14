"""Build data/game/character-cards.json: every playable combatant's cards with the game's own numbers (5.0.127, kit-aware relic estimate).

Usage (from the app folder):
  py -I scripts/data-extraction/import_character_cards.py . "..\\tools\\CZN Ripper\\11202026_Rip" [--dry-run] [--out <folder>]
  --dry-run prints what would be added / changed / removed and writes nothing; --out writes into <folder>\\data\\game\\ (see importer_diff.py).

Read from the rip (db\\<workbook>@<sheet>.json, English names in text\\en\\text.json):
  kit        char_base@char_combatant: start_1..4, spark_card_1..4 (unique), collapse_skill (Ego card)
  family     card(*)@card.json rows c_<id>_<base>_rspN (epiphanies), _mutN / _mut (split / mutation), c_<id>_creN (created cards)
             Manifestation upgrades (_pot, _lbk) have no name in the game text and are left out (the estimate uses the base numbers).
  effects    card(*)@skill_eff.json via card.link_skill_eff_id:
               SKILL_EFF_DMG / DMG_IGNORE_COND / DMG_COOP  damage, eff_value = card % (100 = 100%), eff_count_value = hits
               eff_attr DMG_ATTR_BASE_ON_DEF = Defense-Based Damage, DMG_ATTR_ADDITIONAL_ATTACK = Extra Attack, DMG_ATTR_DOT_ATTACK = DoT,
               DMG_ATTR_FIX = Fixed Damage, DMG_ATTR_LEECH_SHIELD_PCT_N = DMG-Based Shield N%
               SKILL_EFF_SHIELD  shield %,  SKILL_EFF_CURE  heal %,  SKILL_EFF_HEAL  Recover (% of max HP)
               SKILL_EFF_VALUE_CHANGE_PASSIVE with VALUE_X_COST_MULTIPLY  "+N% base Damage Amount for each X"
  cost       -1 = X-cost (spends all AP; X = AP spent)
Display data for the Relics compare estimate. Nothing here changes a score or an optimizer result.
"""
import json
import os
import re
import sys
import importlib.util

sys.dont_write_bytecode = True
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
REL_OUT = os.path.join("data", "game", "character-cards.json")


def table(name):
    with open(os.path.join(DB, name), encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, list) else list(data.values())


# the owner's rule (2026-12-01): text keeps the old wording the math reads (TEXT), gameText is the game's current wording (TEXT_GAME) for the screen.
TEXT_GAME, TEXT, _LEGACY = legacy_text.load(APP, RIP)

lst = lambda v: [x for x in re.sub(r"[\[\]\s]", "", str(v or "")).split(",") if x and x != "none"]
strip = lambda s: re.sub(r"\s+", " ", re.sub(r"\[/?[a-z]+\]", "", re.sub(r"<[^>]+>", "", str(s or "")))).strip()


def number(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0
    return int(f) if f == int(f) else f


cards, effects = {}, {}
for fn in sorted(os.listdir(DB)):
    if re.fullmatch(r"card(\(.+\))?@card\.json", fn):
        for c in table(fn):
            cards[c["id"]] = c
    if re.fullmatch(r"card(\(.+\))?@skill_eff\.json", fn):
        for e in table(fn):
            effects[e["id"]] = e

# Statuses a card applies (SKILL_EFF_CS_SET_ADD* / TRIGGER_CS -> cs(*)@cs -> cs(*)@skill_eff): Extra Attacks, DoT ticks, later shields and
# heals live there (Nia's Mute Accent -> cs00_0264 -> 150% Extra Attack). They count for what the kit can do and for the Extra Attack /
# DoT rows, never for the card's own hit (marked "status").
statuses, status_effects = {}, {}
for fn in sorted(os.listdir(DB)):
    if re.fullmatch(r"cs\(.+\)@cs\.json", fn):
        for c in table(fn):
            statuses[c["id"]] = c
    if re.fullmatch(r"cs\(.+\)@skill_eff\.json", fn):
        for e in table(fn):
            status_effects[e["id"]] = e

DAMAGE = {"SKILL_EFF_DMG", "SKILL_EFF_DMG_IGNORE_COND", "SKILL_EFF_DMG_COOP"}


def convert(e, status):
    kind = e["eff"]
    attrs = lst(e.get("eff_attr"))
    vt = e.get("eff_value_type_1") or "VALUE_COMMON"
    # 5.0.131: "VALUE_NONE" on a damage % is a plain number (Arabella's The Art of Unmaking: 200% Damage, the only one). Only damage: any other
    # kind with it is reported so a later rip is looked at, never read silently (review 5.0.131).
    if vt == "VALUE_NONE":
        if kind in DAMAGE:
            vt = "VALUE_COMMON"
        elif kind in ("SKILL_EFF_SHIELD", "SKILL_EFF_CURE", "SKILL_EFF_HEAL"):
            print(f"note: VALUE_NONE on {kind} {e.get('id')} kept as it is (not a plain number until checked)")
    ct = e.get("eff_count_value_type") or "VALUE_COMMON"
    if kind in DAMAGE:
        k = "damage"
    elif kind == "SKILL_EFF_SHIELD":
        k = "shield"
    elif kind == "SKILL_EFF_CURE":
        k = "heal"
    elif kind == "SKILL_EFF_HEAL":
        k = "recover"
    elif kind in ("SKILL_EFF_VALUE_CHANGE_PASSIVE", "SKILL_EFF_DAMAGE_VALUE_ADD") and vt == "VALUE_X_COST_MULTIPLY":
        k = "damageAmountPerX"
    elif kind == "SKILL_EFF_DAMAGE_VALUE_ADD" and e.get("target_card_set") == "CARD_SET_THIS_CARD" and not status:
        # 5.0.132 (the owner: accuracy): the card's own "+N% Damage Amount" on itself (Luke's Silver Shot +100%, Beryl's Charged Shot Epiphany 5
        # +80%). A condition ("If the target has Shield") counts as met like relic conditions; "for each ..." changes in the fight (valueType).
        k = "damageAmountSelf"
    elif kind == "SKILL_EFF_CARD_DRAW":
        k = "draw"
    elif kind == "SKILL_EFF_CARD_DISCARD":
        k = "discard"
    else:
        return None
    x = {"kind": k, "value": number(e.get("eff_value")), "valueType": vt}
    count = number(e.get("eff_count_value"))
    if k in ("damage", "shield", "heal"):
        # X-cost: "VALUE_X_COST_MULTIPLY" = value x X (Khalipe's Absolute Protection); a count of "VALUE_X_COST_ADD" = X + count times
        # (Fei's Soulfire Dance: 100% x (X+1) hits).
        if vt == "VALUE_X_COST_MULTIPLY":
            x["perX"] = True
        if ct == "VALUE_X_COST_ADD":
            x["hitsX"] = count
        elif ct != "VALUE_COMMON":
            x["hitsVary"] = True
    if k == "damage":
        x["hits"] = count if ct == "VALUE_COMMON" and count >= 1 else 1
        x["def"] = "DMG_ATTR_BASE_ON_DEF" in attrs
        x["extra"] = "DMG_ATTR_ADDITIONAL_ATTACK" in attrs
        x["dot"] = "DMG_ATTR_DOT_ATTACK" in attrs
        x["fixed"] = "DMG_ATTR_FIX" in attrs
        leech = [int(a.rsplit("_", 1)[1]) for a in attrs if a.startswith("DMG_ATTR_LEECH_SHIELD_PCT_")]
        if leech:
            x["leechShield"] = leech[0]
    if e.get("eff_link_condition_id") not in (None, "none"):
        x["conditional"] = True
    if status:
        x["status"] = True
    return x


def status_chain(cs_ids, depth, seen):
    out = []
    for cid in cs_ids:
        if cid in seen or depth > 2:
            continue
        seen.add(cid)
        st = statuses.get(cid)
        if not st:
            continue
        for eid in lst(st.get("link_skill_eff_id")):
            e = status_effects.get(eid)
            if not e:
                continue
            x = convert(e, True)
            if x:
                out.append(x)
            out += status_chain(lst(e.get("link_cs_id")), depth + 1, seen)
    return out


def card_effects(card):
    out = []
    seen = set()
    for eid in lst(card.get("link_skill_eff_id")):
        e = effects.get(eid)
        if not e:
            continue
        x = convert(e, False)
        if x:
            out.append(x)
        out += status_chain(lst(e.get("link_cs_id")), 0, seen)
    return out


def card_text(card, fallback_desc=None, text=None, left=None):
    """The card's game text with its numbers filled in from its own effect rows: #..._N# reads row N (value, or count for *ecv*),
    #cs_ev_N_M# reads effect M of the status row N applies, #dmg_attr_leech_shield_N# the DMG-Based Shield % of row N."""
    rows = [effects.get(e) for e in lst(card.get("link_skill_eff_id"))]

    def row(n):
        return rows[n] if n < len(rows) else None

    def fill(m):
        kind, n = m.group(1), int(m.group(2))
        r = row(n)
        if not r:
            return ""
        if "ecv" in kind or "ectc" in kind:
            return str(number(r.get("eff_count_value")))
        if kind.startswith("dmg_attr_leech_shield"):
            pct = [a.rsplit("_", 1)[1] for a in lst(r.get("eff_attr")) if a.startswith("DMG_ATTR_LEECH_SHIELD_PCT_")]
            return pct[0] if pct else ""
        v = number(r.get("eff_value"))
        return f"{v}%" if kind in ("result_coeff_ev", "result_damage", "result_damage_noecv", "n_result_damage", "during_result_coeff_ev") else str(v)

    def cs_fill(m):
        r = row(int(m.group(2)))
        links = lst((r or {}).get("link_cs_id"))
        st = statuses.get(links[0]) if links else None
        effs = lst((st or {}).get("link_skill_eff_id"))
        j = int(m.group(3))
        e = status_effects.get(effs[j]) if j < len(effs) else None
        return str(number(e.get("eff_value"))) if e else ""

    text = text or TEXT
    raw = text.get(card.get("desc"), "") or text.get(fallback_desc or "", "")  # epiphanies without own text use their base card text
    raw = re.sub(r"#(during_)?cs_ev_(\d+)_(\d+)#", cs_fill, raw)
    raw = re.sub(r"#(result_coeff_pct_off_ev|result_damage_pct_off|result_coeff_ev|result_damage_noecv|result_damage|n_result_damage|during_result_coeff_ev|result_ev|during_result_ev|during_ev|result_ecv|final_ecv|n_final_ecv|result_ectc|final_ectc|ectc|ecv|ev|dmg_attr_leech_shield)_(\d+)#", fill, raw)
    raw = re.sub(r"\^card@([^^]+)\^", lambda m: strip(text.get(cards.get(m.group(1), {}).get("name", ""), "")) or "a card", raw)
    raw = raw.replace("#xvalue#", "")

    def cal(m):
        try:
            v = 1.0
            for part in m.group(1).split("*"):
                v *= float(part)
            return str(number(v))
        except ValueError:
            return "?"

    if left is not None:
        left.append(bool(re.search(r"#[^#]*#|\{cal\}", raw)))  # a placeholder no row filled in
    raw = re.sub(r"#[^#]*#(?=\s*%)", "?", raw)  # a missing percent reads "?%", not "+%"
    raw = re.sub(r"#[^#]*#", "", raw)
    raw = re.sub(r"\{cal\}([^{]*)\{/\}", cal, raw)
    raw = re.sub(r"\^[^^]*\^", "", raw)
    raw = raw.replace("[/]", "").replace("$X$", "X")
    out = strip(re.sub(r"<br\s*/?>", " / ", re.sub(r"\$([^$]*)\$", lambda m: m.group(1), raw)))
    out = re.sub(r"\(\s*\)|\[\s*\]", "", out).replace("%%", "%")
    out = re.sub(r"(?<=[A-Za-z])#\d+", "", out)  # the game's keyword ids ("Ravage#2", "Retain#1")
    out = re.sub(r"(\d+(?:\.\d+)?%)\1", lambda m: m.group(1), out)  # a number written twice by two tokens ("450%450%")
    return re.sub(r"\s+([,.])", r"\1", re.sub(r"\s{2,}", " ", out)).strip(" /")


def creates(card):
    """Card ids a card can create: ^card@id^ in its text and card links on its effect rows and the statuses they apply."""
    out = set(re.findall(r"\^card@([^^]+)\^", TEXT.get(card.get("desc"), "")))
    stack, seen = list(lst(card.get("link_skill_eff_id"))), set()
    while stack:
        eid = stack.pop()
        if eid in seen:
            continue
        seen.add(eid)
        e = effects.get(eid) or status_effects.get(eid)
        if not e:
            continue
        for k, v in e.items():
            if "card" in k and "link" in k:
                out |= {x for x in lst(v) if x in cards}
        for cs_id in lst(e.get("link_cs_id")):
            stack += lst((statuses.get(cs_id) or {}).get("link_skill_eff_id"))
    return out


def talents(card):
    return sorted({re.sub(r"(_\d+)+$", "", t) for t in lst(card.get("talent")) if t != "TALENT_NONE"})


NEW_WORDING_USED = []
UNFILLED = []  # cards whose final text still has a raw {cal..} or #word# token: the importer stops (nothing written). It does not look for keyword ids.
NO_ROW = []  # cards where a placeholder had no row to fill it (shown as "?%" or dropped); known and reported, not fatal
LEFTOVER = re.compile(r"\{/?cal|#\w+#")


def entry(cid, role, of=None, epiphany=None):
    c = cards[cid]
    name = strip(TEXT.get(c["name"], "")) or None
    fallback = cards.get(of or "", {}).get("desc")
    left, game_left = [], []
    text = card_text(c, fallback, None, left)
    game = card_text(c, fallback, TEXT_GAME, game_left)
    pcts = lambda s: sorted(re.findall(r"(\d+(?:\.\d+)?)\s*%", s or ""))
    if game and ((left and left[0] and game_left and not game_left[0]) or pcts(text) != pcts(game)):
        # The old wording leaves a placeholder unfilled, or its % numbers differ from the new wording's (the card's rows changed, so the old
        # placeholders read the wrong rows: Hugo c_1043_uni1 "1% x 1", Lucas c_1021_uni2_rsp5 "1%", 12012026 rip): use the new wording.
        text = game
        NEW_WORDING_USED.append(cid)
        left = game_left
    # Nothing raw may reach the app: no {cal..} or #token# (a #word# placeholder) in the text used for the math or in the one shown.
    if LEFTOVER.search(text or "") or LEFTOVER.search(game or ""):
        UNFILLED.append(cid)
    elif (left and left[0]) or "?%" in (text or ""):
        NO_ROW.append(cid)  # a placeholder no effect row filled in (known for epiphany / created cards): reported below
    shown = {"gameText": game} if game and game != text else {}
    return {
        "id": cid, "name": name, "role": role, "of": of, "epiphany": epiphany,
        "cost": number(c.get("cost")), "category": c.get("card_category"), "rarity": c.get("rarity"), "target": c.get("target_for_ui"),
        "talents": talents(c), "effects": card_effects(c), "text": text, **shown,
        # 5.0.128: the card's art (card_skin_set -> public/game/cards/<art>.webp, written by update_art_from_rip.py).
        "art": c.get("card_skin_set") if c.get("card_skin_set") not in (None, "none") else None,
        # 5.0.131: a Basic card (the game's sort SORT_START: Rapid Fire, not the unique starting card) for "Basic Attack Cards" pieces.
        **({"basic": True} if c.get("sort") == "SORT_START" else {}),
    }


app_chars = json.load(open(os.path.join(APP, "data", "game", "characters.json"), encoding="utf-8"))
app_chars = app_chars if isinstance(app_chars, list) else app_chars.get("characters", list(app_chars.values()))
APP_BY_NAME = {c["name"].lower(): c for c in app_chars}
combatants = {r["id"]: r for r in table("char_base@char_combatant.json")}

out = {}
for b in table("char_base@char_base.json"):
    if b.get("char_type") != "CHAR_COMBATANT" or b.get("char_use_playable") != "YES":
        continue
    gid = b["id"]
    name = strip(TEXT.get(b["name"], ""))
    app = APP_BY_NAME.get(name.lower())
    comb = combatants.get(gid)
    if not app or not comb:
        print("no app character for", name)
        continue
    kit = []
    slots = [("start", f"start_{i}_link_card_id") for i in range(1, 5)] + [("unique", f"spark_card_{i}_link_card_id") for i in range(1, 5)] + [("ego", "collapse_skill_link_card_id")]
    seen = set()
    for role, key in slots:
        base = comb.get(key)
        if not base or base == "none" or base not in cards or base in seen:
            continue
        seen.add(base)
        kit.append(entry(base, role))
        for cid in sorted(cards):
            m = re.fullmatch(re.escape(base) + r"_rsp(\d)", cid)
            if m:
                kit.append(entry(cid, "epiphany", base, int(m.group(1))))
        for cid in sorted(cards):
            m = re.fullmatch(re.escape(base) + r"(_rsp\d)?_mut\d*", cid)
            if m:
                kit.append(entry(cid, "split", base + (m.group(1) or ""), None))
    for cid in sorted(cards):
        if re.fullmatch(rf"c_{gid}_cre\d+(_mut\d*)?", cid):
            kit.append(entry(cid, "created"))
    # 5.0.128: which kit card (or epiphany) makes each created / split card, for the picker label ("from Firing Preparation, Epiphany 2"); and
    # the character's own cards a kit card creates under another id (Renoa's Dirge Bullet: Finale, c_1041_bhc1). Manifestation upgrades
    # (_lbk, _pot) stay out.
    makers = {}
    for _ in range(2):  # created cards that create others (two levels)
        ids = {c["id"] for c in kit}
        for c in list(kit):
            if c["role"] in ("created", "split") and c["id"] not in makers:
                continue
            for ref in sorted(creates(cards[c["id"]])):
                if ref == c["id"]:
                    continue
                makers.setdefault(ref, [])
                if c["id"] not in makers[ref]:
                    makers[ref].append(c["id"])
                if ref not in ids and ref.startswith(f"c_{gid}_") and not re.search(r"_(lbk|pot)", ref) and ref in cards:
                    kit.append(entry(ref, "created"))
                    ids.add(ref)
    for c in kit:
        if c["role"] in ("created", "split"):
            c["from"] = makers.get(c["id"], [])
        # 5.0.130: a card with no numbers of its own that puts designed cards in hand records them ("creates ..." in the picker); a split
        # choice (Adelheid's "Friends from Fairy Tales" Doggie / Teddy -> c_1055_cre1 / cre2) is estimated as the card it gives.
        if not any(e["kind"] in ("damage", "shield", "heal", "recover") for e in c["effects"]):
            gives = []
            for eid in lst(cards[c["id"]].get("link_skill_eff_id")):
                e = effects.get(eid) or {}
                if e.get("eff") == "SKILL_EFF_CARD_GET" and e.get("target_card_set") == "CARD_SET_DESIGNED":
                    gives += [x for x in lst(e.get("target_card_set_opt_multiple_link")) if any(k["id"] == x for k in kit)]
            if gives:
                c["gives"] = list(dict.fromkeys(gives))
    out[app["id"]] = {"gameId": gid, "name": name, "cards": kit}

doc = {
    "meta": {
        "rip": os.path.basename(os.path.normpath(RIP)),
        "characters": len(out),
        "cards": sum(len(c["cards"]) for c in out.values()),
        "note": "Game numbers per card: value is the card % (100 = 100%); def = Defense-Based Damage; cost -1 = X-cost. Manifestation upgrades (_pot, _lbk) are not included.",
    },
    "characters": out,
}
if NEW_WORDING_USED:
    print("new wording used (old placeholders unresolved or % numbers differ): " + ", ".join(NEW_WORDING_USED))
if NO_ROW:
    print(f"note: {len(NO_ROW)} cards have a placeholder no effect row fills in (shown as \"?%\" or dropped); not new unless this count grows")
if UNFILLED:
    sys.exit("character-cards: raw {cal} / #token# / keyword id left in the resolved text of: " + ", ".join(UNFILLED)
             + ". Fix card_text() / the overlay before importing; nothing was written.")
print(f"character-cards: {len(out)} characters, {doc['meta']['cards']} cards")
importer_diff.publish_json("character-cards", doc, APP, REL_OUT, [("characters", None)], OPTS)
