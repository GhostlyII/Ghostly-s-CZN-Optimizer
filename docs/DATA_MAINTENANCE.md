# Updating the game data

All game knowledge lives in **JSON files under `data/game/`**, not in the code. When the game changes (a new character, a new set, a balance patch), you update data, not the program.

There are two ways:

| | **A. Override file** (no rebuild) | **B. Edit `data/game/` and rebuild** |
| --- | --- | --- |
| For | Players: add a new character or fix a value today | Maintainers: permanent updates shipped in the next build |
| Needs | Only the app | Node.js, then `Build App.bat` (or `npm run build`) |
| Stored | Inside your data file (travels with backups) | In the program |

## A. Override file (Game data → Update data)

1. In the app, go to **Game data → Update data → Export current data as an override template**. This saves every character, profile and set as an editable JSON file.
2. Keep only what you change or add, and edit it:

   ```json
   {
     "kind": "czno-gamedata-override",
     "version": 1,
     "dataVersion": "2026.10.21-local",
     "description": "Add Rossweisse",
     "characters": [ { "id": "rossweisse", "name": "Rossweisse", "rarity": 5, "class": "...", "attribute": "...", "...": "..." } ],
     "profiles": [],
     "sets": [],
     "formulas": {}
   }
   ```

   Items are matched by `id`: the same id **replaces** the bundled entry, and a new id **adds** one. `formulas` can override individual formula sections (for example `setBonusStacking`).
3. Load it with **Update data → Load override file**. It is validated first with the same rules as the bundled data. If anything is wrong, it is rejected with the exact field paths, and nothing changes.
4. **Remove override** returns to the bundled data at any time.

## B. Editing `data/game/`

| File | Contents |
| --- | --- |
| `meta.json` | Data version, compile date, game state, confidence-level definitions |
| `stats.json` | The 11 sub-stats and all stat ids, labels and units |
| `slots.json` | The six slots, their names and numerals, and allowed main stats |
| `rarities.json` | Uncommon / Rare / Legendary: max level, starting sub-stats |
| `stat-tables.json` | Main-stat values at +0 and max, and sub-stat roll ranges |
| `sets.json` | 20 sets: pieces, effect text, **modelled effects** (`stat`, `conditionalStat`, `damageAmount`) with `defaultUptime`, aliases, sources, confidence |
| `formulas.json` | Stat formula, base crit, damage, shield, set stacking, rounding, each with sources and confidence |
| `sources.json` | Every source: URL, retrieval date, method, notes |
| `characters.json` | **Generated**: roster, base stats, potentials, sources, data gaps |
| `profiles.json` | Kept empty on purpose: a character's **Recommended** build now comes from the game's own recommendation (`game-tables.json`, below), and the app's math decides how much each stat is worth. Custom builds are saved in the player's own data, not here |
| `game-tables.json` | **Generated** from the rip: character level-1/60 stats, partner tables, Affinity, main stats per level, sub-stat roll weights and the game's own recommended builds (sets, main stats, useful sub-stats) |
| `play-styles.json` | Hand-checked: the characters with more than one real way to play, each style's damage mix, goal and relic role (support-first rule) |
| `character-cards.json`, `character-play.json` | **Generated** from the rip: every card of every character (epiphanies, costs, talents) and each combatant's guide sentence, relic tags and card keywords |
| `relics.json`, `relic-keywords.json` | **Generated** from the rip: every relic with its effect lines, effect rows, Chaos worlds and sources; the status and keyword names the relic text uses |
| `bosses.json`, `team-buffs.json`, `enemy-defense.json` | **Generated** or curated: bosses and their fights, the game's recommended teams, team buffs, enemy defense by level |
| `community-sources.json` | The community sources the app can link to (opt-in in Settings, opened only when clicked) and their credits |
| `class-crops.json`, `piece-icons.json` | Picture crops and piece icons used by the showcase and fragment cards |
| `partners.json` | **Generated**: partner cards. Includes game id, rarity, class, level-60 flat stats, fixed stats, ascension rule, passive text with E0–E4 values, always-on % bonuses, Ego skill, sources and confidence |
| `partner-recommendations.json` | **Generated**: per-character partner picks (Sproot "Partner Info" first, then Prydwen rankings) and Sproot's comment per partner |
| `partner-conditionals.json` | Hand-curated: partner passives that are a plain combat-only Crit Chance / Crit DMG bonus (partner, passive value key, stat, stacks, assumed share of the time, quoted condition). Values come from `partners.json`; the loader rejects unknown partners or value keys. Add a partner here only when its passive is a plain crit bonus |
| `character-focus.json` | **Generated**: each character's damage shares (Extra Attack, Agony, Fracture/Scorched; `dot` = the two DoT types) and conditional set shares, from the Vribbels CZN Optimizer's default settings (see below). The optimizer's default damage mix and combat-only set shares come from it. The loader rejects unknown characters or sets, shares outside 0–1 and a `dot` that isn't Agony + Fracture |
| `assets.json` | **Generated**: every image path, plus the game ids that link characters, sets and partners to imported game data, plus the missing-art lists |

