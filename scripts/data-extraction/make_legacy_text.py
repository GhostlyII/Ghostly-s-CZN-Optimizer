r"""Write scripts/data-extraction/legacy-text.json: the old rip's wording of every text the new rip words differently (the owner, 2026-12-01).

Usage (from the app folder):
  py -I scripts/data-extraction/make_legacy_text.py "..\tools\CZN Ripper\SSRA Rip 11292026" "..\tools\CZN Ripper\SSRA Rip 12012026" [--out <file>]

Only ids present in both rips whose text differs, and only the families the math reads: relic, card, tooltip, potential_node,
combatant_limit_break (the first @ part of the id). The importers apply it through legacy_text.py so their parsers keep reading the old
wording while the screen shows the new one. Delete the file when the parsers move to the new wording.
"""
import json
import os
import sys

sys.dont_write_bytecode = True

FAMILIES = {"relic", "card", "tooltip", "potential_node", "combatant_limit_break"}
DEFAULT_OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "legacy-text.json")


def table(rip):
    with open(os.path.join(rip, "text", "en", "text.json"), encoding="utf-8") as fh:
        return {e["id"]: e["text"] for e in json.load(fh)}


def main(argv):
    pos, out = [], DEFAULT_OUT
    it = iter(argv)
    for a in it:
        if a == "--out":
            out = next(it, None) or sys.exit("--out needs a file.")
        elif a.startswith("--out="):
            out = a[len("--out="):]
        elif a.startswith("--"):
            sys.exit(f"Unknown option {a}")
        else:
            pos.append(a)
    if len(pos) != 2:
        sys.exit("Usage: make_legacy_text.py <old rip> <new rip> [--out <file>]")
    old_rip, new_rip = pos
    old, new = table(old_rip), table(new_rip)
    text = {k: v for k, v in old.items() if k in new and new[k] != v and k.split("@")[0] in FAMILIES}
    doc = {
        "madeFrom": os.path.basename(os.path.normpath(old_rip)),
        "madeAgainst": os.path.basename(os.path.normpath(new_rip)),
        "note": "Old wording of the texts the newer rip words differently. The importers read this wording for the math (text) and keep the game's "
                "current wording as gameText for the screen (the owner, 2026-12-01). Remove when the parsers move to the new wording.",
        "text": dict(sorted(text.items())),
    }
    with open(out, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"legacy-text: {len(text)} texts differ ({doc['madeFrom']} -> {doc['madeAgainst']}) -> {out}")


if __name__ == "__main__":
    main(sys.argv[1:])
