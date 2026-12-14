r"""Rebuild all game art in public/game/ from one CZN Ripper extraction of the game, then the manifest.

Usage (from the app folder):  py -I scripts/data-extraction/update_art_from_rip.py . "<rip folder>"
The rip folder defaults to the newest "..\tools\CZN Ripper\SSRA Rip *" folder.

From the rip (only ids the app knows: characters in assets.json, partners in partners.json, sets in
the manifest):
  face\character\face_character_sd_<id>.png              -> faces/<id>.webp      104 px portraits
  face\character\portrait_character_wide_<id>.png        -> wide/<id>.webp       busts, 480 px wide
  face\character\list_portrait_character_wide_<id>.png   -> banners/<id>.webp    partner list pictures
  face\character\portrait_character_class_<id>_crop_02   -> full/<id>.webp       class close-up, 560 px high (showcase)
  face\character\portrait_character_class_<id>           -> class/<id>.webp      whole class picture, native size (backgrounds)
  face\character\portrait_character_<id>.png             -> standing/<id>.webp   full-body standing art, trimmed, native size (no height cap)
  face\character\portrait_character_collapse_<id>.png    -> collapse/<id>.webp   Collapse art (showcase option), native size
  face\character\portrait_character_collapse_2_<id>.png  -> collapse2/<id>.webp  second Collapse pose, native size
  piece\item_piece_set_<set>_<slot>.png                  -> pieces/set<set>-slot<slot>.webp
  img\icon_piece_set_<set>.png                           -> sets/set<set>.png    set emblems
Class and attribute icons (classes/, attributes/) and rank letters (ranks/) do not change and are kept.

Needs Pillow and texture2ddecoder (see game_images.py). Prints progress, what was written and what is missing.
Pictures whose source file is unchanged since the last run are skipped (..\tools\art-cache.json, outside the app so it is never shipped, keeps a
hash of each source and its settings), so after the first run only new or changed art is re-encoded.
"""
import glob
import hashlib
import importlib.util
import json
import os
import subprocess
import sys

from PIL import Image

APP = sys.argv[1] if len(sys.argv) > 1 else "."
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("game_images", os.path.join(HERE, "game_images.py"))
game_images = importlib.util.module_from_spec(spec)
spec.loader.exec_module(game_images)


def newest_rip():
    rips = sorted(glob.glob(os.path.join(APP, "..", "tools", "CZN Ripper", "SSRA Rip *")), key=os.path.getmtime)
    return rips[-1] if rips else None


RIP = sys.argv[2] if len(sys.argv) > 2 else newest_rip()
if not RIP or not os.path.isdir(RIP):
    sys.exit("No rip folder found. Pass it as the second argument.")
FACE = os.path.join(RIP, "face", "character")
PUB = os.path.join(APP, "public", "game")

assets = json.load(open(os.path.join(APP, "data", "game", "assets.json"), encoding="utf-8"))
partners = json.load(open(os.path.join(APP, "data", "game", "partners.json"), encoding="utf-8"))["partners"]
char_ids = sorted({str(c["gameId"]) for c in assets["characters"].values() if c.get("gameId")})
partner_ids = sorted({str(p["gameId"]) for p in partners})
set_ids = sorted({int(s["gameId"]) for s in assets["sets"].values() if s.get("gameId")})

written, missing, unchanged = {}, {}, [0]
CACHE_FILE = os.path.join(APP, "..", "tools", "art-cache.json")
try:
    cache = json.load(open(CACHE_FILE, encoding="utf-8"))
except (OSError, ValueError):
    cache = {}
TOTAL = len(char_ids + partner_ids) * 3 + len(char_ids) * 2 + len(partner_ids) + len(set_ids) * 7
done = [0]


def progress(folder):
    done[0] += 1
    if done[0] % 25 == 0 or done[0] == TOTAL:
        print(f"  {done[0]}/{TOTAL} pictures ({folder})...", flush=True)


