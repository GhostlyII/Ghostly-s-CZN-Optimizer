"""Card art for the Relics compare card picker (5.0.128, the owner: "I'd like the cards to be visible ... to help visualize what card is being tested").

Usage (from the app folder):
  py scripts/data-extraction/build_card_art.py . "..\\tools\\CZN Ripper\\11202026_Rip"
  (also run at the end of update_art_from_rip.py)

Reads the art ids data/game/character-cards.json lists (card.art = the game's card_skin_set) and writes
  card_illustration\\<art>.png (420 x 632, bare art without frame)  ->  public/game/cards/<art>.webp, 210 px wide
The app draws the frame (cost, name, type). Epiphanies share their base card's art, so about 383 pictures (about 4 MB).
Pictures that already exist with the same source are skipped (hash in ..\\tools\\card-art-cache.json, outside the app). Needs Pillow only.
Written to a temporary file first, then renamed, so an interrupted run never leaves a broken picture.
"""
import hashlib
import json
import os
import sys

from PIL import Image

sys.dont_write_bytecode = True
APP = sys.argv[1] if len(sys.argv) > 1 else "."
RIP = sys.argv[2] if len(sys.argv) > 2 else os.path.join(APP, "..", "tools", "CZN Ripper", "11202026_Rip")
OUT = os.path.join(APP, "public", "game", "cards")
CACHE_FILE = os.path.join(APP, "..", "tools", "card-art-cache.json")
WIDTH, QUALITY = 210, 80

with open(os.path.join(APP, "data", "game", "character-cards.json"), encoding="utf-8") as fh:
    arts = sorted({c["art"] for ch in json.load(fh)["characters"].values() for c in ch["cards"] if c.get("art")})
try:
    cache = json.load(open(CACHE_FILE, encoding="utf-8"))
except (OSError, ValueError):
    cache = {}

os.makedirs(OUT, exist_ok=True)
written, unchanged, missing = 0, 0, []
for art in arts:
    src = os.path.join(RIP, "card_illustration", f"{art}.png")
    out = os.path.join(OUT, f"{art}.webp")
    if not os.path.exists(src):
        missing.append(art)
        continue
    with open(src, "rb") as fh:
        key = hashlib.sha1(fh.read() + repr((WIDTH, QUALITY)).encode()).hexdigest()
    if cache.get(art) == key and os.path.exists(out):
        unchanged += 1
        continue
    im = Image.open(src).convert("RGB")
    im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
    tmp = out + ".tmp"
    im.save(tmp, "WEBP", quality=QUALITY, method=6)
    os.replace(tmp, out)
    cache[art] = key
    written += 1
# Pictures no card uses any more are removed.
stale = [f for f in os.listdir(OUT) if f.endswith(".webp") and f[:-5] not in set(arts)]
for f in stale:
    os.remove(os.path.join(OUT, f))
with open(CACHE_FILE, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(cache, fh, indent=0, sort_keys=True)
print(f"card art: {len(arts)} pictures, {written} written, {unchanged} unchanged, {len(stale)} removed")
if missing:
    print(f"  not in the rip: {', '.join(missing)}")
