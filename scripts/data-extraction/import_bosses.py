"""Build data/game/bosses.json (and public/game/bosses/*.webp): every boss the game defines, with the attribute the game itself
recommends against it, the season it appears in, and the mechanics text the game shows for it.

Usage (from the app folder; Pillow is only needed for the pictures, so run the picture step without -I):
  py -I scripts/data-extraction/import_bosses.py . "..\\tools\\CZN Ripper\\11202026_Rip"        (data only)
  py scripts/data-extraction/import_bosses.py . "..\\tools\\CZN Ripper\\11202026_Rip" --pictures  (data and pictures)
  --dry-run prints what would be added / changed / removed (data and pictures) and writes nothing; --out <folder> writes into
  <folder>\\data\\game\\ and <folder>\\public\\game\\bosses\\ instead of the app (see importer_diff.py).

Read from the rip (db\\<workbook>@<sheet>.json, English text in text\\en\\text.json):
  chaos_collection_boss   the 28 Chaos collection rows (monster, hide flags)                     boss list
  boss_mode_stage_component  every boss fight: target monster, recommend_link_ego_type_id,
                          the developer description (season and mode), HP revise                  the encounters
  disaster_boss_penalty_define / _rank_define / _rank_hunt_define   mechanics text + which stage each describes
  disaster_boss_rank_strategy   the in-game strategy tips (Season 5 Herald of Judgment)
  recommend_team + savedata_entity   the game's own recommended teams for the Season 5 Herald
  monster(*)@monster.json  grade, faction ego; text monster@name@<id>; face\\mob\\face\\face_mob_<model>.png  picture
Nothing here changes a score. Unknown stays null: a weakness is the game's recommended ego colour of the fight, never guessed.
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

ARGS, OPTS = importer_diff.parse_args(sys.argv[1:], bool_flags=("--pictures",))
APP = ARGS[0] if ARGS else "."
RIP = ARGS[1] if len(ARGS) > 1 else os.path.join(APP, "..", "tools", "CZN Ripper", "11202026_Rip")
PICTURES = OPTS["pictures"]
DB = os.path.join(RIP, "db")
REL_OUT = os.path.join("data", "game", "bosses.json")
APP_PIC_DIR = os.path.join(APP, "public", "game", "bosses")
DEST = importer_diff.destination(APP, OPTS)
PIC_DIR = os.path.join(DEST, "public", "game", "bosses") if DEST else None


def table(name):
    with open(os.path.join(DB, name + ".json"), encoding="utf-8") as fh:
        data = json.load(fh)
    return data if isinstance(data, list) else []


with open(os.path.join(RIP, "text", "en", "text.json"), encoding="utf-8") as fh:
    TEXT = {e["id"]: e["text"] for e in json.load(fh)}

clean = lambda s: re.sub(r"\s+", " ", re.sub(r"\$([^$]*)\$", r"\1", re.sub(r"<#[0-9A-Fa-f]+>|</>|</?[a-z]+>", "", re.sub(r"<br\s*/?>", " ", str(s or ""))))).strip()
text = lambda key: clean(TEXT.get(key, "")) if key and key != "none" else ""
lst = lambda v: [x for x in re.sub(r"[\[\]\s]", "", str(v or "")).split(",") if x and x != "none"]
# Same colour -> attribute table as import_character_play.py (all 40 characters checked against the app).
ATTRIBUTE = {"RED": "passion", "GREEN": "order", "BLUE": "justice", "ORANGE": "instinct", "PURPLE": "void"}

monsters = {}
for fn in sorted(os.listdir(DB)):
    m = re.fullmatch(r"monster\((.+)\)@monster\.json", fn)
    if m:
        for r in table(fn[:-5]):
            monsters[r["id"]] = {**r, "_family": m.group(1)}

model_define = {r["id"]: r for r in table("model_define@model_define")}
stages = {s["id"]: s for s in table("boss_mode_stage_component@boss_mode_stage_component")}
collection = table("chaos_collection_boss@chaos_collection_boss")

# ---- the model (boss) of every stage and collection row, and its English name -----------------------------------------
model_of = lambda monster_id: str(monster_id).split("_")[0]


COLLECTION_MODELS = {str(c["link_monster_id"]).split("_")[0] for c in collection}


# A second form has its own model in the tables (no monster text, no Chaos collection row) but is the same boss in the game. Folded into
# its base boss: the fights move to the base model and carry `form` (the owner, 2026-11-29: 3000292 is Judas's second form).
FORMS = {"3000292": ("3000291", "second form")}


def model_name(model, stage_names):
    """Name from the monster text of any variant of the model (monster@name@<model>_NN); else from a stage's own name key."""
    keys = sorted(k for k in TEXT if k.startswith(f"monster@name@{model}_"))
    if keys:
        return clean(TEXT[keys[0]]), "monster text"
    # No monster text for this model (Golden Mane 3000416): the name key of its own Chaos stage. Only for models with a Chaos
    # collection row, because the key on test/Sortie rows is a stale copy (Sortie S3 Judas row still says Golden Mane).
    if model in COLLECTION_MODELS:
        for k in stage_names:
            if text(k):
                return text(k), "stage name key (inferred: no monster text for this model)"
    return None, None


