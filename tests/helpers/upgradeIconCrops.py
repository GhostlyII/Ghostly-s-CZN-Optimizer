"""Test helper: cuts the piece-icon square out of the private Upgrade-screen captures, the way the screen reader does.

Usage: py upgradeIconCrops.py <screenshots folder> left top width height
Prints JSON {file: {w, h, data(base64 gray)}} for every capture with "upgrade" in its name. Read only; nothing is written.
"""
import base64
import glob
import json
import sys

from PIL import Image

folder = sys.argv[1]
left, top, width, height = (int(v) for v in sys.argv[2:6])
out = {}
for f in sorted(glob.glob(folder + "/*upgrade*.png")):
    im = Image.open(f).convert("RGB")
    sx, sy = im.width / 2560, im.height / 1440
    c = im.crop((round(left * sx), round(top * sy), round((left + width) * sx), round((top + height) * sy))).convert("L")
    if c.size != (width, height):
        c = c.resize((width, height), Image.BILINEAR)
    out[f.replace("\\", "/").split("/")[-1]] = {"w": width, "h": height, "data": base64.b64encode(c.tobytes()).decode()}
print(json.dumps(out))
