"""Copy the relic (Exploration equipment) pictures from the rip into public/game/relics/ as small WebP files.

Usage (from the app folder):
  py -I scripts/data-extraction/import_relic_icons.py . "..\\tools\\CZN Ripper\\11202026_Rip" [--dry-run] [--out <folder>] [--relics-json <file>]

Reads data/game/relics.json (field `icon`, written by import_relics.py) and the rip's item\\relics\\<icon>.png (124 x 124).
Writes public/game/relics/<icon>.webp at 96 px (the game art belongs to the game's owners; public/game is not part of the public export).
Pictures already newer than their source are skipped. Needs Pillow.

--dry-run  prints which pictures would be added (no file yet), changed (rip file newer than the picture) or are no longer wanted
           (a picture no relic uses; never deleted) and writes nothing.
--out      writes the added / changed pictures into <folder>\\public\\game\\relics\\ instead of the app (see importer_diff.py).
--relics-json  reads the icon names from this relics.json instead of the app's (patch-update uses the previewed file of this run).
"""
import importlib.util
import json
import os
import sys

from PIL import Image

sys.dont_write_bytecode = True  # no __pycache__ in the scripts folder
_spec = importlib.util.spec_from_file_location("importer_diff", os.path.join(os.path.dirname(os.path.abspath(__file__)), "importer_diff.py"))
importer_diff = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(importer_diff)

argv = sys.argv[1:]
RELICS_JSON = None
if "--relics-json" in argv:
    i = argv.index("--relics-json")
    if i + 1 >= len(argv):
        sys.exit("--relics-json needs a file.")
    RELICS_JSON = argv[i + 1]
    del argv[i:i + 2]
ARGS, OPTS = importer_diff.parse_args(argv)
APP = ARGS[0] if ARGS else "."
RIP = ARGS[1] if len(ARGS) > 1 else os.path.join(APP, "..", "tools", "CZN Ripper", "11202026_Rip")
APP_DIR = os.path.join(APP, "public", "game", "relics")
DEST = importer_diff.destination(APP, OPTS)
OUT = os.path.join(DEST, "public", "game", "relics") if DEST else None
SIZE = 96

items = json.load(open(RELICS_JSON or os.path.join(APP, "data", "game", "relics.json"), encoding="utf-8"))["items"]
icons = sorted({i["icon"] for i in items if i.get("icon")})
if OUT:
    os.makedirs(OUT, exist_ok=True)
added, changed, unchanged = [], [], 0
missing = []
for icon in icons:
    src = os.path.join(RIP, "item", "relics", f"{icon}.png")
    if not os.path.exists(src):
        missing.append(icon)
        continue
    current = os.path.join(APP_DIR, f"{icon}.webp")
    if os.path.exists(current) and os.path.getmtime(current) >= os.path.getmtime(src):
        unchanged += 1
        continue
    (changed if os.path.exists(current) else added).append(icon)
    if not OUT:
        continue
    im = Image.open(src).convert("RGBA")
    if im.width > SIZE:
        im = im.resize((SIZE, round(im.height * SIZE / im.width)), Image.LANCZOS)
    out = os.path.join(OUT, f"{icon}.webp")
    tmp = out + ".tmp"
    im.save(tmp, "WEBP", quality=86, method=6)
    os.replace(tmp, out)
# Pictures in the app that no relic uses any more are listed, never deleted.
unused = sorted(f[:-5] for f in os.listdir(APP_DIR) if f.endswith(".webp") and f[:-5] not in set(icons)) if os.path.isdir(APP_DIR) else []
verb = "would be" if not OUT else "were"
print(f"relic icons: {len(icons)} wanted, {len(added)} {verb} added {added[:8]}, {len(changed)} {verb} changed {changed[:8]}, "
      f"{unchanged} unchanged, {len(unused)} no longer used {unused[:8]}, {len(missing)} missing in the rip {missing[:5]}")
if not OUT:
    print("relic icons: dry run, nothing written.")
elif OPTS["out"]:
    print(f"relic icons: written to {OUT} (the app is untouched)")
importer_diff.summary("relic-icons", len(added), len(changed), 0)  # unused pictures are only listed, so they never count as pending
