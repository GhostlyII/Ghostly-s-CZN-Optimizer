"""Build data/game/character-play.json: how the game itself describes each playable combatant's play style.

Usage (from the app folder):
  py -I scripts/data-extraction/import_character_play.py . "..\\tools\\CZN Ripper\\11202026_Rip" [--dry-run] [--out <folder>]
  --dry-run prints what would be added / changed / removed and writes nothing; --out writes the file into <folder>\\data\\game\\ instead
  of the app (see importer_diff.py).

Read from the rip (db\\<workbook>@<sheet>.json, English text in text\\en\\text.json):
  guide          chaos_assault@combatant_guide@<id> (one sentence)           text
  specialty      combatant_info@specialty@<id>_info                          text
  relicTags      char_combatant.assault_relic_tag (+ _value)                 the game's keyword tags for the character
  cards          card(*)@card.json rows `c_<id>_*` without upgrade variants  name, cost, category, talents, $keywords$, text
  talents        count of cards per talent (TALENT_BIND_1_20 -> TALENT_BIND)  Bind is a card TALENT, not a word in the text
  saveData       savedata_entity GOODS rows (title + description)            the build themes the game sells
Display data for the Relic advisor (2026-11-22). Nothing here changes a score or an optimizer result.
"""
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
REL_OUT = os.path.join("data", "game", "character-play.json")


def table(name):
    with open(os.path.join(DB, name), encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, list) else []


# Advisor data, never shown: it reads the old wording the math keeps (the owner, 2026-12-01), so no gameText here.
_GAME, TEXT, _LEGACY = legacy_text.load(APP, RIP)

strip = lambda s: re.sub(r"\s+", " ", re.sub(r"\[/?[a-z]+\]", "", re.sub(r"<[^>]+>", "", str(s or "")))).strip()
text = lambda key: strip(TEXT.get(key, "")) if key and key != "none" else ""
lst = lambda v: [x for x in re.sub(r"[\[\]\s]", "", str(v or "")).split(",") if x and x != "none"]
# A "$...$" pair that spans text (stray dollar signs) is not a keyword: keep short pieces without edge spaces or commas.
keywords = lambda raw: sorted({m.group(1) for m in re.finditer(r"\$([^$#]+)\$", str(raw or "")) if m.group(1) == m.group(1).strip() and "," not in m.group(1) and len(m.group(1)) <= 40})
VARIANT = re.compile(r"_(rsp\d*|mut\d*|pot|lbk|pot_mut|lbk_mut)(_|$)")
ATTRIBUTE = {"RED": "passion", "GREEN": "order", "BLUE": "justice", "ORANGE": "instinct", "PURPLE": "void"}

app_chars = json.load(open(os.path.join(APP, "data", "game", "characters.json"), encoding="utf-8"))
app_chars = app_chars if isinstance(app_chars, list) else app_chars.get("characters", list(app_chars.values()))
APP_BY_NAME = {c["name"].lower(): c for c in app_chars}

cards = {}
for fn in sorted(os.listdir(DB)):
    if re.fullmatch(r"card(\(.+\))?@card\.json", fn):
        for c in table(fn):
            cards[c["id"]] = c

combatants = {r["id"]: r for r in table("char_base@char_combatant.json")}
savedata = table("savedata_entity@savedata_entity.json")

out = {}
for b in table("char_base@char_base.json"):
    if b.get("char_type") != "CHAR_COMBATANT" or b.get("char_use_playable") != "YES":
        continue
    gid = b["id"]
    name = text(b["name"])
    app = APP_BY_NAME.get(name.lower())
    if not app:
        print("no app character for", name)
        continue
    comb = combatants.get(gid, {})
    tags = lst(comb.get("assault_relic_tag"))
    values = lst(comb.get("assault_relic_tag_value"))
    own = []
    for cid, c in cards.items():
        if not cid.startswith(f"c_{gid}_") or VARIANT.search(cid) or cid.endswith(("_col", "_col2")):
            continue
        raw = TEXT.get(c["desc"], "")
        talents = sorted({re.sub(r"(_\d+)+$", "", t) for t in lst(c.get("talent")) if t != "TALENT_NONE"})
        own.append({
            "id": cid, "name": text(c["name"]), "cost": c["cost"], "category": c["card_category"],
            "talents": talents, "keywords": keywords(raw), "text": strip(re.sub(r"\$([^$]*)\$", r"\1", raw)),
        })
    talent_count = {}
    for c in own:
        for t in c["talents"]:
            talent_count[t] = talent_count.get(t, 0) + 1
    goods = [
        {"title": text(f"{e['id']}_title"), "text": text(f"{e['id']}_desc")}
        for e in savedata if e["link_char_base_id"] == gid and e["entity_type"] == "GOODS"
    ]
    out[app["id"]] = {
        "gameId": gid,
        "name": name,
        "class": comb.get("link_base_class_define_id"),
        "attribute": ATTRIBUTE.get(comb.get("link_ego_type_id"), comb.get("link_ego_type_id")),
        "guide": text(f"chaos_assault@combatant_guide@{gid}"),
        "specialty": text(f"combatant_info@specialty@{gid}_info"),
        "relicTags": [{"tag": t, "value": int(values[i]) if i < len(values) and values[i].isdigit() else None} for i, t in enumerate(tags)],
        "talents": dict(sorted(talent_count.items())),
        "cards": own,
        "saveData": goods,
    }

doc = {
    "meta": {
        "rip": os.path.basename(os.path.normpath(RIP)),
        "characters": len(out),
        "note": "Game wording. Bind, Light, Dark, Exhaust, Retain and so on are card talents (card.talent), not words in the card text. attribute: colour to attribute: RED passion, GREEN order, BLUE justice, ORANGE instinct, PURPLE void (all 40 checked against the app characters.json).",
    },
    "characters": out,
}
print(f"character-play: {len(out)} characters, {sum(len(c['cards']) for c in out.values())} cards")
importer_diff.publish_json("character-play", doc, APP, REL_OUT, [("characters", None)], OPTS)
