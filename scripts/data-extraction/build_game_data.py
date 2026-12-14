"""Write data/game/characters.json from the archived roster facts and game tables.

Usage: py -I scripts/data-extraction/build_game_data.py .

The spreadsheet tab links are kept as character citations. Built-in fragment
recommendations come from the game's own tables, imported by import_game_tables.py.
"""
import json
import os
import re
import sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."


def load(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
        return json.load(fh)


def save(rel, obj):
    with open(os.path.join(ROOT, rel), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, indent=2, ensure_ascii=False)
        fh.write("\n")


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


CRIT_PAIR = [
    {"rank": "5", "name": "Critical Chance Proficiency", "description": "+2/10% Critical Chance.",
     "stat": {"stat": "critRate", "perLevel": 2.0, "max": 10.0, "levels": 5}},
    {"rank": "6", "name": "Critical Damage Proficiency", "description": "+2.4/12% Critical Damage.",
     "stat": {"stat": "critDmg", "perLevel": 2.4, "max": 12.0, "levels": 5}},
]


def apply_game_screens(characters):
    """Apply data/sources/curated/game-screens.json (values typed from in-game screens)."""
    gs = load("data/sources/curated/game-screens.json")
    by_id = {c["id"]: c for c in characters}
    for cid, a in gs["archive"].items():
        c = by_id[cid]
        c["archiveStats"] = {**a, "sources": ["game-screens"], "confidence": "verified"}
        l1 = {k: a["level1"][k] for k in ("atk", "def", "hp")}
        old = c.get("level1Stats")
        if old and {k: old[k] for k in ("atk", "def", "hp")} != l1:
            raise SystemExit(f"{cid}: level-1 stats differ between Game8 and the game screens")
        srcs = [*(old["sources"] if old else []), "game-screens"]
        c["level1Stats"] = {**l1, "sources": srcs, "confidence": "verified"}
    for cid, m in gs["measuredLevel60"].items():
        c = by_id[cid]
        if c["baseStats"] is not None:
            raise SystemExit(f"{cid}: already has base stats; decide which source wins before overriding")
        c["baseStats"] = {"level": 60, "hp": m["hp"], "def": m["def"], "atk": m["atk"],
                          "sources": ["game-screens"], "confidence": "verified"}
    est = gs["level60Estimate"]
    ref = gs["archive"][est["reference"]]
    meas = gs["measuredLevel60"][est["reference"]]
    frac = {k: (meas[k] - ref["level1"][k]) / (ref["max"][k] - ref["level1"][k]) for k in ("atk", "def", "hp")}
    for cid in est["characters"]:
        c, a = by_id[cid], gs["archive"][cid]
        if c["baseStats"] is not None:
            raise SystemExit(f"{cid}: already has base stats")
        v = {k: round(a["level1"][k] + (a["max"][k] - a["level1"][k]) * frac[k]) for k in ("atk", "def", "hp")}
        c["baseStats"] = {"level": 60, **v, "sources": ["game-screens"], "confidence": "estimate"}
    for cid, pots in gs["potentials"].items():
        c = by_id[cid]
        if c["potentials"]:
            raise SystemExit(f"{cid}: already has potentials")
        if pots == "crit-pair":
            c["potentials"] = [{**p, "inferred": "Archive Max Growth Preview raises Crit Chance 3% -> 13% and Crit DMG 125% -> 137%."} for p in CRIT_PAIR]
        else:
            c["potentials"] = [{k: v for k, v in p.items() if k != "seen"} for p in pots]
    for c in by_id.values():
        if c.get("dataGaps") and c["baseStats"]:
            c["dataGaps"] = [g for g in c["dataGaps"] if not g.startswith("Level-60 base") and not (c["potentials"] and g.startswith("Potential stat nodes"))]
            if c["baseStats"]["confidence"] == "estimate":
                c["dataGaps"].insert(0, "Level-60 base stats are estimated from the in-game Combatant Archive (Lv 1 and Lv 62) using Olga's measured level curve. Reading this character's Details page (or typing its numbers on the character page) replaces the estimate.")
            if not c["dataGaps"]:
                del c["dataGaps"]


def apply_czngg(characters):
    """Level-1 and level-60 base stats from czn.gg (data/sources/czngg/characters.extract.json).

    czn.gg is the primary source for base stats: its level-1 numbers match every in-game screen we
    have, its level-60 numbers match Olga's measured Details page, and its Potential node stats match
    ours for every character. Other sources stay as confirmations ("verified" when they agree). Where
    one disagrees, czn.gg's numbers are used, marked "unverified", and the disagreement is listed.
    The Archive-based level-60 estimates are no longer needed for characters czn.gg covers.
    """
    cz = load("data/sources/czngg/characters.extract.json")
    game_ids = {cid: str(a.get("gameId", "")) for cid, a in load("data/game/assets.json")["characters"].items()}
    with_stats = [x for x in cz["characters"] if x["level60"]]
    by_game_id = {x["czngg_id"]: x for x in with_stats}
    by_name = {norm(x["name"]): x for x in with_stats}
    for c in characters:
        z = by_game_id.get(game_ids.get(c["id"], "")) or by_name.get(norm(c["name"]))
        if not z:
            continue
        gaps = [g for g in c.get("dataGaps", []) if not g.startswith("Level-60 base")]
        v60 = {k: z["level60"][k] for k in ("atk", "def", "hp")}
        old = c.get("baseStats")
        if old and old["confidence"] != "estimate" and {k: round(old[k]) for k in v60} == v60:
            c["baseStats"] = {**old, "sources": [*old["sources"], "czngg"], "confidence": "verified"}
        else:
            confidence = "single-source"
            if old and old["confidence"] != "estimate":
                confidence = "unverified"
                gaps.insert(0, f"Sources disagree on level-60 stats: {', '.join(old['sources'])} lists ATK {old['atk']:g}, DEF {old['def']:g}, HP {old['hp']:g}; czn.gg lists ATK {v60['atk']}, DEF {v60['def']}, HP {v60['hp']}, which the app uses (czn.gg matches every in-game screen checked). To check in your game: Details, the (i) next to Stats, unequip the partner, and subtract your Affinity bonus from the white numbers.")
            c["baseStats"] = {"level": 60, **v60, "sources": ["czngg"], "confidence": confidence}
        l1 = {k: z["level1"][k] for k in ("atk", "def", "hp")}
        old1 = c.get("level1Stats")
        if old1:
            if {k: old1[k] for k in l1} != l1:
                raise SystemExit(f"{c['id']}: level-1 stats differ between {old1['sources']} and czn.gg")
            c["level1Stats"] = {**old1, "sources": [*old1["sources"], "czngg"], "confidence": "verified"}
        else:
            c["level1Stats"] = {**l1, "sources": ["czngg"], "confidence": "single-source"}
        ours = sorted(p["stat"]["stat"] for p in c["potentials"] if p.get("stat"))
        theirs = sorted(z["potentialNodes"].values())
        if ours and ours != theirs:
            raise SystemExit(f"{c['id']}: Potential stat nodes {ours} differ from czn.gg {theirs}")
        c["sources"].append({"source": "czngg", "url": f"https://czn.gg/characters/{z['slug']}/", "retrieved": cz["fetched"]})
        if gaps:
            c["dataGaps"] = gaps
        else:
            c.pop("dataGaps", None)


def apply_game_potentials(characters):
    """A character with no Potentials from a guide (Dahlia, 2026-12-01: Prydwen and Sproot have not covered her): build the list from the
    game's own Potential nodes in game-tables.json, with the same stat parsing as a guide's list."""
    gt = load("data/game/game-tables.json")
    def order(rank):
        major, _, minor = rank.partition("-")
        return (int(major), int(minor or 0))
    for c in characters:
        pt = gt.get("potentialText", {}).get(c["id"])
        if c["potentials"] or not pt:
            continue
        c["potentials"] = parse_potentials([{"rank": r, "name": v["name"], "desc": v["text"]} for r, v in sorted(pt.items(), key=lambda kv: order(kv[0]))])


def apply_game_text(characters):
    """Potential and Ego Manifestation names and texts in the game's own wording (game-tables.json, from
    the game files). They replace the copies from Prydwen's pages (2026-10-23: no guide text in the app)."""
    gt = load("data/game/game-tables.json")
    missing = []
    for c in characters:
        pt = gt.get("potentialText", {}).get(c["id"], {})
        for p in c["potentials"]:
            g = pt.get(p["rank"])
            if g:
                p["name"], p["description"] = g["name"] or p["name"], g["text"]
            else:
                missing.append(f"{c['id']} potential {p['rank']}")
        eg = gt.get("egoText", {}).get(c["id"])
        if eg:
            c["egoManifest"] = [{"rank": r, "name": v["name"], "description": v["text"]} for r, v in sorted(eg.items())]
        elif c["egoManifest"]:
            missing.append(f"{c['id']} ego")
    if missing:
        print("no game text for:", ", ".join(missing))


POTENTIAL_STATS = {
    "critical chance proficiency": "critRate",
    "critical damage proficiency": "critDmg",
    "attack proficiency": "atkPct",
    "defense proficiency": "defPct",
    "health proficiency": "hpPct",
}


def parse_potentials(pots):
    out = []
    for p in pots:
        rec = {"rank": p["rank"], "name": p["name"], "description": p["desc"]}
        stat = POTENTIAL_STATS.get(p["name"].strip().lower())
        if stat:
            m = re.search(r"([\d.]+)\s*/\s*([\d.]+)\s*%", p["desc"])
            if not m:
                raise SystemExit(f"Cannot parse stat potential: {p}")
            per, mx = float(m.group(1)), float(m.group(2))
            rec["stat"] = {"stat": stat, "perLevel": per, "max": mx, "levels": round(mx / per)}
        out.append(rec)
    return out


def main():
    prydwen = load("data/sources/prydwen/characters.extract.json")
    sproot = load("data/sources/curated/sproot-profiles.json")["characters"]
    game8_info = load("data/sources/curated/game8-profiles.json")["characterInfo"]
    characters = []

    for ch in prydwen:
        cid = ch["slug"]
        if cid == "fei":
            continue  # Prydwen page was still a placeholder in the archive; Fei's facts come from Game8 below
        url = ch["archive"]["url"] or f"https://www.prydwen.gg/chaos-zero-nightmare/characters/{cid}"
        st = ch["stats"] or {}
        base = None
        if all(k in st for k in ("HP", "DEF", "ATK")):
            base = {"level": st["level"], "hp": st["HP"], "def": st["DEF"], "atk": st["ATK"],
                    "sources": ["prydwen-character-pages"], "confidence": "single-source"}
        sources = [{"source": "prydwen-character-pages", "url": url.rstrip("/"), "archived": ch["archive"]["timestamp"],
                    "pageUpdated": ch["pageLastUpdated"], "buildUpdate": ch["lastBuildUpdate"]}]
        if cid in sproot:
            sp = sproot[cid]
            sources.append({"source": "sproot-sheet", "tab": sp["tab"],
                            "url": f"https://docs.google.com/spreadsheets/d/1-KkQUFrjD_2Un3zMDmypCwZFVF5VmowswqYdLt9MOw8/edit?gid={sp['gid']}"})
        characters.append({
            "id": cid,
            "name": ch["name"],
            "rarity": ch["rarity"],
            "class": ch["class"].lower(),
            "attribute": ch["attribute"].lower(),
            "faction": ch["faction"],
            "status": "released",
            "baseStats": base,
            "potentials": parse_potentials(ch["potentials"]),
            "egoManifest": [{"rank": e["rank"], "name": e["name"], "description": e["desc"]} for e in ch["ego"]],
            "sources": sources,
        })

    # Characters only covered by Game8 (Prydwen archive had no page or a placeholder)
    for cid, info in game8_info.items():
        # Game8 is no longer a listed source (dropped 2026-10-18; its sources.json entry was removed in 5.0.70,
        # 2026-10-25). Its basic facts stay, confirmed by czn.gg, the game screens and the game files.
        sources = []
        if cid in sproot:
            sp = sproot[cid]
            sources.append({"source": "sproot-sheet", "tab": sp["tab"],
                            "url": f"https://docs.google.com/spreadsheets/d/1-KkQUFrjD_2Un3zMDmypCwZFVF5VmowswqYdLt9MOw8/edit?gid={sp['gid']}"})
        rec = {
            "id": cid,
            "name": info["name"],
            "rarity": info["rarity"],
            "class": info["class"],
            "attribute": info["attribute"],
            "faction": info["faction"],
            "status": "released",
            "released": info.get("released"),
            "baseStats": None,
            "potentials": [],
            "egoManifest": [],
            "sources": sources,
            "dataGaps": [
                "Level-60 base HP/ATK/DEF not published by any source found - enter them from your character screen (see the character page).",
                "Potential stat nodes (Crit/ATK/DEF/HP proficiencies) not published - add them as manual bonuses if needed.",
            ],
        }
        if info.get("fromGameFiles"):
            # A character no guide covers yet (Dahlia, 2026-12-01): stats, Potentials and Ego come from the game files
            # (apply_game_potentials / apply_game_text), so there are no data gaps to show.
            del rec["dataGaps"]
        if info.get("level1Stats"):
            rec["level1Stats"] = {**info["level1Stats"], "sources": [], "confidence": "single-source"}
        characters.append(rec)

    apply_game_screens(characters)
    apply_czngg(characters)
    apply_game_potentials(characters)
    apply_game_text(characters)

    characters.sort(key=lambda c: c["name"])
    save("data/game/characters.json", {"characters": characters})
    print(f"characters: {len(characters)}")
    missing = [c["id"] for c in characters if not c["baseStats"]]
    print("characters without published level-60 stats:", ", ".join(missing))


if __name__ == "__main__":
    main()
