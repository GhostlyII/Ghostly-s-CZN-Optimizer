"""Build data/game/assets.json (image references + game ids) from the files in public/game/.

Usage (from the project folder):  py -I scripts/data-extraction/build_assets_manifest.py .
Images come from hub-czn (MIT, github.com/sostenesfreitas/hub-czn), which extracted them from the
game client; the artwork itself belongs to the game's owners. Only files that exist are referenced,
so missing art falls back to the app's monogram, and the "missing" lists form the missing-art report.
"""
import json
import os
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."
PUB = os.path.join(ROOT, "public", "game")


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


def exists(rel):
    return os.path.exists(os.path.join(PUB, rel))


def image(stem):
    """Path of an image under public/game: the .webp when present (update_art_from_rip.py), else the .png."""
    for ext in (".webp", ".png"):
        if exists(stem + ext):
            return stem + ext
    return None


# Game resource ids, from hub-czn game_db.json char_base names (client database, June 2026).
CHARACTER_GAME_IDS = {
    "nia": 1003, "luke": 1004, "selena": 1005, "khalipe": 1008, "tressa": 1009, "magna": 1010,
    "anika": 1012, "amir": 1017, "rin": 1018, "lucas": 1021, "orlea": 1024, "mei-lin": 1027,
    "maribell": 1028, "veronica": 1033, "mika": 1039, "beryl": 1040, "renoa": 1041, "hugo": 1043,
    "cassius": 1049, "owen": 1050, "narja": 1052, "adelheid": 1055, "rei": 1056, "yuki": 1057,
    "chizuru": 1060, "diana": 1061, "haru": 1062, "kayron": 1064, "tenebria": 1069, "nine": 30047,
    "fei": 30048, "sereniel": 30075, "tiphera": 30084, "heidemarie": 30093, "rita": 30097,
    # Not in hub-czn's data (June 2026). Inferred from a real hub-czn export (2026-10-12):
    # the three new combatant ids follow release order (Hilde 2026-07, Arabella 2026-08, Olga
    # 2026-09-09), 30115 was owned before Olga's release, and the sets worn match Sproot's
    # recommendations (Hilde: Battlefield Evolution; Arabella and Olga: Sanguine Thorn).
    "hilde": 30113, "arabella": 30115, "olga": 30117,
    # From the game files (SSRA Rip 10212026): char_combatant 30134, named Rossweisse in its text.
    "rossweisse": 30134,
    # From the game files (SSRA Rip 11122026): char_combatant 30136, named Blazebell in its text.
    "blazebell": 30136,
    # From the game files (SSRA Rip 12012026): char_combatant 30138, named Dahlia in its text.
    "dahlia": 30138,
}
# Memory Fragment set ids (hub-czn game_data/sets.py).
SET_GAME_IDS = {
    "conquerors-aspect": 6, "tetras-authority": 7, "healers-journey": 8, "black-wing": 9, "seths-scarab": 10,
    "executioners-tool": 11, "instinctual-growth": 12, "bullet-of-order": 15, "offering-of-the-void": 16,
    "spark-of-passion": 18, "cursed-corpse": 19, "line-of-justice": 20, "orb-of-inhibition": 22,
    "judgments-flames": 23, "beasts-yearning": 24, "glorys-reign": 25, "prelude-to-a-hero": 26,
    "starlight-and-dreams": 27,
    # Not in hub-czn's sets.py. Inferred from a real export: set 28 is worn 4-piece by Fei and Hilde
    # (Sproot: Battlefield Evolution), set 29 by Arabella and Olga (Sproot: Sanguine Thorn).
    "battlefield-evolution": 28, "sanguine-thorn": 29,
    # From the game files (SSRA Rip 10212026): set_public_030 / _031.
    "veiled-radiance": 30, "snowflake-of-our-first-meeting": 31,
}
SLOT_NUMBERS = {"shock": 1, "suppression": 2, "denial": 3, "ideal": 4, "desire": 5, "imagination": 6}

characters = load("data/game/characters.json")["characters"]
sets = load("data/game/sets.json")["sets"]
partners = load("data/game/partners.json")["partners"]

out = {
    "description": "Image references and game resource ids. Images: game client art, from the project owner's files in assets/ (portraits 104 px, pieces; 2026-10-13) and hub-czn's (MIT) extraction (set icons, attribute icons); artwork (c) the game's owners. Unofficial fan tool.",
    "source": {"id": "hub-czn", "url": "https://github.com/sostenesfreitas/hub-czn", "retrieved": "2026-10-12"},
    "ownerAssets": {"folder": "../tools/CZN Ripper/SSRA Rip <date>", "imported": "2026-10-18", "script": "scripts/data-extraction/update_art_from_rip.py"},
    "characters": {}, "sets": {}, "partners": {}, "attributes": {},
    "missing": {"characters": [], "sets": [], "setPieces": [], "partners": []},
}
for c in characters:
    gid = CHARACTER_GAME_IDS.get(c["id"])
    portrait = image(f"faces/{gid}") if gid else None
    wide = image(f"wide/{gid}") if gid else None
    full = image(f"full/{gid}") if gid else None
    out["characters"][c["id"]] = {"gameId": gid, "portrait": portrait, "wide": wide, "full": full, "class": image(f"class/{gid}") if gid else None, "standing": image(f"standing/{gid}") if gid else None,
                                   "collapse": image(f"collapse/{gid}") if gid else None, "collapse2": image(f"collapse2/{gid}") if gid else None}
    if not portrait:
        out["missing"]["characters"].append(c["name"])
for s in sets:
    gid = SET_GAME_IDS.get(s["id"])
    # The set's icon is the game's own set emblem (img/icon_piece_set_<id> in the rip, copied to
    # public/game/sets/set<id>.png; owner's choice 2026-10-18), else its first piece (slot I).
    icon = (image(f"sets/set{gid}") or image(f"pieces/set{gid}-slot1")) if gid else None
    pieces = {}
    for slot, n in SLOT_NUMBERS.items():
        rel = image(f"pieces/set{gid}-slot{n}") if gid else None
        if rel:
            pieces[slot] = rel
        else:
            out["missing"]["setPieces"].append(f"{s['name']} {slot}")
    out["sets"][s["id"]] = {"gameId": gid, "icon": icon, "pieces": pieces}
    if not icon:
        out["missing"]["sets"].append(s["name"])
for p in partners:
    rel = image(f"faces/{p['gameId']}")
    out["partners"][p["id"]] = {"gameId": p["gameId"], "portrait": rel, "wide": image(f"wide/{p['gameId']}"), "banner": image(f"banners/{p['gameId']}"), "standing": image(f"standing/{p['gameId']}")}
    if not rel:
        out["missing"]["partners"].append(p["name"])
for a in ["passion", "order", "justice", "void", "instinct"]:
    out["attributes"][a] = f"attributes/{a}.png" if exists(f"attributes/{a}.png") else None
# Class and rank icons (owner's files, 2026-10-13). Vanguard is the game's "defender" icon.
out["classes"] = {c: f"classes/{c}.png" for c in ["striker", "vanguard", "ranger", "hunter", "controller", "psionic"] if exists(f"classes/{c}.png")}
out["ranks"] = {g: f"ranks/{g}.png" for g in ["f", "e", "d", "c", "b", "a", "s", "ss", "sss"] if exists(f"ranks/{g}.png")}

with open(os.path.join(ROOT, "data/game/assets.json"), "w", encoding="utf-8", newline="\n") as fh:
    json.dump(out, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
for k, v in out["missing"].items():
    print(f"missing {k} ({len(v)}): {', '.join(v)}")