# ---- encounters (one row per boss_mode_stage_component fight) ------------------------------------------------------------
def parse_desc(desc):
    """The developer description names the content and season, e.g. '재해 5시즌 보스 (랭킹전)' (Chaos season 5, ranking),
    '재해 2시즌 보스 (페널티전)' (penalty), '총력전 S5 후반기 - ...' (Sortie season 5, second half), '대균열 S3 - ...'."""
    d = str(desc)
    m = re.match(r"재해 (\d+)시즌 보스 \((랭킹전|페널티전|토벌전)\)", d)
    if m:
        # 토벌전 = the Hunt fight (Shavrakhar, Chaos season 5; added 2026-12-01).
        return {"mode": "chaos", "season": int(m.group(1)), "half": None, "kind": {"랭킹전": "ranking", "페널티전": "penalty", "토벌전": "hunt"}[m.group(2)]}
    m = re.match(r"총력전 S(\d+)( 후반기)?", d)
    if m:
        return {"mode": "sortie", "season": int(m.group(1)), "half": 2 if m.group(2) else None, "kind": None}
    m = re.match(r"대균열 S(\d+)", d)
    if m:
        return {"mode": "rift", "season": int(m.group(1)), "half": None, "kind": None}
    return {"mode": "other", "season": None, "half": None, "kind": None}


# Which stage each mechanics row describes (penalty fights, ranking phase 1 / phase 2, hunt phase 1 / phase 2).
mech = {}  # stage id -> {role, title/tip lines}
penalty = []
for r in table("disaster_boss_penalty_define@disaster_boss_penalty_define"):
    season = int(re.match(r"disaster_s(\d+)_", r["id"]).group(1))
    row = {"id": r["id"], "season": season, "stageId": r["stage_multiple_link"], "title": text(r["penalty_title_1"]), "tip": text(r["penalty_tip_1"])}
    penalty.append(row)
    mech.setdefault(r["stage_multiple_link"], []).append({"source": "disaster_boss_penalty_define", "id": r["id"], "kind": "penalty", "title": row["title"], "text": row["tip"]})
ranks = []
for tbl, sec in (("disaster_boss_rank_define@disaster_boss_rank_define", "rank"), ("disaster_boss_rank_hunt_define@disaster_boss_rank_hunt_define", "hunt")):
    for r in table(tbl):
        season = int(re.match(r"disaster_s(\d+)_", r["id"]).group(1))
        for phase, link in ((1, r.get("stage_multiple_link")), (2, r.get("stage_2_multiple_link"))):
            if not link or link == "none" or link not in stages:
                continue
            # rank_title_1 / rank_tip_1 belong to the phase-1 pattern, _2 to the next; the game shows both on the boss page.
            ranks.append({"id": r["id"], "season": season, "phase": phase, "stageId": link})
        titles = [text(r.get("rank_title_1")), text(r.get("rank_title_2"))]
        tips = [text(r.get("rank_tip_1")), text(r.get("rank_tip_2"))]
        for link in {r.get("stage_multiple_link"), r.get("stage_2_multiple_link")}:
            if link and link in stages:
                for t, tip in zip(titles, tips):
                    if t or tip:
                        mech.setdefault(link, []).append({"source": "disaster_boss_" + ("rank_define" if sec == "rank" else "rank_hunt_define"), "id": r["id"], "kind": "ranking", "title": t, "text": tip})
