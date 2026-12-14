"""Write data/game/character-focus.json: each character's damage shares and conditional set shares,
from the default per-character settings of the Vribbels CZN Optimizer (Ikkoru fork, MIT licence).

Vribbels reads the shares off each combatant's deck: Extra Attack, Agony and Fracture/Scorched as a
fraction of the deck's damage coefficients, and per conditional set the percent of the combatant's
damage its effect affects. Only those numbers are kept.

Usage (from the project folder; the Vribbels source is a downloaded copy):
    py -I scripts/data-extraction/extract_vribbels_focus.py <Vribbels-CZN-Optimizer folder> .
Then run `npm test`.
"""
import json
import os
import sys


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def main():
    src, root = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "."
    settings = load(os.path.join(src, "Vribbels", "default_settings", "optimizer_settings.json"))
    assets = load(os.path.join(root, "data", "game", "assets.json"))
    char_by_game = {str(a["gameId"]): cid for cid, a in assets["characters"].items() if a.get("gameId")}
    set_by_game = {str(a["gameId"]): sid for sid, a in assets["sets"].items() if a.get("gameId")}
    with open(os.path.join(src, "Vribbels", "version.py"), encoding="utf-8") as fh:
        ver = next((line.split("=", 1)[1].strip().strip("\"'") for line in fh if line.strip().startswith("__version__")), "unknown")

    out, skipped = {}, []
    for res_id, e in settings.get("characters", settings).items():
        if not isinstance(e, dict) or "name_hint" not in e:
            continue
        cid = char_by_game.get(str(res_id))
        if not cid:
            skipped.append(f"{res_id} {e.get('name_hint')}")
            continue
        pct = lambda k: round(float(e.get(k) or 0) / 100, 4)
        shares = {}
        for sid, v in (e.get("set_effect_pcts") or {}).items():
            ours = set_by_game.get(str(sid))
            if ours:
                shares[ours] = round(float(v) / 100, 4)
            else:
                skipped.append(f"{e.get('name_hint')}: set {sid}")
        out[cid] = {
            "name": e.get("name_hint"),
            "extraAttack": pct("extra_pct"),
            "agony": pct("dot_pct"),
            "fracture": pct("fracture_pct"),
            "dot": round(pct("dot_pct") + pct("fracture_pct"), 4),
            "setShares": dict(sorted(shares.items())),
        }
    doc = {
        "source": "vribbels-czn-optimizer",
        "version": ver,
        "note": "Shares read off each deck by the Vribbels CZN Optimizer maintainers: extraAttack, agony and fracture are fractions of the deck's damage; dot = agony + fracture; setShares = fraction of the character's damage a conditional set effect applies to. CZNO Optimizer uses dot and extraAttack as the damage mix and setShares as the starting share of each combat-only set bonus.",
        "characters": dict(sorted(out.items())),
    }
    dest = os.path.join(root, "data", "game", "character-focus.json")
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"{len(out)} characters -> {dest}")
    if skipped:
        print("not matched:", "; ".join(skipped))


if __name__ == "__main__":
    main()
