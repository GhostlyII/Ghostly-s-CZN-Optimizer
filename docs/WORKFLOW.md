# Builds, test launching and cleanup

Work in the private app repository. Keep game inputs, source and reference files, real accounts and test evidence there; publish only a separate sanitized export, made with a private tool that is not part of the public copy (build inputs: [BUILD_INPUTS.md](BUILD_INPUTS.md)). The project keeps `app/`, `tools/`, `reference/`, `my-data/` and `public-release/` separate.

## Builds

For each internal test build:

1. `npm run version:bump`: makes the next beta version, `<next release>-beta.<YYMMDDHHMM>`, in `package.json`, `package-lock.json`, `tauri.conf.json`, `Cargo.toml` and `Cargo.lock` (`-- <x.y.z>` sets one).
2. Add a `## <version> - <date>` section with user-facing `- ` lines to `docs/CHANGELOG.md`. The app shows it once after an update and from the sidebar. Entries numbered above the running version are never shown.
3. `npm test`, then commit, then `npm run build` (or `Build App.bat`). That makes a test executable.

`npm run build:release` makes a public-mode executable and is used only when release preparation is authorized. Packaging verifies checksums and writes `release-tauri/latest-build.json` with the current and previous successful artifacts and their channels. Build order, not numeric version order, decides which build is current. Rebuilding the same version keeps the distinct previous version.

Local builds (`npm run build`) keep the development-only sync diagnostics and Merit Ranking capture; they stay inert without their flag files. These executables are for the owner only and never go to testers. `npm run build:release` strips them, and betas or releases for anyone else are built only from the reviewed public export, which strips development code and refuses leftovers.

## Test launching

Use the desktop `Test CZN Optimizer.bat`, backed by `scripts/launch-test.ps1`; its versioned template is `scripts/Test CZN Optimizer.bat`. It checks the recorded binary before staging a copy into the separate Test folder. Do not launch from release output folders: the portable app can create account data beside its executable. Resolve the selection without copying data or launching with:

```powershell
powershell -NoProfile -File scripts/launch-test.ps1 -ResolveOnly
```

## Cleanup

After packaging, artifact retention keeps the explicitly recorded current and previous successful builds. It deletes only known top-level obsolete product executables and checksums, and removes only directories that are actually empty. Nested account folders and other files are preserved. Cleanup is deferred while app or compiler processes are running or verification fails; the new verified build stays available if retention is deferred.

```powershell
npm run cleanup                         # preview old artifacts and the debug incremental cache
npm run cleanup -- --artifacts-only      # preview routine artifact retention only
npm run cleanup -- --apply               # apply the displayed classes after fresh checks
```

Review the preview before applying. The command requires verified current and previous records, rejects linked or escaped paths and refuses active app/compiler processes. Working dependencies, release and dependency caches, accounts, reference inputs and evidence are kept. Deletion ledgers live in the project's private `my-data/cleanup-ledger/`. Full Rust-cache cleaning is a separate maintenance choice with longer rebuilds afterward.

Run `npm run test:workflow` for temporary-fixture tests of retention, launcher selection, protected data, path and link refusal and release metadata. These tests do not start the app or change live account data. A tooling-only change does not need a new executable.
