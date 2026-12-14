# Building the public source

The public export is source code and documentation, **not a self-contained runnable checkout**. Game JSON, artwork, guide transcriptions and the game's compression dictionary are intentionally excluded. Missing files are not replaced by empty tables or a dummy dictionary.

To build, supply compatible inputs separately at their original paths:

- `data/game/*.json`: all JSON imported by `src/domain/gameData/index.ts`, matching `src/domain/gameData/schema.ts` and the current source version.
- `data/game/class-crops.json`: showcase framing boxes, made from the game art by `scripts/data-extraction/locate_class_crops.py`.
- `data/game/character-cards.json`: the game's card numbers for every character, used by the kit-aware relic estimate (`src/domain/relics/kit.ts`). The build check lists it explicitly because it is not imported by the game-data loader.
- `data/game/top-player-usage.json`: counts of teams and relics used by top-ranked players (no names or account ids), used by the relic suggestions as a tie-break. An empty file with the same schema is enough to build.
- `account-sync/zstd_dictionary.bin`: required by the optional account-sync implementation at compile time.
- `public/game/`: artwork matching the references in `data/game/assets.json`; missing artwork can produce blank images even when the code compiles.

Run `node scripts/check-build-inputs.mjs` to list missing compile-time inputs. Possessing the source does not grant permission to obtain or redistribute third-party material. The public export does not contain a downloader or an alternative source for those inputs.

Once compatible inputs are supplied, install Node.js and the Windows Rust/Tauri prerequisites, run `npm ci`, then `npm run typecheck`, `npm test`, and `npm run build`. `npm run build:release` disables development defaults. The test suite expects the same game-data version as its fixtures.

`scripts/stage-licenses.mjs` collects notices from installed npm packages and locked Cargo crates. If offline Cargo metadata fails, restore the locked dependencies with `cargo fetch --locked --manifest-path src-tauri/Cargo.toml`, then retry. Missing license text stops packaging rather than silently dropping attribution.