After editing, run **`Run Tests.bat`** (or `npm test`). `tests/domain/gameData.test.ts` validates every file against the app's schemas and checks cross-references: unknown set ids, stats a slot can't have, missing sources. Then run **`Build App.bat`** (`npm run build`) for a test build, or `npm run build:release` for production defaults. The distribution is one portable EXE, not an installer.

### Rules for every value

- **Never guess.** Every item has `sources` (ids from `sources.json`) and a `confidence`:
  - `verified`: two or more independent sources agree, or an official source.
  - `single-source`: one reputable source, not contradicted.
  - `community-opinion`: a recommendation, not a game rule.
  - `estimate`: derived by the app; it must say how.
  - `unverified`: unconfirmed; the app shows a warning.
- If a value is unknown, leave it out (`null`) and add a sentence to the character's `dataGaps`. The app then asks the user instead of inventing a number.
- Add new sources to `sources.json` with the retrieval date and how the data was obtained.

## Regenerating characters and profiles from the sources

`characters.json` (and the teams data, below) is built by a script from source extracts in `data/sources/`. These community extracts are inputs for roster facts and for the community alternatives; the build recommendations themselves come from the game's tables:

| File in `data/sources/` | Made by |
| --- | --- |
| `prydwen/characters.extract.json` | Prydwen character pages → `parse_prydwen_chars.py` |
| `sproot/sheet-characters.raw-extract.json` | Sproot's sheet → `parse_sheet_chars.py` (raw, for review) |
| `curated/sproot-profiles.json` | Hand transcription of the sheet's recommendations |
| `curated/game8-profiles.json` | Facts for the newest characters (name, class, attribute); no build recommendations are taken from it |
| `curated/prydwen-manual-profiles.json` | Prydwen builds, partners and teams copied by the owner where the archived Prydwen pages are missing (Anika) |
| `curated/character-curation.json` | Stat breakpoints and the assumed damage mix per character |
| `curated/game-screens.json` | Values typed from the owner's in-game screens (Archive, Olga's Stats tab, Potential) |
| `czngg/characters.extract.json` | czn.gg's level-1 and level-60 base stats and Potential nodes → `fetch_czngg_stats.py` |

**Base stats** come from czn.gg. The build adds the other sources as confirmations: when they agree, the stats are *verified*. When one disagrees, czn.gg's numbers are used, marked *unverified*, and the disagreement goes into the character's `dataGaps`. It stops with an error if a level-1 value or a Potential node differs from what we already have, so check those cases by hand.

The steps (run from the project folder; Python 3 is needed, and `py -I` runs it isolated):

