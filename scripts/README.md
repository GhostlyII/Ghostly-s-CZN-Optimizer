# scripts

- `data-extraction/`: the game-data pipeline. Reads a rip of the game (`tools/CZN Ripper/Rip Game Data.bat`) and the community guides, and writes `data/game/*.json` and `public/game/` art. Run all of it with `Update Game Data.bat`; the steps are in `docs/DATA_MAINTENANCE.md`.
- `patch-update.mjs` (+ `patch-update-lib.mjs`): what `Update Game Data.bat` runs. The four rip importers (`import_relics.py`, `import_relic_icons.py`, `import_bosses.py`, `import_character_play.py`) preview by default (`--dry-run` / `--out <dir>` diff); `--apply` writes them. See `docs/DATA_MAINTENANCE.md`. Their fixture tests: `scripts/tests/laneD-importers.test.mjs` (run by `npm run test:workflow`).
- `check_roster.py`: what a new character still lacks (guides, art, version).
- `package-tauri-single.mjs`: copies the built exe to `release-tauri/<version>/` (`npm run build`).
- `stage-tauri-ocr.mjs`: stages the OCR engine and model into the build (runs before every build).
- `make-icon.mjs`: draws the app icon (`build/icon.*`) from code.
- `tauri-*-check.mjs`, `test-tauri-dialog.ps1`, `check-account-sync*.mjs`: automated desktop checks of a built exe on a throwaway data folder (they open the app and test windows on screen).
- `scan-spike/`: screenshot-OCR test runners and the test window used by the scanner tests.