strategy = {}
for r in table("disaster_boss_rank_strategy@disaster_boss_rank_strategy"):
    strategy.setdefault(re.sub(r"_\d+$", "", r["id"]), []).append({"phase": int(r["phase"]), "title": text(r["title"]), "text": text(r["desc"])})
# Sort and drop empty/duplicate mechanics lines per stage.
for sid, lines in mech.items():
    seen, kept = set(), []
    for ln in lines:
        key = (ln["title"], ln["text"])
        if key in seen or not (ln["title"] or ln["text"]):
            continue
        seen.add(key)
        kept.append(ln)
    mech[sid] = kept

# The game's hunt table decides which stages are Hunt fights and which stage each recommended team belongs to; it wins over the developer comment
# (Herald's 5000031/32 say 랭킹전 but are hunt stages) and over any fixed boss id.
hunt_stage_ids, team_stage = set(), {}
for r in table("disaster_boss_rank_hunt_define@disaster_boss_rank_hunt_define"):
    for phase, link, key in ((1, r.get("stage_multiple_link"), r.get("phase_1_link_recommend_team_key")), (2, r.get("stage_2_multiple_link"), r.get("phase_2_link_recommend_team_key"))):
        if link and link in stages:
            hunt_stage_ids.add(link)
            if key and key != "none":
                team_stage[key] = (link, phase)

phase_of = {}
for r in ranks:
    phase_of.setdefault(r["stageId"], r["phase"])
rank_stage_ids = {r["stageId"] for r in ranks}

encounters = []
for sid, s in sorted(stages.items(), key=lambda kv: (int(kv[0]) if kv[0].isdigit() else 0)):
    info = parse_desc(s["desc"])
    egos = [ATTRIBUTE.get(x) for x in lst(s["recommend_link_ego_type_id"])]
    mon = monsters.get(s["target_link_monster_id"])
    role = "test"
    if info["mode"] == "chaos":
        role = info["kind"] if info["kind"] in ("penalty", "hunt") else "ranking"
    elif info["mode"] in ("sortie", "rift"):
        role = info["mode"]
    if sid in hunt_stage_ids:
        role = "hunt"
    encounters.append({
        "id": sid,
        "model": model_of(s["target_link_monster_id"]),
        "monster": s["target_link_monster_id"],
        "mode": info["mode"],
        "season": info["season"],
        "half": info["half"],
        "role": role,
        "phase": phase_of.get(sid),
        "stageKind": s["boss_type"],
        "attributes": [a for a in egos if a],
        "hpPercent": int(lst(s["revise_hp_pct"])[0]) if lst(s["revise_hp_pct"]) else None,
        "factionEgo": ATTRIBUTE.get(mon["faction_ego"]) if mon else None,
        "devDescription": s["desc"],
        "mechanics": mech.get(sid, []),
        "source": "boss_mode_stage_component",
    })

# ---- the bosses ----------------------------------------------------------------------------------------------------------
models = {}
for c in collection:
    models.setdefault(model_of(c["link_monster_id"]), {"collection": [], "monster": c["link_monster_id"], "hidden": c["hide"] == "YES", "descKey": c["boss_desc"]})["collection"].append(c["id"])
for e in encounters:
    models.setdefault(e["model"], {"collection": [], "monster": e["monster"], "hidden": False, "descKey": None})

stage_name_keys = {}
for sid, s in stages.items():
    stage_name_keys.setdefault(model_of(s["target_link_monster_id"]), []).append(s["name"])

if PICTURES and PIC_DIR:
    os.makedirs(PIC_DIR, exist_ok=True)
pic_new, pic_changed = [], []
face_dir = os.path.join(RIP, "face", "mob", "face")
bosses = []
for model, m in sorted(models.items()):
    name, name_from = model_name(model, stage_name_keys.get(model, []))
    mon = monsters.get(m["monster"])
    face = os.path.join(face_dir, f"face_mob_{model}.png")
    picture = None
    if os.path.exists(face):
        picture = f"bosses/{model}.webp"
        if PICTURES:
            from PIL import Image  # noqa: PLC0415 (only needed for the pictures)

            existing = os.path.join(APP_PIC_DIR, f"{model}.webp")
            if not os.path.exists(existing):
                pic_new.append(model)
            elif os.path.getmtime(existing) < os.path.getmtime(face):
                pic_changed.append(model)
            if PIC_DIR:
                Image.open(face).convert("RGBA").save(os.path.join(PIC_DIR, f"{model}.webp"), "WEBP", quality=85, method=6)
    bosses.append({
        "id": model,
        "name": name,
        "nameFrom": name_from,
        "family": (mon or {}).get("_family"),
        "grade": (mon or {}).get("grade"),
        "picture": picture,
        "collectionIds": m["collection"],
        "hiddenUntilUnlocked": m["hidden"],
        "description": text(m["descKey"]) if m["descKey"] else None,
        "source": "chaos_collection_boss" if m["collection"] else "boss_mode_stage_component",
    })

