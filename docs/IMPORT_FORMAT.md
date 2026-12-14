# Import formats

Open **Import / Export → Choose file…** in the app. Every import shows a **preview** first, and nothing changes until you press the button under it. A safety backup is made before anything is applied.

## Formats the app recognises

| File | How it is recognised | What it contains |
| --- | --- | --- |
| Full backup | JSON with `"format": "czno-optimizer"` and `"kind": "backup"` | Everything: inventory, characters, loadouts, profiles, settings |
| Inventory export | `"kind": "inventory"` | Fragments, including ids and "equipped by" |
| Profiles export | `"kind": "profiles"` | Your custom build profiles and character settings |
| Loadouts export | `"kind": "loadouts"` | Saved loadouts (they refer to fragments by id) |
| Data file | JSON with `schemaVersion` and `inventory` (the app's own `account.json`) | Everything, like a full backup |
| Simple JSON list | A JSON array, or an object with a `fragments` or `items` array | Fragments, one object each (below) |
| CSV | First row contains a `slot` column | Fragments, one row each (below) |
| hub-czn export | JSON with `inventory.piece_items` (or a bare `piece_items` list) | Fragments with the game's own ids, exact rolls, lock state and wearer; owned characters; partner cards and equipped partners (below) |

A file from a **newer** app version is refused with a clear message instead of being half-read. A file from an **older** version is upgraded on import, and the preview says *upgraded from schema vN*.

## hub-czn export files

[hub-czn](https://github.com/sostenesfreitas/hub-czn) saves its data as JSON files such as `memory_fragments_<date>.json`. Ghostly’s CZN Optimizer reads them directly; the meaning of each field follows hub-czn's own reader:

| hub-czn field | Becomes |
| --- | --- |
| `piece_items[].id` | The fragment's stable game id. The app stores it as `gameUid` and uses `hubczn-<id>` as the fragment id |
| `res_id` digits | Slot (3rd digit: 1 Shock … 6 Imagination), rarity (4th digit: 2 Uncommon, 3 Rare, 4 Legendary), set (the rest, mapped through `data/game/assets.json`) |
| `stat_list[]` | Main stat (entry with slot 0, type 0). Every other entry is one roll of the sub-stat in its slot, so roll counts are exact |
| `level`, `lock` | Level and locked flag |
| `char_res_id` | Equipped character (0 = unequipped) |
| `characters.characters[]` | Characters you own (marked *Owned*) and partner cards (level from experience, ascension, limit break) |
| a character's `partner_id` | Its equipped partner; applied when *Apply "equipped by"* is ticked |

Safety rules:

- **No duplicates.** Pieces are matched by their game id, so importing a newer export updates changed pieces and leaves the others alone. Pieces with the same stats but different ids stay separate pieces.
- **Partial exports never delete.** A piece or partner missing from the file is kept. Only *Replace my inventory* removes pieces, and it asks first.
- **Unknown data is not guessed.**
  - Pieces from set ids the app doesn't know (newer sets) are listed as *invalid* with the reason.
  - Characters with unknown ids are reported and their pieces imported as unequipped.
  - Partner cards with unknown ids are reported; the character using one is imported without a partner.
- **Estimates are labelled.** Partner levels come from experience points via hub-czn's table, which is approximate. Characters below level 60 are listed, because the calculator uses level-60 base stats.
- **Fodder partner cards are left out.** An account holds hundreds of untouched duplicate partner cards. The import keeps every card that is equipped or has been levelled, ascended or limit-broken, plus one copy of each partner you only own as fresh copies. The preview says how many were left out.

Tested with a real hub-czn 0.4.6 export (2026-10-12): all 597 fragments imported, 150 equipped on 25 characters with no slot clashes, 35 owned characters, 32 equipped partners. A second import of the same file changed nothing. Only gear and roster fields are read; the file's account name, account ids, birthday and friend list are ignored and never stored.

## Simple JSON list

```json
[
  {
    "slot": "IV",
    "set": "Black Wing",
    "rarity": "Legendary",
    "level": 5,
    "main": { "stat": "Crit Chance", "value": 27 },
    "subs": [["Crit DMG", 6.4], ["ATK", 13], ["ATK%", 3], ["Extra DMG", 3.1]],
    "equippedBy": "Renoa",
    "locked": true
  }
]
```

| Field | Required | Accepted values |
| --- | --- | --- |
| `slot` (or `type`) | yes | `I`–`VI`, `1`–`6`, or the slot name: Shock, Suppression, Denial, Ideal, Desire, Imagination |
| `set` (or `setName`, `setId`) | yes | Set name as in game (common misspellings are accepted) or the app's set id |
| `rarity` | yes | Uncommon / Rare / Legendary, or green / blue / gold |
| `level` (or `enhancement`) | yes | 0 to the rarity's maximum (+3 / +4 / +5) |
| `main` | yes | `{ "stat": ..., "value": ... }`, or use the flat fields `main_stat` / `mainStat` and `main_value` / `mainValue` |
| `subs` (or `substats`) | no | List of `[stat, value]` pairs or `{ "stat", "value" }` objects, up to 4 |
| `equippedBy`, `reservedFor` | no | Character name |
| `locked`, `favorite` | no | true/false, yes/no, 1/0 |
| `tags` | no | List, or text separated by `;` or `,` |
| `notes` | no | Text |
| `id` | no | Your own id. With an id, importing again **updates** that fragment instead of adding a copy |

**Stat names** are matched loosely: case, spaces and punctuation don't matter. Accepted forms:

- `ATK`, `Attack`, `Flat ATK` mean flat ATK. On slot IV–VI main stats, `ATK` means ATK%.
- `ATK%`, `DEF%`, `HP%`
- `Crit Chance` / `Crit Chance` / `CR`
- `Crit DMG` / `Crit Damage` / `CD`
- `Ego Recovery`
- `Extra DMG` / `Extra Attack Damage`
- `DoT` / `Damage over Time`
- `Passion DMG`, `Order DMG`, `Justice DMG`, `Void DMG`, `Instinct DMG`

**Values** are taken exactly as written, in the same units the game shows: `27` means 27%, not 0.27. A trailing `%` and a decimal comma (`3,4`) are also accepted.

## CSV

Same fields, one row per fragment. Exporting your inventory as CSV gives a ready-made template:

```
id,slot,set,rarity,level,main_stat,main_value,sub1_stat,sub1_value,sub2_stat,sub2_value,sub3_stat,sub3_value,sub4_stat,sub4_value,locked,equipped_by,reserved_for,tags,notes
,Desire,Spark of Passion,Legendary,5,Passion DMG,16,Crit Chance,3.4,Crit DMG,10.5,ATK%,2.1,HP,11,no,,,keep,
```

- Only `slot`, `set`, `rarity`, `level`, `main_stat` and `main_value` are required. The column order doesn't matter.
- Text with commas must be in double quotes (Excel and Google Sheets do this automatically).
- `tags` are separated by `;`.

## What the preview shows

| Status | Meaning |
| --- | --- |
| **new** | Will be added |
| **update** | Same `id` as a fragment you have, with different values: it will be updated |
| **already have** | Same `id` and same values: nothing to do |
| **same stats as one you have** | No matching id, but every stat is identical to a piece you own. You choose: skip (default) or add as a separate piece |
| **invalid** | Cannot be read (unknown set or stat, missing number...). The reason is shown and the row is never imported |

**Import modes**

- **Add / update fragments** (default): only the rows above are added or updated. Everything else stays.
- **Replace my inventory:** the file's fragments replace your inventory. Asks for confirmation.
- **Restore everything from this backup:** for full backups and `account.json`. Asks for confirmation.

**"Equipped by"** in the file is applied only if you tick *Apply "equipped by" from the file*. If two imported pieces claim the same slot of the same character, only one is equipped. The app never equips anything silently.

**Rarity and value checks.** Imported fragments go through the same checks as the manual editor. Values outside the published tables are imported but flagged under **Inventory → Values to check**.
