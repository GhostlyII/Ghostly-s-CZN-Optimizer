# Development guide

## Current stack

The desktop shell is Tauri 2/Rust (`src-tauri/`) with the native capture crate in `src-scan/capture/`. The renderer uses React, TypeScript, Vite, Zustand, Zod, Lucide and TanStack Virtual. OCR uses bundled Tesseract/English assets. The app ships as one portable executable; it has no installer.

## Prerequisites and inputs

Use a Node.js version supported by the locked packages, Windows x64 Rust/MSVC build prerequisites, and WebView2. `npm ci` restores `package-lock.json`; Cargo uses its committed lockfile. Some package manifests use compatible ranges; the lockfiles define the reproducible resolved versions.

The public source omits required game JSON, artwork and the sync dictionary. It cannot build as-is. Read [BUILD_INPUTS.md](BUILD_INPUTS.md) for required paths and the input preflight. Do not publish excluded material or private repository history.

## Commands

| Command | Purpose |
| --- | --- |
| `npm ci` | Restore the locked JavaScript dependencies |
| `npm run typecheck` | Check renderer/domain TypeScript |
| `npm test` | Regular unit, integration and UI tests; opt-in suites remain skipped |
| `npm run test:workflow` | Temporary-fixture tests of the scripts (retention, launcher selection, importers, release metadata) |
| `npm run test:perf` | Opt-in synthetic optimizer benchmarks |
| `npm run test:screens` | OCR fixture checks; requires separately supplied screenshots |
| `node scripts/check-start.mjs` | Headless Edge startup/error check on an isolated browser store |
| `npm run build:renderer` | Check required inputs and build the Vite renderer |
| `npm run build` | Input, type and start checks, then the Tauri single-EXE build and packaging |
| `npm run build:release` | Same build with development defaults disabled |
| `npm run version:bump` | Next beta version (`<release>-beta.<YYMMDDHHMM>`) in every version file |
| `npm run release:prepare` | Prepare a release version (a deliberate step, separate from test builds) |
| `npm run check:roster` | List what each character still lacks (data, art, version) |
| `npm run cleanup` | Preview old build artifacts and caches; `-- --apply` removes them |
| `node scripts/stage-licenses.mjs` | Regenerate full dependency notices from locked dependencies |

Output: `release-tauri/<version>/Ghostlys-CZN-Optimizer-<version>.exe` and its checksum. Builds do not publish themselves.

## Layout and release checks

`src/domain/` holds calculation, inventory, import, relic and optimizer logic; `src/state/` holds account/UI state; `src/persistence/` defines schemas/adapters; `src/ui/` contains pages/components; `src-tauri/src/` owns desktop storage/profiles, native operations and lifecycle; `account-sync/` contains the optional local proxy adapter and pinned engine manifest.

Packaging stages OCR and complete notices. User docs and licenses are embedded in the executable (see `src-tauri/build.rs`); development notes stay in source. Preserve exact dependency notices, including MPL source links, when distributing binaries or the optional engine. See [licenses/README.md](licenses/README.md).

Before a release: validate data/schema consistency, run the tests, check current dependency advisories, verify production defaults and the packaged artifact, then test fresh-profile import, profile switching/restart and backup/restore using disposable data. Record actual results and untested limits. Never launch live game helpers or modify real accounts merely to run a packaging check.

The app's own workflow (test builds, launching, cleanup) is in [WORKFLOW.md](WORKFLOW.md); updating the game data after a patch is in [DATA_MAINTENANCE.md](DATA_MAINTENANCE.md).