1. **Prydwen pages.** Prydwen blocks automated access, so use the Internet Archive. Keep downloads in their own folder outside the project, for example in `%TEMP%`.

   ```powershell
   .\scripts\data-extraction\wayback-latest.ps1 -Patterns 'prydwen.gg/chaos-zero-nightmare/characters/*' -OutDir $env:TEMP\czn\prydwen-html
   .\scripts\data-extraction\gunzip-inplace.ps1 -Dir $env:TEMP\czn\prydwen-html
   py -I scripts\data-extraction\html2text.py $env:TEMP\czn\prydwen-html $env:TEMP\czn\prydwen-txt
   py -I scripts\data-extraction\parse_prydwen_chars.py $env:TEMP\czn\prydwen-txt $env:TEMP\czn\prydwen-html\index.csv data\sources\prydwen\characters.extract.json $env:TEMP\czn\prydwen-review.txt
   ```

   Read the review file; it lists everything the parser could not place.
2. **Sproot's sheet.** Export each tab as CSV. The sheet is public:

   ```
   https://docs.google.com/spreadsheets/d/1-KkQUFrjD_2Un3zMDmypCwZFVF5VmowswqYdLt9MOw8/export?format=csv&gid=<tab id>
   ```

   Then run `py -I scripts\data-extraction\parse_sheet_chars.py <tabs folder> data\sources\sproot\sheet-characters.raw-extract.json <review.txt>`. Update `curated/sproot-profiles.json` from it by hand: the sheet's free-text cells need judgement.
3. **czn.gg base stats.** czn.gg's pages are built in the browser from DotGG's public feed; the script reads that feed and keeps only the numbers:

   ```powershell
   py -I scripts\data-extraction\fetch_czngg_stats.py .
   ```

   (`--from-file <saved feed>` reads a copy saved earlier instead of downloading.) Characters czn.gg has no numbers for yet are kept with null stats and skipped by the build.
4. **Build:**

   ```powershell
   py -I scripts\data-extraction\build_game_data.py .
   ```

   It stops with an error on any unknown set name or stat token, so bad data never reaches the app silently.
5. Run **`npm test`**, check a few characters in the app, and bump `dataVersion` in `meta.json`.

The community extracts are optional: the app works from the game's own tables when they are missing or out of date.

## Partners, partner recommendations and artwork

Run these from the project folder (Python 3, run isolated with `py -I`):

1. **Partner data.** Download hub-czn's `api/game_data/partners.py` (from github.com/sostenesfreitas/hub-czn) into a folder outside the project, then run:

   ```powershell
   py -I scripts\data-extraction\convert_hubczn_partners.py <path to partners.py> data\game\partners.json
   ```

   The script parses the file without executing it. Partners whose level-60 stats are missing are listed when it finishes.
2. **Partner recommendations.**
   1. Export Sproot's *Partner Info* tab as CSV to `data/sources/sproot/partner-info.csv`. The URL is `…/export?format=csv&gid=339601461`.
   2. Run:

      ```powershell
      py -I scripts\data-extraction\build_partner_recommendations.py . <folder with the Prydwen character pages as text>
      ```

   It prints any name it could not match. Add spelling variants to `PARTNER_ALIASES` / `CHAR_ALIASES` in the script, never a guess. One known case is kept unmapped on purpose: Sproot lists "Lillian" twice, and the Vanguard entry describes a different partner.
3. **Artwork** comes from the game rip; see *Updating from a new rip* below. Add any new character or set id to `CHARACTER_GAME_IDS` / `SET_GAME_IDS` in `scripts/data-extraction/build_assets_manifest.py` first.
4. Run `npm test`. `tests/domain/partners.test.ts` checks that every referenced image exists, along with the partner values, the Sproot-first order and the missing-art list.

Game ids also drive the hub-czn import: a piece from a set without a game id in `assets.json` is listed as *invalid* (unknown set) rather than guessed.

## Updating from a new rip (one click)

