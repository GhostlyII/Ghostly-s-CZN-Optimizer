# Setup and troubleshooting

## Run the portable app

Use Windows 10 or 11 x64 with Microsoft Edge WebView2. The current distribution is one Tauri EXE, not an installer or a 7-Zip self-extractor. Download the release EXE, put it in a writable folder, verify its published SHA-256, and launch it. If WebView2 is missing, follow the app's Microsoft download link. No game login is needed for manual inventory, imports or optimization.

The app is unsigned, so SmartScreen may warn. Confirm the source and checksum before choosing whether to run it. Disk requirements depend on imported data, pictures, WebView2 storage, backups and whether you install the optional sync engine; the EXE size alone is not the full disk footprint.

## Data, profiles and updates

`CZN-Optimizer-Data` normally sits beside the EXE. If that location is not writable, the app falls back to its AppData directory. Settings shows the actual location. Synced snapshots normally use the neighboring `CZN-Optimizer-Snapshots` folder. Keep the EXE, data and any wanted snapshots together when moving the portable copy.

Use Profiles for different game accounts. Main can be renamed but not deleted; deleting another profile requires its typed name and a backup. Account data and priorities are per profile. Appearance, helper consent and game-data edits are shared.

Before updating, close the app and make an Import / Export full backup. Replace the EXE with the new version in the same folder; retain the data folder. The first start of a new version shows what changed (also under Changelog in the sidebar). Do not run different versions simultaneously against one data folder. To remove the app, first stop sync/repair routing and remove its certificate if used; close it, then remove its EXE and any data you deliberately want to discard. Keep backups you still need.

## Recovery and resetting builds

Settings provides daily (only when the data changed since the newest backup), safety and manual backups. Import / Export can save a full backup off the PC. Restore first on a disposable profile if unsure. A partial sync response is not proof that missing inventory was deleted.

Reset all builds on Characters or Optimizer clears every fragment/partner assignment and saved build preset in the current profile. Imported pieces, partner cards, roster, priority order, locks and character progression stay. Four confirmations and a successful safety backup are required. Ctrl+Z restores fragment assignments only; restore the safety backup to recover partner assignments and saved presets too. This action does not change equipment in the game.

## Helpers and troubleshooting

Read the first-use warning for each optional helper. For sync, install its pinned component, review the certificate/routing disclosure, and follow the in-app steps. Use Stop/repair routing after an interrupted sync; remove its certificate through the separate removal control when no longer wanted.

If something fails, note the version and steps, then review Copy diagnostic info in Settings before sharing it. Back up before moving or deleting folders. See [USER_GUIDE.md](USER_GUIDE.md), [LIMITATIONS.md](LIMITATIONS.md), [SECURITY.md](SECURITY.md) and [BUILD_INPUTS.md](BUILD_INPUTS.md) for details.