def save(src, folder, name, *, height=None, width=None, trim=False, quality=84, webp=True):
    progress(folder)
    if not os.path.exists(src):
        missing.setdefault(folder, []).append(name)
        return
    out = os.path.join(PUB, folder, f"{name}.{'webp' if webp else 'png'}")
    with open(src, "rb") as fh:
        key = hashlib.sha1(fh.read() + repr((height, width, trim, quality, webp)).encode()).hexdigest()
    if cache.get(f"{folder}/{name}") == key and os.path.exists(out):
        unchanged[0] += 1
        return
    cache[f"{folder}/{name}"] = key
    im = game_images.load(src)
    if trim:
        im = game_images.trim_transparent_edges(im)
    if height and im.height > height:
        im = im.resize((round(im.width * height / im.height), height), Image.LANCZOS)
    if width and im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    os.makedirs(os.path.join(PUB, folder), exist_ok=True)
    # Written to a temporary file first, then renamed: an interrupted run never leaves a broken picture
    # (2026-10-24: a stopped run left class/1021.webp empty).
    tmp = out + ".tmp"
    if webp:
        im.save(tmp, "WEBP", quality=quality, method=6)
    else:
        im.save(tmp, "PNG", optimize=True)
    os.replace(tmp, out)
    written[folder] = written.get(folder, 0) + 1


for gid in char_ids + partner_ids:
    save(os.path.join(FACE, f"face_character_sd_{gid}.png"), "faces", gid, quality=86)
    save(os.path.join(FACE, f"portrait_character_wide_{gid}.png"), "wide", gid, width=480, quality=82)
    # Standing art keeps its native size (the owner, 2026-11-26: raise the old 840 px cap). Measured 2026-11-27 on the 11202026 rip: every source is
    # 804x924 (one 804x920), trimmed 444..922 px high, so nothing is scaled up or down. Collapse art is 404 px in the rip and stays as it is.
    save(os.path.join(FACE, f"portrait_character_{gid}.png"), "standing", gid, trim=True, quality=80)
for gid in char_ids:
    save(os.path.join(FACE, f"portrait_character_class_{gid}_crop_02.png"), "full", gid, height=560, trim=True, quality=82)
    # Backgrounds: the whole class picture at native size (the owner, 2026-10-24). It is a cut-out; the theme
    # colour shows through the transparent parts. Not trimmed, so the picture stays centred in the window.
    save(os.path.join(FACE, f"portrait_character_class_{gid}.png"), "class", gid, quality=85)
    # Collapse art (the owner, 2026-10-29): two poses, a showcase option; small (about 404 px), so native size.
    save(os.path.join(FACE, f"portrait_character_collapse_{gid}.png"), "collapse", gid, quality=85)
    save(os.path.join(FACE, f"portrait_character_collapse_2_{gid}.png"), "collapse2", gid, quality=85)
for gid in partner_ids:
    save(os.path.join(FACE, f"list_portrait_character_wide_{gid}.png"), "banners", gid, quality=84)
for sid in set_ids:
    for slot in range(1, 7):
        save(os.path.join(RIP, "piece", f"item_piece_set_{sid:03d}_{slot}.png"), "pieces", f"set{sid}-slot{slot}", quality=86)
    save(os.path.join(RIP, "img", f"icon_piece_set_{sid:03d}.png"), "sets", f"set{sid}", webp=False)

with open(CACHE_FILE, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(cache, fh, indent=0, sort_keys=True)
print(f"Art from {os.path.basename(os.path.normpath(RIP))}: {unchanged[0]} unchanged (skipped)")
for folder, n in sorted(written.items()):
    print(f"  {folder:9} {n} written")
for folder, names in sorted(missing.items()):
    print(f"  {folder:9} not in the rip: {', '.join(names)}")
subprocess.run([sys.executable, "-I", os.path.join(HERE, "build_assets_manifest.py"), APP], check=True)
subprocess.run([sys.executable, "-I", os.path.join(HERE, "locate_class_crops.py"), APP, RIP], check=True)
# 5.0.128: card art for Relics compare (plain PNGs, own script so it runs without texture2ddecoder). Not -I: Pillow may be installed in the
# user's site-packages, which -I hides.
subprocess.run([sys.executable, os.path.join(HERE, "build_card_art.py"), APP, RIP], check=True)