**`Update Game Data.bat`** in the app folder (the only update file since 2026-10-24) does everything in one go, showing each step's progress live:
1. finds the rip (today's `SSRA Rip <date>` or `<date>_Rip`, then the recorded `11202026_Rip`; it only rips the game, with just the folders the app uses, when none is found);
2. imports the tables and art (these two **write into the app on every run**; the preview default below does not cover them);
3. **previews the four importers** (relics, relic pictures, bosses, character play styles; see below);
4. checks every value against the game and runs the roster check;
5. sets the Dashboard's game-version date (skipped while an importer change is waiting for an OK);
6. runs the tests;
7. builds a new exe with the next version number, only if the game data changed and no importer change is waiting for an OK.

It ends with a summary (what is new, any differences, anything required), saved as `release-tauri\<version>\patch-report-<date>.txt`. A new character, partner or set needs its game ids added first (see the patch-day checklist); community guide data can follow later.

Options:
- `node scripts/patch-update.mjs --rip "<rip folder>"` uses an existing rip (always wins over the auto-pick);
- `--rip-now` ignores older rips and makes (or reuses) today's own rip; when the auto-pick falls back to `11202026_Rip` the report says so and warns if the game's file list is newer than the rip;
- `--only importers` runs just the importer preview (steps 1 and 3; no tables, art, tests or build);
- `--apply` writes the importer changes into the app (see below);
- `--no-build` skips the build.

### The four importers: preview first, then `--apply`

They read the rip and write game data the newer pages use. By default these four (and only these four: `import_game_tables.py` and `update_art_from_rip.py` still write into the app on a default run) only **preview**: each prints what would be **added / changed / removed** against the files in the app, writes its proposal into `my-data\importer-preview\<date>` (the importers do not touch the app) and the build and the `meta.json` version stamp are skipped while a change is waiting. After you have read the diff and said OK, run `Update Game Data.bat --apply` (or `--only importers --apply`) and then build once.

| Importer | Writes | Needs |
| --- | --- | --- |
| `import_relics.py` | `data/game/relics.json`: every Exploration equipment piece with its effect lines (resolved text, scope, kinds), seasons and sources (`seasons`, `assaultSeasons`, `source`, `newInSeason`, `liveSeason`), stat tiers, refinements, premade Save Data | the rip's `db` and `text\en` |
| `import_relic_icons.py` | `public/game/relics/<icon>.webp` (96 px) for every icon `relics.json` names | Pillow; runs after `import_relics.py` |
| `import_bosses.py` | `data/game/bosses.json`: every boss, every fight (Chaos, Sortie, Great Rift: season, phase, the attribute the game recommends, HP), mechanics text, the game's recommended teams; `public/game/bosses/<id>.webp` portraits (patch-update always adds `--pictures`) | Pillow for the pictures |
| `import_character_play.py` | `data/game/character-play.json`: each combatant's guide sentence, relic tags, card talents and keywords (Relic advisor) | the rip's `db` and `text\en`, `characters.json` |

Each importer takes the same options when run by hand (from the app folder, `py -I scripts\data-extraction\import_relics.py . "<rip folder>"`):

- `--dry-run` prints the diff and writes nothing;
- `--out <folder>` writes into `<folder>\data\game\` and `<folder>\public\game\...` instead of the app, still printing the diff against the app (the app is never touched);
- with neither option the importer writes into the app. `import_relic_icons.py` also takes `--relics-json <file>` (icon names from a previewed `relics.json`), and `import_bosses.py` takes `--pictures`.

Each run ends with a `SUMMARY <name>: added=A changed=C removed=R` line, which `patch-update.mjs` reads. Pictures are compared by file time (a newer rip file counts as changed); a picture no relic uses any more is listed, never deleted. The shared code is `scripts/data-extraction/importer_diff.py`; the update script's pure helpers are in `scripts/patch-update-lib.mjs`.

Tests: `npm run test:workflow` (or `node --test scripts/tests/laneD-importers.test.mjs`) builds tiny fake rips in the temp folder and checks every importer's dry run, `--out`, apply, repeat run (no changes) and an added / changed / removed diff, plus the rip auto-pick and argument parsing. The real rip, the real data and the game are never touched.

`check_against_rip.py` does **not** cover relics or bosses; the importer preview diff is that check (a second preview right after `--apply` must show no changes).

What its import and check steps run (each also works by hand on a rip in `..\tools\CZN Ripper\SSRA Rip <date>`):

1. `import_game_tables.py`: the rip's `db\<workbook>@<sheet>.json` tables and `text\en\text.json` -> `data/game/game-tables.json` (character level-1/60 stats, partner level and ascension tables, partner passives E0-E4, Affinity 0-40, main stats per level, sub-stat roll weights, the game's Equip Recommended builds). It also fills partner passive values `partners.json` still lacks.
2. `update_art_from_rip.py`: all art from the rip into `public/game/` (faces, busts, partner banners, class close-ups for the showcase, whole class pictures for backgrounds, standing art at its native size (trimmed, no height cap since 2026-11-27; the rip's Standing sources are all 804 x 924), Collapse art (404 px, the rip's own size), set pieces, set emblems), then `build_assets_manifest.py`. Uses `game_images.py` for the game's SCT2 textures.
3. `check_against_rip.py`: compares every value the app holds with the game (formula constants, base stats, fragment rolls and main stats, sets, Potential nodes) and lists new characters, partners and sets. Lines marked `DIFF` need a look; the exit code is 1 when anything differs.
4. `scripts\check_roster.py`: what a character still needs from the guides (profile, Stats Priority, team role, teams).

The first run sets up `..\tools\python-env` (Pillow and texture2ddecoder; needs internet once). The game files are used locally only; nothing from them is published. Partner stats come straight from the game tables, so the old Prydwen partner-stats step is gone.

## Recommended teams

`data/game/teams.json` lists Prydwen's example teams (members, team name, tier). Prydwen blocks automated downloads, so save each character page from a browser **after its Teams section has loaded** (Decks & Teams tab), into one folder outside the project. Then:

```powershell
py -I scripts\data-extraction\html2text.py <folder of saved .htm pages> <txt folder>
py -I scripts\data-extraction\parse_prydwen_teams.py <txt folder> . <date saved, YYYY-MM-DD>
```

It writes `data/sources/prydwen/teams.extract.json` and lists the pages where it found no team (`pagesWithoutTeams`), usually pages saved too early. Sproot's teams are hand-transcribed from each character tab into `data/sources/curated/sproot-teams.json`: per tab, its example teams top to bottom and its role columns (Sproot's label and members, top to bottom). `data/sources/curated/team-roles.json` holds Prydwen's DPS (active / passive) and Support categories per character, plus Sproot-only team leaders; `build_teams.py` turns them into the first-slot priority (`mainDps`) and support roles (`supportRoles`). `build_teams.py` maps Sproot's column labels to role groups (`CATEGORY` in the script; an unknown label becomes "other") and builds `teams.json` from all three:

```powershell
py -I scripts\data-extraction\build_teams.py .
```

Update the `sproot-teams` / `prydwen-teams` entries in `sources.json` and run `npm test` (`tests/domain/teams.test.ts` checks the counts; update them when the data changes).

## Character damage and set shares

`data/game/character-focus.json` comes from the Vribbels CZN Optimizer (github.com/Ikkoru/Vribbels-CZN-Optimizer, MIT). Its maintainers read the shares off each character's deck. To update it, download and extract the repository into a folder outside the project, then run from the project folder:

```powershell
py -I scripts\data-extraction\extract_vribbels_focus.py <path to Vribbels-CZN-Optimizer folder> .
```

It reads `Vribbels/default_settings/optimizer_settings.json` and `Vribbels/version.py`, and maps the game ids to ours through `assets.json`. It prints how many characters it wrote and any character or set it could not match. Add the missing game id to `assets.json`; never guess. Then update the `retrieved` date and version in `sources.json` and run `npm test`. `tests/domain/characterFocus.test.ts` checks that every released character has shares.

## Stat goals (Optimizer default targets)

`data/game/stat-goals.json` lists character-screen goals that a guide states in words, for example "aim for 350 DEF or higher on your character screen". They are curated by hand: each entry has the character, the stat (`atk`, `def`, `hp`, `critRate`, `critDmg`), the minimum, `default` (`on` when the guide says to aim for it, `off` when it depends on the build or role) and the guide's sentence as `quote`. The loader rejects unknown characters and sources. When a guide changes or a new character's guide names a goal, edit the entry and keep the quote.

## Game Reader screen layout

The screen scan knows where things are on the Storage → Memory Fragments pop-up from `STORAGE_LAYOUT` in `src/domain/ocr/fragmentScreen.ts`. It is measured on a 2560x1440 screenshot and scaled to other 16:9 sizes. If a game update moves the pop-up:

1. Take a screenshot of the pop-up at 2560x1440 (Fullscreen Borderless).
2. Update the rectangles and points: title, level, the five stat rows (label, wide value, tight value), the slot badge, the rarity badge probe, the light panel probes, and the › arrow (click point, three stroke points and one point inside the chevron).
3. Run the opt-in screenshot test with your screenshots (see DEVELOPMENT.md → Testing) and add the new screenshot's expected piece to `EXPECTED` in `tests/domain/ocr-screenshots.test.ts`.

Stat names are matched to the game's wording in `STAT_LABELS` (same file); add a line there if the game renames a stat. Set names come from `sets.json` (name and aliases).

## Patch-day checklist

The app's version is **`<major>.<minor>.<patch>`**, starting at **1.0.0** (Release 1.0 Dahlia). A release is named after the banner character of the game version it was made for; later 1.0.x releases are fixes and new features raise the middle number. Test builds are betas, `<next release>-beta.<YYMMDDHHMM>`, made with `npm run version:bump`; `npm run release:prepare` makes a release. `tests/domain/version.test.ts` fails when the version files disagree.

**What the owner provides** (all go next to `app\`, never into it):

- [ ] A fresh **rip** of the updated game: CZN Ripper, JSON conversion on, into `..\tools\CZN Ripper\SSRA Rip <date>`.
- [ ] Optional, for a **new character**: the community guide pages saved as web pages, and screenshots of the spreadsheet tabs, in `..\reference\`, if you want community team alternatives for it. The game's own data does not need them.
- [ ] Optional: a fresh **Vribbels** export (`..\my-data\vribbels-exports\`) when Stats Priority for a new character is wanted; a screenshot in `..\my-data\screenshots\` if a game screen the Game Reader uses has changed.

**Then:**

- [ ] **Patch number:** `data/game/meta.json` -> `gamePatch`, `gameState`, `dataVersion`, `compiledOn`; the app version with `npm run version:bump` (test build) or `npm run release:prepare` (release).
- [ ] **`Update Game Data.bat`**: tables, art, check against the game, roster check (above). Read its "new in the game" list.
- [ ] **New character(s):** game id in `CHARACTER_GAME_IDS` (build_assets_manifest.py); the roster facts and base stats through `build_game_data.py` (base stats are checked against the game by step 3); the game's recommended build, cards and play data arrive with the importers above; add a play style in `play-styles.json` when the character has more than one real way to play; damage and set shares with `extract_vribbels_focus.py` if that source covers them; team role in `data/sources/curated/team-roles.json` and `build_teams.py` for the community alternatives; its face position for the showcase in `FACE_X` (src/ui/showcase.ts). Run `Update Game Data.bat` again for its art (unchanged pictures are skipped, so it is quick). `npm run check:roster` lists what a character still lacks.
- [ ] **New partner(s):** add to `partners.json` (hub-czn converter or by hand) and the partner recommendations; stats and passives then come from the game tables.
- [ ] **New set(s):** add to `sets.json` with modelled effects, a `defaultUptime` and aliases; game id in `SET_GAME_IDS`.
- [ ] **Changed formulas or set rules:** `check_against_rip.py` shows constants that moved; update `formulas.json`.
- [ ] **Changed game screens** (storage pop-up, character Stats tab, fragment list): update the Game Reader layouts.
- [ ] `Run Tests.bat` (and `npm run test:screens`), then `Build App.bat` (`npm run build`); `npm run cleanup` removes old builds.
- [ ] Update [LIMITATIONS.md](LIMITATIONS.md) if a gap was closed or opened.