for form_id, (base_id, form_label) in FORMS.items():
    form_boss = next((b for b in bosses if b["id"] == form_id), None)
    base_boss = next((b for b in bosses if b["id"] == base_id), None)
    if not form_boss or not base_boss:
        continue
    for e in encounters:
        if e["model"] == form_id:
            e["model"] = base_id
            e["form"] = form_label
    base_boss.setdefault("forms", []).append({"id": form_id, "label": form_label, "picture": form_boss["picture"]})
    bosses.remove(form_boss)

# ---- the game's own recommended teams (Season 5 Herald of Judgment) ------------------------------------------------------
entities = {r["id"]: r for r in table("savedata_entity@savedata_entity")}
recommended = []
for r in table("recommend_team@recommend_team"):
    members = [entities[r[f"entry_{i}_link_savedata_entity_id"]]["link_char_base_id"] for i in (1, 2, 3) if r.get(f"entry_{i}_link_savedata_entity_id") in entities]
    # team key (recommend_s05_02_hunt_1) -> stage -> that fight's boss model and season.
    stage_id, phase = team_stage.get(re.sub(r"_\d+$", "", r["id"]), (None, None))
    fight = next((e for e in encounters if e["id"] == stage_id), None)
    if not fight:
        print(f"recommended team {r['id']}: no hunt stage found for it, skipped")
        continue
    recommended.append({"id": r["id"], "phase": phase, "bossId": fight["model"], "season": fight["season"], "members": members, "name": text(r["name"]), "text": text(r["desc"])})

doc = {
    "description": "Bosses from the game's own tables. attributes = the ego colour the game recommends for that fight (boss_mode_stage_component.recommend_link_ego_type_id), mapped RED passion, GREEN order, BLUE justice, ORANGE instinct, PURPLE void. A boss with no fight in the table has no known weakness.",
    "source": os.path.basename(os.path.normpath(RIP)),
    "counts": {
        "bosses": len(bosses),
        "chaosCollection": len(collection),
        "encounters": len(encounters),
        "encountersBySeasonMode": {},
        "withAttribute": sum(1 for b in bosses if any(e["model"] == b["id"] and e["attributes"] for e in encounters)),
        "withPicture": sum(1 for b in bosses if b["picture"]),
    },
    "bosses": bosses,
    "encounters": encounters,
    "penalties": penalty,
    "strategies": strategy,
    "recommendedTeams": recommended,
    "notes": [
        "season/mode come from the developer description text of the stage (Korean): 재해 = Chaos season, 총력전 = Sortie (assault), 대균열 = Great Rift (the app has no English label for it), 후반기 = second half.",
        "Stages with no season (story and test rows) are kept with mode 'other' and are not shown in the picker.",
        "chaos_collection_boss ids (chaos_NN_boss_NN) group the Chaos collection pages; the NN is not claimed to be a season.",
    ],
}
for e in encounters:
    k = f"{e['mode']}:{e['season']}"
    doc["counts"]["encountersBySeasonMode"][k] = doc["counts"]["encountersBySeasonMode"].get(k, 0) + 1
print(json.dumps(doc["counts"], indent=1))
spec = [("bosses", "id"), ("encounters", "id"), ("penalties", "id"), ("strategies", None), ("recommendedTeams", "id"), ("counts", None)]
importer_diff.publish_json("bosses", doc, APP, REL_OUT, spec, OPTS)
if PICTURES:
    # A picture counts as changed when the rip's file is newer than the one in the app (same rule as the relic icons).
    print(f"boss pictures: {len(pic_new)} new {pic_new[:8]}, {len(pic_changed)} with a newer source {pic_changed[:8]}" + ("" if PIC_DIR else " (dry run, nothing written)"))
    importer_diff.summary("boss-pictures", len(pic_new), len(pic_changed), 0)
