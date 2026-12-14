# Privacy and security

Implementation overview for Release 1.0. The boundaries below were last reviewed in full on 2026-10-26, and the Keep upgrading? overlay described under the helpers was added after that review. This describes boundaries and remaining risks; it is not a security certification. See [privacy](../PRIVACY.md) and the [disclaimer](../DISCLAIMER.md).

## Storage and sharing

The portable Tauri app normally keeps `CZN-Optimizer-Data` beside the EXE, falling back to its AppData directory when needed. Profiles have separate inventory, progression, builds, priorities, optimizer settings and backups. Appearance, helper consents and game-data edits are shared. Settings shows the actual data location.

Account files and snapshots may include game account identifiers and item IDs. Logs can include error context and game screenshots; crash reports (`CZN-Optimizer-Crash-Reports` beside the data folder) include error details and recently pressed button names, never typed text or account data. None is automatically sent to a developer service. Share only files you have reviewed and redacted. Keep an off-PC full backup; automatic backups on the same drive do not protect against drive failure.

## Optional helpers

**Keep upgrading?** shows a small always-on-top window over the game. It only reads the screen (local capture and bundled OCR) and never sends input to the game: clicks pass straight through it. It works only with the Chaos Zero Nightmare window, never the STOVE launcher or another program, and hides while the game is not in front.

Each helper requires its first-use risk consent; it can be withdrawn in Settings. Screen reading uses local capture and bundled English OCR. Automatic reading, checking and equipping can send game input, with foreground/bounds/user-interruption safeguards. They do not read game process memory or edit game client files. They remain subject to game rules and account risk.

Sync is different: it reads supported game responses through a loopback proxy, temporarily redirects the chosen server and uses its own CA. The optional engine is downloaded from python.org and PyPI, with pinned SHA-256 verification. It excludes WinDivert. Source and license material stays with the extracted Python/wheel component. Do not share CA private keys.

Stop/repair routing and normal close restore this app's routing; a watchdog provides crash recovery. After an unexpected exit, reopen as administrator and use Stop/repair routing if necessary. Remove the app's exact certificate separately through its disclaimer/removal controls; other tools' certificates are not its cleanup target. These safeguards do not guarantee compatibility with future game or Windows updates.

## Desktop boundary and distribution

The frontend uses Tauri's bridge and a restrictive content security policy. Native operations validate supported requests; only allowed external URLs open. User-selected exports and pictures are written where requested. Elevated operations are limited to helpers that need them; manual optimization does not require administrator rights.

The single EXE is unsigned. Verify its published SHA-256 and obtain it from the intended release location. Do not disable antivirus to bypass an unexplained detection. A checksum verifies correspondence with the published file, not the absence of vulnerabilities.

## Verification limits

Unit/integration checks and dependency audits are evidence for specific code and versions. They are not a penetration test or a guarantee of no vulnerabilities. The 2026-10-26 npm audit identified a fixable undici advisory under jsdom, a development/test dependency; that finding did not demonstrate an exposed EXE feature. Rust, Python and all shipped components require their own current checks before release.
