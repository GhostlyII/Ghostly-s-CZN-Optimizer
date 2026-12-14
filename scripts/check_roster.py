"""New-patch check: lists, per character, what the app still lacks. Run after adding a new character.

Usage (from the app folder):  py -I scripts/check_roster.py      (exit code 1 when something required is missing)

Required for every released character (the app relies on these):
  base stats (characters.json, or the game's own in game-tables.json), a build profile (profiles.json,
  or the game's Equip Recommended in game-tables.json), a face portrait (assets.json)
Expected (missing = works, but with gaps; the owner 2026-10-23: new characters ship with the game's data
first, the guides follow later):
  a guide profile (Sproot / Prydwen), Stats Priority (character-focus.json), team role (DPS tier or
  Prydwen support role), Sproot or Prydwen teams (teams.json), wide portrait, showcase close-up
"""
import json
import os
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def load(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as fh:
        return json.load(fh)


chars = [c for c in load("data", "game", "characters.json")["characters"] if c.get("status", "released") == "released"]
profiles = {p["characterId"] for p in load("data", "game", "profiles.json")["profiles"]}
game_tables = load("data", "game", "game-tables.json")
game_stats = set(game_tables.get("characters", {}))
game_recs = {cid for cid, r in game_tables.get("recommendations", {}).items() if r.get("sets")}
focus = load("data", "game", "character-focus.json")["characters"]
assets = load("data", "game", "assets.json")["characters"]
teams = load("data", "game", "teams.json")
in_teams = {m for t in teams["teams"] for m in t["members"]}
# A role is decided when the character can lead (mainDps) or has a Prydwen support role. Hugo is the
# owner's exception (2026-10-16): a follow-up attacker who never leads and has no support role.
OWNER_DECIDED = {"hugo"}
role_known = set(teams["mainDps"]) | set(teams["supportRoles"]) | OWNER_DECIDED

required_gaps, expected_gaps = {}, {}
for c in chars:
    cid, a = c["id"], assets.get(c["id"], {})
    req = []
    if not c.get("baseStats") and cid not in game_stats:
        req.append("base stats")
    if cid not in profiles and cid not in game_recs:
        req.append("build profile")
    if not a.get("portrait"):
        req.append("face portrait")
    exp = []
    if cid not in profiles:
        exp.append("guide profile (only the game's recommendation so far)")
    if cid not in focus:
        exp.append("Stats Priority (character-focus)")
    if cid not in role_known:
        exp.append("team role")
    if cid not in in_teams:
        exp.append("guide teams")
    if not a.get("wide"):
        exp.append("wide portrait")
    if not a.get("full"):
        exp.append("showcase close-up")
    if req:
        required_gaps[c["name"]] = req
    if exp:
        expected_gaps[c["name"]] = exp

meta = load("data", "game", "meta.json")
print(f"{len(chars)} released characters; {meta.get('gameState', '')[:60]}...; app version {load('package.json')['version']}")
for title, gaps in (("REQUIRED, missing", required_gaps), ("Expected, missing", expected_gaps)):
    print(f"\n{title}: {len(gaps) or 'none'}")
    for name, what in sorted(gaps.items()):
        print(f"  {name}: {', '.join(what)}")
sys.exit(1 if required_gaps else 0)
