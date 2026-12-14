"""Build data/game/stat-goals.json from the game's Potential 7 rows in data/game/game-tables.json (5.0.133, 2026-11-29).

Usage (from the app folder, after the game-table importer):
  py -I scripts/data-extraction/build_stat_goals.py

the owner's rule (2026-11-29): reaching a Potential 7 threshold earns A; reaching the point where its scaling bonus is full earns S.
So every character whose Potential 7 checks a stat gets a required goal at the threshold ('on': a miss caps the grade at B+)
and, when the bonus grows past it, an optional goal where it stops growing ('off': a miss caps the grade at A+). The upper limit
is threshold + max / perExcess from the game's numbers (Tenebria: the text says +1% per 20 Attack, the numbers +2%, so 700).
Goals are checked before combat: base stats + Memory Fragments + the Save Data relics (stats.ts screenFinalsFromVec).

Exception: Orlea's bonus needs Attack 700 OR Defense 300, so only Defense 300 is a goal. Khalipe's two thresholds (Attack 700 for
damage, Defense 300 for shield) are both required, like every other Potential 7 threshold.
"""
import json
import os
import sys

sys.dont_write_bytecode = True
APP = sys.argv[1] if len(sys.argv) > 1 else "."
TABLES = os.path.join(APP, "data", "game", "game-tables.json")
OUT = os.path.join(APP, "data", "game", "stat-goals.json")
STATS = {"atk": "atk", "def": "def", "hp": "hp", "critRate": "critRate", "critDmg": "critDmg", "egoRecovery": "egoRecovery", "extraDmg": "extraDmg", "dotDmg": "dotDmg"}
UNIT = {"critRate": "%", "critDmg": "%", "extraDmg": "%", "dotDmg": "%"}
OPTIONAL_STATS = set()
SKIP = {("orlea", "atk")}
HIGH_CAP = {"atk": 1000}


def num(v):
    return int(v) if float(v).is_integer() else v


def fmt(stat, v):
    v = int(v) if float(v).is_integer() else round(v, 2)
    return f"{v}{UNIT.get(stat, '')}"


def main():
    p7 = json.load(open(TABLES, encoding="utf-8"))["potential7"]
    goals = []
    for cid in sorted(p7):
        text = " ".join((p7[cid].get("text") or "").split())
        by_stat = {}
        for e in p7[cid].get("effects", []):
            stat = STATS.get(e.get("check") or "")
            if not stat or not e.get("threshold") or (cid, stat) in SKIP:
                continue
            g = by_stat.setdefault(stat, {"min": e["threshold"], "cap": None})
            g["min"] = min(g["min"], e["threshold"])
            if e.get("perExcess") and e.get("max"):
                cap = e["threshold"] + e["max"] / e["perExcess"]
                g["cap"] = max(g["cap"] or 0, round(cap, 4))
        for stat, g in by_stat.items():
            optional = (cid, stat) in OPTIONAL_STATS
            goals.append({"characterId": cid, "stat": stat, "min": num(g["min"]), "default": "off" if optional else "on",
                          "note": f"Potential 7 threshold {fmt(stat, g['min'])} (A rank). Game text: \"{text}\""})
            if g["cap"] and g["cap"] > g["min"]:
                high = stat in HIGH_CAP and g["cap"] >= HIGH_CAP[stat]
                goals.append({"characterId": cid, "stat": stat, "min": num(g["cap"]), "default": "off",
                              "note": f"Potential 7 bonus is full at {fmt(stat, g['cap'])} (S rank)."
                                      + (" This upper limit is very high; few builds reach it." if high else "")})
    data = {
        "description": "Stat goals from the game's Potential 7 thresholds (game files), built by scripts/data-extraction/build_stat_goals.py. "
                       "'on' goals are the threshold: required, a miss caps the grade at B+ (A needs it). 'off' goals are optional: where the "
                       "Potential's scaling bonus is full, needed for S (a miss caps the grade at A+). Checked before combat: base stats, Memory "
                       "Fragments and the Save Data relics. Optional goals rank builds only; the optimizer search does not chase them.",
        "source": "game-files",
        "curated": "2026-11-29",
        "goals": goals,
    }
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print(f"stat goals: {len(goals)} goals for {len({g['characterId'] for g in goals})} characters")


main()
