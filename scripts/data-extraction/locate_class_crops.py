r"""Where the game's class close-up sits inside the whole class picture, per character (2026-10-29).

Usage (from the app folder):  ..\tools\python-env\Scripts\python.exe -I scripts/data-extraction/locate_class_crops.py . "<rip folder>"
Run by update_art_from_rip.py. Writes data/game/class-crops.json: for each character, the box (x, y, w, h as
fractions of portrait_character_class_<id>) that portrait_character_class_<id>_crop_02 shows. The showcase
draws the whole class picture (the owner, 2026-10-29) and starts zoomed in on that box, so it looks like the
game's close-up. Found by normalised cross-correlation over scales; a weak match (score < 0.8) means the
close-up is a different drawing, so the character needs a hand-made entry in MANUAL below.
"""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image

APP = sys.argv[1]
RIP = sys.argv[2] if len(sys.argv) > 2 else sorted(glob.glob(os.path.join(APP, "..", "tools", "CZN Ripper", "SSRA Rip *")), key=os.path.getmtime)[-1]
FACE = os.path.join(RIP, "face", "character")
OUT = os.path.join(APP, "data", "game", "class-crops.json")
# Close-ups that are a different drawing than the class picture: a box around the face, set by eye.
MANUAL = {"chizuru": {"box": [0.383, 0.27, 0.18, 0.2], "faceX": 0.5}}
STEP = 4  # matching on a quarter-size picture


def gray(im, size):
    im = im.convert("RGBA")
    bg = Image.new("RGBA", im.size, (0, 0, 0, 255))
    bg.alpha_composite(im)
    return np.asarray(bg.convert("L").resize(size, Image.BILINEAR), dtype=np.float64)


def ncc(big, t):
    th, tw = t.shape
    t = t - t.mean()
    tn = np.sqrt((t * t).sum()) + 1e-9
    H, W = big.shape
    fh, fw = H + th, W + tw
    corr = np.fft.irfft2(np.fft.rfft2(big, (fh, fw)) * np.conj(np.fft.rfft2(t, (fh, fw))), (fh, fw))[: H - th + 1, : W - tw + 1]
    c1 = np.cumsum(np.cumsum(np.pad(big, ((1, 0), (1, 0))), 0), 1)
    c2 = np.cumsum(np.cumsum(np.pad(big * big, ((1, 0), (1, 0))), 0), 1)
    box = lambda c: c[th:, tw:] - c[:-th, tw:] - c[th:, :-tw] + c[:-th, :-tw]  # noqa: E731
    s1, s2 = box(c1), box(c2)
    return corr / (np.sqrt(np.maximum(s2 - s1 * s1 / (th * tw), 1e-9)) * tn)


assets = json.load(open(os.path.join(APP, "data", "game", "assets.json"), encoding="utf-8"))["characters"]
out = {}
for cid, a in sorted(assets.items()):
    gid = a.get("gameId")
    whole, crop = (os.path.join(FACE, f"portrait_character_class_{gid}{s}.png") for s in ("", "_crop_02"))
    if cid in MANUAL:
        out[cid] = MANUAL[cid]
        continue
    if not gid or not os.path.exists(whole) or not os.path.exists(crop):
        continue
    C, P = Image.open(whole), Image.open(crop)
    big = gray(C, (C.width // STEP, C.height // STEP))
    best = (-1.0, 0, 0, 0)
    for s in np.arange(0.15, 0.75, 0.01):  # close-up pixels -> class-picture pixels
        tw, th = int(P.width * s / STEP), int(P.height * s / STEP)
        if tw < 8 or th < 8 or tw >= big.shape[1] or th >= big.shape[0]:
            continue
        r = ncc(big, gray(P, (tw, th)))
        i = np.unravel_index(np.argmax(r), r.shape)
        if r[i] > best[0]:
            best = (float(r[i]), s, i[1] * STEP, i[0] * STEP)
    score, s, x0, y0 = best
    out[cid] = {"box": [round(x0 / C.width, 4), round(y0 / C.height, 4), round(P.width * s / C.width, 4), round(P.height * s / C.height, 4)], "score": round(score, 3)}
    if score < 0.8:
        print(f"  {cid}: weak match ({score:.2f}); add a hand-made entry to MANUAL")
with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(out, fh, indent=1)
print(f"class-crops.json: {len(out)} characters")
