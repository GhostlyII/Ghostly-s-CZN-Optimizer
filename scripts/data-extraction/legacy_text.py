r"""Old wording for the math, new wording for the screen (the owner, 2026-12-01).

The 2026-12-01 patch reworded about 2,200 texts without changing the effects. The importers read meaning out of the text, so they keep
reading the old wording (scripts/data-extraction/legacy-text.json, made by make_legacy_text.py) while the screen shows the game's current
wording as `gameText`. Next patch the parsers move to the new wording and this file, the overlay and every `gameText` go away.

Importers load this file by path (python -I does not put the script folder on sys.path):
  legacy = <load via importlib>; GAME, TEXT, INFO = legacy.load(APP, RIP)   # TEXT = the logic table, GAME = the game's own table
"""
import json
import os
import sys

OVERLAY = os.path.join("scripts", "data-extraction", "legacy-text.json")


def load(app, rip, quiet=False):
    """Return (game, logic, info). game = the rip's text table; logic = game with the overlay's old wording applied to the ids the rip has
    and words differently; info = {"madeFrom", "kept"} (kept = how many ids were switched back to the old wording)."""
    with open(os.path.join(rip, "text", "en", "text.json"), encoding="utf-8") as fh:
        game = {e["id"]: e["text"] for e in json.load(fh)}
    logic = dict(game)
    info = {"madeFrom": None, "kept": 0}
    path = os.path.join(app, OVERLAY)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            doc = json.load(fh)
        info["madeFrom"] = doc.get("madeFrom")
        # A stale overlay (made against an older rip) would silently put wrong wording into the math on the next patch: stop instead.
        made_against, rip_name = doc.get("madeAgainst"), os.path.basename(os.path.normpath(rip))
        if made_against and made_against != rip_name:
            sys.exit(f"legacy-text.json was made against '{made_against}' but this rip is '{rip_name}'. The overlay is stale: move the parsers to the "
                     f"new wording and remove the overlay (and every gameText), or rebuild it with make_legacy_text.py <old rip> <this rip>.")
        for key, old in (doc.get("text") or {}).items():
            if key in game and game[key] != old:
                logic[key] = old
                info["kept"] += 1
        if not quiet:
            print(f"old wording kept for {info['kept']} texts (legacy-text.json from {info['madeFrom']}; move to the new wording next patch)")
    return game, logic, info
