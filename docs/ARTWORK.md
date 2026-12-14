# Artwork provenance history

The counts and pipeline details below describe the earlier October 2026 asset import, not current coverage. For the current version, use Game data in the app, `data/game/assets.json` and `npm run check:roster`. These historical source paths are not additional build prerequisites; see BUILD_INPUTS.md for current requirements.

All images are game-client art; the artwork belongs to the game's owners (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). They come from two places:

- **The project owner's files in `assets/`** (added 2026-10-13), named the way the game names them:
  - `assets/characters/face_character_sd_<game id>.png`: 104 × 104 px portraits of characters and partners. Files ending in `_01` are costume variants (for example `30115_01` is Arabella in her costume); the app does not use them yet.
  - `assets/memory_fragments/item_piece_set_<set id>_<slot>.png`: 184 × 184 px piece images, slot 1–6 = I–VI.
- **[hub-czn](https://github.com/sostenesfreitas/hub-czn)** (MIT licence; extracted from the game client by its author, retrieved 2026-10-12): attribute icons, and the piece images (identical to the owner's files for the 18 sets both have).

Each set's icon is the game's own **set emblem** (`icon_piece_set_<id>` from the rip; the owner's choice, 2026-10-18), replacing the slot I piece used since 1.2.

The app uses the files in `public/game/`, which the build copies into the app:

1. `scripts/data-extraction/import_owner_assets.py` (portraits, pieces, attribute, class and rank icons) and `import_wide_portraits.ps1` (wide portraits scaled to 480 px wide, partner banners) copy the owner's files into `public/game/` under the app's names (`faces/<game id>.png`, `pieces/set<id>-slot<n>.png`). It only copies ids the app knows. Any older file it replaces with different content is first copied to `assets/_replaced/` (the 72 px hub-czn portraits replaced on 2026-10-13 were deleted afterwards at the owner's request; they are still in the hub-czn repository).
2. `scripts/data-extraction/import_showcase_art.py` makes the build-showcase art, `full/<game id>.webp`: each character's class-art close-up, `..\game-art\character\portrait_character_class_<game id>_crop_02.png`, scaled to 560 px high. The CZN Ripper left most of these in the game's own texture format (`SCT2`: a 72-byte header, then ASTC 4x4 blocks, LZ4-compressed when the header flag's top bit is set) under a `.png` name; the script decodes them (needs `py -m pip install Pillow texture2ddecoder`).
3. `scripts/data-extraction/optimize_art.py` converts `faces`, `wide`, `banners` and `pieces` from PNG to WebP with transparency and deletes the PNGs (2026-10-16: 19.8 MB → 3.3 MB). The small icons (attributes, classes, ranks) stay PNG.
4. `scripts/data-extraction/build_assets_manifest.py` writes `data/game/assets.json`, the one data file with every image reference, preferring `.webp` over `.png`. It only references files that exist. Anything missing falls back to a coloured monogram, so the app never shows a broken or wrong picture.

## Integrated

| Category | Count | Size | Source | Used in |
| --- | --- | --- | --- | --- |
| Character portraits | 38 of 38 | 104 × 104 px | owner | Roster, character page, optimizer, teams, inventory "equipped by", compare, showcase PNG |
| Partner portraits | 47 of 48 | 104 × 104 px | owner | Current equipped partner, partner gallery, Partners page, recommendations, optimizer results, compare, showcase PNG |
| Memory Fragment piece images | 20 of 20 sets × 6 slots | 184 × 184 px | owner (and hub-czn, identical) | Inventory cards, equipped slots, slot picker, optimizer results, compare, showcase PNG |
| Set icons | 20 of 20 sets (the game's set emblems) | 64 × 64 px | owner | Set badges and filters everywhere, showcase PNG |
| Wide portraits | 38 of 38 characters, 47 of 48 partners | 480 × 248 px (scaled from the owner's 604 × 312) | owner | Character cards, Dashboard top builds |
| Partner banners | 47 of 48 partners | 184 × 96 px | owner | Partner corner of the Dashboard top builds |
| Attribute emblems | 5 of 5 | 64 × 64 px | owner | Next to every character and in the filters |
| Class icons | 6 of 6 | 52 × 52 px | owner (the game's "defender" icon is Vanguard) | Next to every character and partner |
| Rank badges | F to SSS | 36–56 × 40 px | owner | Piece ranks and build scores |

The owner confirmed that 30115 is Arabella, the id the app had inferred from a real export. The other inferred ids (30113 Hilde, 30117 Olga, sets 28 Battlefield Evolution and 29 Sanguine Thorn) now show their game art, so a wrong mapping would be visible at a glance.

`assets/characters` also has portraits for game ids **20020, 30092, 30114 and 30116**. According to the owner these are unreleased or work-in-progress characters, so they are not used yet.

## Missing

| Category | Missing | Why |
| --- | --- | --- |
| Partner portrait | **Capri** (game id 20028) | Not in either source; czn.gg has none either. |
| Partners | Partners released after June 2026, except Emilie | Not in the partner data at all; see LIMITATIONS.md. |

What you can do:

- Any character can use your own image instead: Character → Character settings → Portrait. It is stored on your PC only.
- For maintainers: put new files in `assets/` with the game's names and run the scripts above in order, or place a PNG in `public/game/` directly (`faces/<game id>.png`, `pieces/set<id>-slot<n>.png`) and run the manifest script. A new character or set also needs its id in `build_assets_manifest.py`. See DATA_MAINTENANCE.md.

## Quality notes

- Portraits are 104 px chibi "face" icons. The app shows them at icon sizes; the showcase PNG draws them at no more than about twice their size, on an attribute-coloured background.
- hub-czn also has larger "collapse" illustrations for some characters. They show characters in an alternate breakdown state, not their normal look, so they are **not** used as portraits.
- Images keep their proportions and transparency (drawn "contain"-fitted).

## Updating the art

All game art comes from one CZN Ripper extraction of the game: run `Update Game Data.bat` (or `py -I scripts/data-extraction/update_art_from_rip.py . "<rip folder>"`). It replaces the older one-off scripts (import_owner_assets, import_wide_portraits, import_showcase_art, import_standing_art, optimize_art), which were removed on 2026-10-18.
