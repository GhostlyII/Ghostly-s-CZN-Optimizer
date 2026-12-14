"""Write data/game/teams.json from the team sources:

  1. Sproot's Nightmare Spreadsheet: data/sources/curated/sproot-teams.json (hand transcription of
     each character tab: "Example Teams" top to bottom, and the role columns beside them).
  2. Prydwen: data/sources/prydwen/teams.extract.json (parse_prydwen_teams.py; names and tiers).
  2b. data/sources/curated/prydwen-manual-profiles.json: Prydwen teams copied by the owner (no tiers).
  3. data/sources/curated/team-roles.json: Prydwen's DPS / Support categories (typed out by the app
     owner) -> "mainDps" (first-slot priority per damage dealer) and "supportRoles".
  4. data/sources/curated/review-kits.json: what each kit needs and gives, from Prydwen's character
     reviews -> "kits"; the teammates a review names are added to "synergies".
  5. data/game/bosses.json: each game recommendation keeps its encounter and source record ID,
     even when a community source recommends the same party.

A Sproot team listed on several tabs is kept once, with every tab it appeared on and its best
position on any of them ("rank", 0 = top of the tab; "ranks" per tab). Role columns keep Sproot's label and get a
role group ("category") the app uses to fill a team: draw, buff, ap, shield, dps, subdps or other.
Unknown character ids or unmapped labels stop the build.

Usage (from the project folder): py -I scripts/data-extraction/build_teams.py .
Then run `npm test`.
"""
import json
import os
import re
import sys
from datetime import datetime

# Sproot's column names (lower case, spaces removed) -> role group.
CATEGORY = {
    "draw": "draw", "drawengines": "draw", "draw/discard": "draw", "clogdraw": "draw",
    "buff/debuff": "buff", "buffers/debuffers": "buff", "moral/eq": "buff", "moral": "buff",
    "multibuffer": "buff", "multi%buffer": "buff", "vulnerable": "buff",
    "ap": "ap", "apengines": "ap", "apengine": "ap", "apgen": "ap", "apgenerator": "ap",
    "ap/discounts": "ap", "ap/costreduc": "ap", "divineap": "ap",
    "shielders": "shield", "shieldgen": "shield", "shield/counter": "shield",
    "dps": "dps", "maindps": "dps", "nukedps": "dps", "huntdps": "dps", "basicdps": "dps",
    "multihitdps": "dps", "voiddps": "dps", "discarddps": "dps",
    "subdps": "subdps",
}


def load(*p):
    with open(os.path.join(*p), encoding="utf-8") as fh:
        return json.load(fh)


def category(label):
    return CATEGORY.get(label.lower().replace(" ", ""), "other")


def rip_date(label):
    for pattern, fmt in [(r"(?<!\d)\d{8}(?!\d)", "%m%d%Y"), (r"\d{4}-\d{2}-\d{2}", "%Y-%m-%d")]:
        match = re.search(pattern, label)
        if match:
            return datetime.strptime(match[0], fmt).date().isoformat()
    return None


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    chars = load(root, "data", "game", "characters.json")
    known = {c["id"] for c in chars.get("characters", chars)}

    def check(where, ids):
        bad = [m for m in ids if m not in known]
        if bad:
            sys.exit(f"sproot-teams.json: {where}: unknown {bad}")

    sproot = load(root, "data", "sources", "curated", "sproot-teams.json")
    teams, seen, roles = [], {}, {}
    for sheet, data in sproot["sheets"].items():
        check(sheet, [sheet])
        for i, members in enumerate(data["teams"]):
            check(f"{sheet} team {i + 1}", members)
            key = tuple(sorted(members))
            if key in seen:
                t = seen[key]
                if sheet not in t["pages"]:
                    t["pages"].append(sheet)
                    t["ranks"][sheet] = i
                t["rank"] = min(t["rank"], i)
                continue
            t = {"source": "sproot-teams", "name": None, "tier": None, "rank": i, "ranks": {sheet: i}, "members": members, "pages": [sheet]}
            seen[key] = t
            teams.append(t)
        cols = []
        for col in data["roles"]:
            check(f"{sheet} {col['label']}", col["members"])
            cols.append({"label": col["label"], "category": category(col["label"]), "members": col["members"]})
        roles[sheet] = cols

    curated = load(root, "data", "sources", "curated", "team-roles.json")
    pr = curated["prydwen"]
    check("team-roles.json activeDps", pr["activeDps"])
    check("team-roles.json passiveDps", pr["passiveDps"])
    check("team-roles.json support", list(pr["support"]))
    check("team-roles.json sprootOnly", curated["sprootOnly"])
    check("team-roles.json gameOnly", curated.get("gameOnly", []))
    support_cat = {"Buffer": "buff", "Draw": "draw", "Heal": "heal", "AP": "ap", "Shield": "shield"}
    support_roles = {}
    for cid, labels in pr["support"].items():
        bad = [l for l in labels if l not in support_cat]
        if bad:
            sys.exit(f"team-roles.json: {cid}: unknown support role {bad}")
        support_roles[cid] = [support_cat[l] for l in labels]
    # gameOnly characters' support roles, typed from the game's own text (Dahlia's Bind-stacking support, the owner 2026-12-02).
    for cid, labels in curated.get("gameOnlySupport", {}).items():
        if cid not in curated.get("gameOnly", []):
            sys.exit(f"team-roles.json gameOnlySupport: {cid} is not in gameOnly")
        bad = [l for l in labels if l not in support_cat]
        if bad:
            sys.exit(f"team-roles.json: {cid}: unknown support role {bad}")
        support_roles[cid] = [support_cat[l] for l in labels]
    # First-slot priority: 0 active DPS only, 1 active DPS that can support (or Sproot-only without a
    # support role), 2 passive DPS, 3 Sproot-only that Prydwen lists as support.
    main_dps = {}
    # gameOnly: damage dealers no guide has covered yet (Dahlia, 2026-12-01), typed from the game's own description of them; tier 1 (an active DPS that can also support).
    for cid in sorted(set(pr["activeDps"]) | set(pr["passiveDps"]) | set(curated["sprootOnly"]) | set(curated.get("gameOnly", []))):
        if cid in curated.get("gameOnly", []):
            main_dps[cid] = 1  # the game's text: offense that also supports the team (tier 1, like an active DPS with a support role)
        elif cid in pr["activeDps"]:
            main_dps[cid] = 1 if cid in support_roles else 0
        elif cid in pr["passiveDps"]:
            main_dps[cid] = 2
        else:
            main_dps[cid] = 3 if cid in support_roles else 1

    pry = load(root, "data", "sources", "prydwen", "teams.extract.json")
    for t in pry["teams"]:
        # Prydwen's team names are not shipped (no guide wording in the app, 2026-10-23); the app names teams itself.
        teams.append({"source": "prydwen-teams", "name": None, "tier": t["tier"], "rank": None, "members": t["members"], "pages": t["pages"]})

    # Prydwen teams copied by the owner for characters without an archived page (no tier shown there).
    manual = load(root, "data", "sources", "curated", "prydwen-manual-profiles.json")["characters"]
    for cid, m in manual.items():
        for t in m.get("teams", []):
            check(f"prydwen-manual-profiles.json {cid}", t["members"])
            teams.append({"source": "prydwen-teams", "name": None, "tier": t.get("tier"), "rank": None, "members": t["members"], "pages": [cid]})

    # A boss recommendation is specific to its encounter. Keep each source's evidence for shared parties.
    by_game = {str(a.get("gameId")): cid for cid, a in load(root, "data", "game", "assets.json")["characters"].items() if a.get("gameId") is not None}
    boss_data = load(root, "data", "game", "bosses.json")
    game_teams = []
    for rt in boss_data["recommendedTeams"]:
        members = [by_game.get(str(m)) for m in rt["members"]]
        if None in members:
            sys.exit(f"bosses.json {rt['id']}: unknown game character id in {rt['members']}")
        check(f"bosses.json {rt['id']}", members)
        game_teams.append({
            "source": "game-teams", "sourceRank": 0, "name": None, "tier": None, "rank": None,
            "members": members, "pages": [], "recommendationId": rt["id"],
            "bossId": rt["bossId"], "season": rt["season"], "phase": rt["phase"],
        })
    for team in teams:
        team["sourceRank"] = 1
    teams = game_teams + teams

    # Sproot's unit-purpose sheet (team-building role per character) and Prydwen's named synergy partners:
    # used to build extra teams when the guides list few (recommend.ts, generatedTeams).
    unit = load(root, "data", "sources", "curated", "sproot-unit-roles.json")["roles"]
    for col, members in unit.items():
        check(f"sproot-unit-roles.json {col}", members)
    synergies = {}
    for cid, m in manual.items():
        ids = [s["characterId"] for s in m.get("synergies", [])]
        check(f"prydwen-manual-profiles.json {cid} synergies", ids)
        if ids:
            synergies[cid] = ids
    # gameOnly partners from the game's recommended teams (Dahlia with Rossweisse and Blazebell, the owner 2026-12-02).
    for cid, ids in curated.get("gameOnlySynergies", {}).items():
        check(f"team-roles.json gameOnlySynergies {cid}", [cid, *ids])
        synergies[cid] = [*synergies.get(cid, []), *[m for m in ids if m not in synergies.get(cid, [])]]
    check("team-roles.json lastPriority", curated.get("lastPriority", []))
    kits = load(root, "data", "sources", "curated", "review-kits.json")["kits"]
    tags = {"draw", "ap", "discard", "retain", "additive", "multiplicative", "vulnerable", "shield", "heal", "attacks", "extraHit", "dot"}
    for cid, k in kits.items():
        check(f"review-kits.json {cid}", [cid, *k["mates"]])
        bad = [t for t in [*k["needs"], *k["gives"], *k.get("avoid", [])] if t not in tags]
        if bad:
            sys.exit(f"review-kits.json {cid}: unknown tags {bad}")
        if k["mates"]:
            synergies[cid] = [*synergies.get(cid, []), *[m for m in k["mates"] if m not in synergies.get(cid, [])]]
    kits = {cid: {"needs": k["needs"], "gives": k["gives"], "avoid": k.get("avoid", [])} for cid, k in kits.items()}

    doc = {
        "note": "The game's recommended parties are listed first for their boss and phase (sourceRank 0). Community alternatives follow (sourceRank 1). Sproot's rank and ranks fields record sheet positions starting at 0. Prydwen's tier is the source's rating where published. A party can appear under more than one source.",
        "retrieved": {"sproot-teams": sproot["retrieved"], "prydwen-teams": pry["retrieved"], "game-teams": rip_date(boss_data["source"])},
        "teams": teams,
        "roles": roles,
        "mainDps": main_dps,
        "supportRoles": support_roles,
        "unitRoles": unit,
        "synergies": synergies,
        "kits": kits,
        "lastPriority": curated.get("lastPriority", []),
    }
    dest = os.path.join(root, "data", "game", "teams.json")
    with open(dest, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    n = {s: sum(1 for t in teams if t["source"] == s) for s in ("sproot-teams", "prydwen-teams", "game-teams")}
    other = sorted({c["label"] for cols in roles.values() for c in cols if c["category"] == "other"})
    print(f"{len(teams)} teams ({n}), role columns on {len(roles)} tabs -> {dest}")
    print("labels kept as 'other':", ", ".join(other))


if __name__ == "__main__":
    main()
