<div align="center">

# Ghostly's CZN Optimizer

**A free, fan-made Windows app for Chaos Zero Nightmare players.**
Grade your Memory Fragments, find the best build for every character from what you actually own, compare relics with your character's own cards, and plan teams.

**No install needed? Use it in your browser: [cznoptimizer.github.io](https://cznoptimizer.github.io)** - same optimizer, your data stays in your browser. The Windows app adds Account Sync, Game Reader and in-game equipping.

[![Latest release](https://img.shields.io/github/v/release/GhostlyII/Ghostly-s-CZN-Optimizer?label=release)](../../releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-lightgrey)
![Price: free](https://img.shields.io/badge/price-free-brightgreen)

[**Download**](../../releases) · [**Use it in your browser**](https://cznoptimizer.github.io) · [User guide](docs/USER_GUIDE.md) · [Limitations](docs/LIMITATIONS.md) · [Changelog](docs/CHANGELOG.md) · [Report a bug](../../issues) · [Support on Ko-fi](https://ko-fi.com/O6R62BJC3E)

![Dashboard](docs/screenshots/dashboard.png)

</div>

> [!IMPORTANT]
> **This app is free, and it always will be.** If anyone asked you to pay to download or use it, **you are being scammed**: do not pay, and please report them. The **only official sources** are this page: <https://github.com/GhostlyII/Ghostly-s-CZN-Optimizer>, and the website: <https://cznoptimizer.github.io>. Copies on other sites, videos or Discord servers are not made or checked by me, and may contain anything.

> [!NOTE]
> **Unofficial fan project.** Not affiliated with, endorsed by or sponsored by Smilegate, the developers or publishers of Chaos Zero Nightmare. *Chaos Zero Nightmare*, its characters, names, artwork and game data are trademarks and/or copyright of their respective owners. Read the [disclaimer](DISCLAIMER.md) before using the optional in-game helpers.

<sub>Screenshots show the app's built-in **sample inventory** (randomly generated fragments), not a real account. The game's artwork is blurred.</sub>

---

## Contents

- [Highlights](#highlights)
- [Feature tour](#feature-tour)
- [Getting started](#getting-started)
- [How the numbers work](#how-the-numbers-work)
- [Optional in-game helpers](#optional-in-game-helpers)
- [Privacy and your data](#privacy-and-your-data)
- [Limitations](#limitations)
- [Questions](#questions)
- [Check your download](#check-your-download)
- [Support the project](#support-the-project)
- [Reporting scams and copies](#reporting-scams-and-copies)
- [Transparency](#transparency) · [Building](#building) · [Issues and suggestions](#issues-and-suggestions) · [License and credits](#license-and-credits)

## Highlights

| | |
| --- | --- |
| **Every fragment graded** | Each Memory Fragment is graded for the characters who can use it, with roll quality and its potential. |
| **Proven best builds** | The Optimizer searches every combination of your pieces and tells you when a result is proven best for your settings. |
| **Potential 7 goals from the game** | Every character's stat goals come from the game's own Potential 7 numbers: the threshold is what an **A** build needs, the point where the bonus is full is what **S** needs. |
| **Save Data relics count** | The game adds your Save Data's relics before combat without showing them on the character screen. The app includes them in stats and goals. |
| **Relics with your own cards** | Compare up to four relics for a character, estimated with that character's actual cards, with a "Show the math" view. |
| **Free and local** | No account, no server, no telemetry, no paid features. Your data stays on your PC. |

## Feature tour

### Dashboard
Your best-built characters, how many pieces are worth upgrading or discarding, which characters are below their recommended build, and the newest Chaos world, all in one place. *(Screenshot at the top.)*

### Inventory and Fragment Analysis
Every Memory Fragment with its set, main stat, sub-stats, rolls, roll quality and grade. Filter by slot, set, rarity or stat, search, sort, group, tag, lock and multi-select; switch between **Grid** and **Table**. The **Fragment Analysis** tab sorts your pieces into *Keep*, *Enhance*, *Spare* and *Discard*, so you know what to level and what to clear out of storage.

![Inventory](docs/screenshots/inventory.png)

![Fragment Analysis](docs/screenshots/fragment-analysis.png)

### Characters
Each character's page shows the equipped pieces with a grade for each, the real stats in three columns (**Game screen**, **Before combat** and **In combat**, plus *Fully buffed* with every combat-only bonus on), the build score and rank, what the next rank needs, the partner, the Save Data relics, and tabs for **Cards** (every card from the game data, with epiphanies), **Recommendations** and **Saved builds**. Click any stat to see exactly how it was calculated.

![Character page](docs/screenshots/character.png)

### Save Data relics
The game adds a Save Data's relics before combat, but the character screen does not show them. With sync, the app reads your Save Data (relics with stars, score, favourite mark and lock) and counts the one you pick, by default your highest-favourite save. Without sync, enter your relics by hand in the Optimizer.

![Save Data relics](docs/screenshots/save-data.png)

### Optimizer
Pick a character and press **Optimize**. It finds the strongest build from the pieces you own, using the guides' recommended sets and main stats, damage or support goals, your stat goals and your rules (locked pieces, reserved pieces, who may give up their gear). Results show what changes, the stats, the grade and which goals are met, and can be equipped in the app or in the game. **Optimize roster** gears your whole roster at once in your priority order without using a piece twice; **Compare** puts builds side by side.

![Optimizer](docs/screenshots/optimizer.png)

### Relics
Every relic in the game data, organized by **Chaos world** (*General* pieces, which can drop in any world, show under every world; **Sortie** and **Joint Operation** have their own tabs) and marked *New to Chaos* for the newest world. **Suggested relics** pick one relic per slot for each character from the chosen world: damage dealers by the damage a relic adds on their own cards (always-on effects before conditional ones), supports by team value. Select up to four relics of one slot to compare them for one character: the estimate uses that character's own cards and shows damage, Shield, Heal, status effects and triggered effects, with an optional enemy level and a **Show the math** row.

![Relics](docs/screenshots/relics.png)

![Relic comparison](docs/screenshots/relic-compare.png)

### Partners
Your partner collection, every partner's passive and Ego skill, and a picker that scores each partner with the character's current build.

![Partner picker](docs/screenshots/partner-gallery.png)

### Teams
Recommended teams for the characters you own: per boss and enemy weakness for Chaos, or planned across bosses for **Full-Scale Offensive** and **The Great Rift**. The game's recommended boss teams come first, then credited community teams as alternatives, then teams built from roles.

![Teams](docs/screenshots/team-optimizer.png)

### Showcase
A shareable picture of a character's build, stats and grade, with the character's art, the equipped pieces, their roll quality and the set bonuses.

### And more
- **Keep upgrading?** an optional overlay on the game's Upgrade pop-up: the piece's grade, whether it is still worth upgrading, and the range each sub-stat line could roll next. It only reads the screen.
- **First-run tutorial** that walks new players through the app (restart it any time from Quick Search or Settings).
- **Quick Search** (`Ctrl+K`) for any page, character, action or setting; rebindable keyboard shortcuts.
- **Undo / Redo** for inventory and equipment changes, automatic daily backups, full backups and restore.
- **Profiles** for several game accounts, each with its own inventory, builds and settings.
- **Import / export**: hub-czn and Vribbels files, CSV, full backups and an "Export for a friend" file.
- **Game data → Formulas**: every number the app uses, where it came from and the damage model.
- Dark and light themes, accent colours, zoom, and a **Feedback** button in the sidebar.

![First-run tutorial](docs/screenshots/tutorial.png)

## Getting started

1. **Download** `Ghostlys-CZN-Optimizer-<version>.exe` from the [Releases](../../releases) page. **Only download from there.**
2. **Put it in a normal folder**, for example `Documents\Ghostlys CZN Optimizer`, and double-click it. There is nothing to install.
3. **Follow the short tutorial** that opens on the first start, or skip it (it is in Quick Search and Settings later).
4. **Get your fragments in** (Import / Export):
   - **Sync from game** reads your fragments, characters, partners and Save Data through a local proxy (optional helper, see below);
   - **Game Reader** reads fragments from the game screen (optional helper);
   - or **import a file** from hub-czn, Vribbels' optimizer or a CSV. No helper needed.
   - Just want to look around? **Load sample inventory** on the Dashboard fills the app with fake pieces.
5. **Open the Optimizer**, pick a character and press **Optimize**.

**Requirements:** 64-bit Windows 10 or 11 with Microsoft Edge WebView2 (most PCs have it; the app links to Microsoft's download if not). The app is in English, and the download is about 45 MB. Your data is kept in a `CZN-Optimizer-Data` folder next to the exe (if that location cannot be written, the app falls back to its AppData folder, and Settings shows where). Keep the exe and the data folder together when you move them.

**About the Windows warning.** The exe is not code-signed (signing certificates cost money every year), so Windows SmartScreen may say *"Windows protected your PC"*: click **More info → Run anyway**. Some antivirus programs are also wary of new, unsigned programs. That is one more reason to download only from this page and to [check the file](#check-your-download).

**Versions.** Releases are named after the banner character of the game version they were made for, starting with **Release 1.0 Dahlia**. Later 1.0.x releases are bug fixes; new features raise the middle number. What changed is in the [changelog](docs/CHANGELOG.md), and the app shows it after an update.

**Updating.** Close the app and make a full backup first (Import / Export). Then replace the exe with the new version **in the same folder** and keep your data folder. The first start of a new version shows what changed. Do not run two different versions against the same data folder at the same time.

**Uninstalling.** There is no installer. Close the app, then delete the exe and its `CZN-Optimizer-Data` folder (and the `CZN-Optimizer-Snapshots` folder, if you used Sync). **If you used Sync from game, do this first:** use *Stop / repair routing* and the *Remove this app's certificate* button, so no certificate or routing entry stays on your PC. The [user guide](docs/USER_GUIDE.md) has the step-by-step removal.

## How the numbers work

- **Where data comes from.** The game's own files first (characters, cards, relics, Potential, sets, formulas, recommended builds and boss teams). Community guides are optional links and alternative teams, credited with links and off by default. **Game data** in the app shows each value's source and confidence.
- **Stats.** The app uses the game's stat formula, checked against the in-game Stats tab, and shows three layers: the **Game screen** (what the character screen shows), **Before combat** (plus the Save Data relics) and **In combat** (plus partner % passives and your manual bonuses).
- **Builds and scores.** A character's Recommended build is the game's own recommendation (sets, main stats, useful sub-stats); the app's damage, Shield and Heal math decides what each stat is worth. DPS and offensive builds are scored by the character's kit damage (a typical mix of direct, Extra Attack and DoT damage); Support builds by the build's stat priorities. Characters with more than one real way to play have a **Play style**. You can change the basis and the weights.
- **Grades.** Every piece is graded for the character, and a build's rank compares it with that character's standard recommended build.
- **Stat goals (A and S).** Each character's goals come from the game's Potential 7 numbers and are checked **before combat**. Missing the threshold holds the grade below A; missing the upper limit holds it below S. Upper limits only rank builds: the Optimizer still looks for the most damage.
- **Proven results.** When a search finishes, the app says whether the result is **proven optimal** for your settings or the best found within a time or candidate limit.

## Optional in-game helpers

*Game Reader* (reads fragments from the screen and includes the *Checker* tab), *Equip for me*, *Mark in game*, *Keep upgrading?* (reads the Upgrade pop-up) and *Sync from game*. Each one stays off until you agree to its risk warning once, and Settings lets you withdraw that.

> [!WARNING]
> The helpers read or interact with the game, and **STOVE's Terms of Service and Operational Policy prohibit programs it has not authorized.** Using them is your own risk. Read the [disclaimer](DISCLAIMER.md) and [SECURITY.md](docs/SECURITY.md). The inventory, optimizer, relics, teams and file import work without any of them and never touch the game.

## Privacy and your data

- **No telemetry, no account, no server.** Optimization and OCR run on your PC. See [PRIVACY.md](PRIVACY.md).
- **Your data** lives in `CZN-Optimizer-Data` next to the exe (with an AppData fallback) and never leaves your PC unless you export it. Account files, backups, sync snapshots and screenshots can contain your game account and region identifiers: treat them as private.
- **Internet use:** a once-a-day check for a newer version of the app (you can turn it off in Settings). Everything else happens only when you ask: external links open in your browser, and installing the optional sync component downloads pinned files from python.org and PyPI.
- **Backups:** automatic daily backups when your data changed, plus full backups you can keep somewhere else.

## Limitations

The app is a careful model of the game, not a combat simulator. The full list is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md); the main points:

- **Game data is a snapshot.** Each version bundles the game data of one game version; after a game update, new characters, partners or relics appear once the app is updated.
- **Scores are estimates for a typical deck.** Damage mix, set and partner uptimes and effect overlap are estimates you can adjust; full rotations, every card, AP costs, enemy defense and team interactions are not simulated. Support scores are guide-priority matches, not damage predictions.
- **The reference damage** is one basic 100% hit before enemy mitigation. Relics compare can add an enemy level as a close guide.
- **Relics compare** counts a relic's conditions as met unless the character's own cards can never trigger them; effects that change size during a fight are named but not counted as flat numbers. The estimate is display only. How the game combines several Damage Amount sources has not been tested in game.
- **Save Data relics** count their flat stat and their stat effects without a condition; effects that need a turn, a trigger, stacks or certain cards are left out.
- **Proof depends on settings.** "Proven optimal" holds for the chosen goal, rules and inventory; a time limit or candidate cap gives the best found so far.
- **Scans and imports can be partial.** Review flagged values, and keep a backup before applying big changes.
- **Windows only**, English game text for OCR; other languages, layouts or scaling can affect reading.

## Questions

**Is it really free?** Yes. No paid features, no accounts, no subscriptions. Donations are optional and unlock nothing.

**Does it need the internet?** Not to optimize, grade, compare or import. Only things you ask for use it (links, installing the sync component), plus a once-a-day check for a newer version of the app that you can turn off in Settings.

**Will it get me banned?** The inventory, optimizer and file import never touch the game. The optional helpers are against STOVE's terms; they are off until you accept the risk, and you can leave them off.

**Does it work on Mac, Linux or phones?** No, it is a Windows desktop app.

**My stats look different from the game.** Check the character's level, Promotion, Ego, Potential, Affinity and partner on its page; the stat breakdown (click a stat) shows every part. "Before combat" includes Save Data relics, which the character screen does not show.

**A new character is missing.** The app bundles game data per game version; it appears after the next app update.

**The numbers still look wrong.** Open **Game data** to see where each value comes from, read the [limitations](docs/LIMITATIONS.md), and please [open an issue](../../issues).

## Check your download

Each release lists the exe's **SHA-256** checksum (also in the `.sha256` file next to it). To check that your copy is the real one, run this in PowerShell in the download folder and compare the result with the release page:

```powershell
Get-FileHash .\Ghostlys-CZN-Optimizer-<version>.exe -Algorithm SHA256
```

If the two do not match, delete the file and download it again from the [Releases](../../releases) page.

## Support the project

The app stays free for everyone. If you would like to say thanks, you can **[support me on Ko-fi](https://ko-fi.com/O6R62BJC3E)**. It is entirely optional, it is a thank-you rather than a purchase, and it does not unlock or change anything in the app. Bug reports, ideas and sharing the official link help just as much.

## Reporting scams and copies

- If you see this app sold, paywalled, or bundled with a "license key", please report it to the site or platform hosting it, and tell me with an [issue](../../issues).
- The name **Ghostly's CZN Optimizer** and its logo identify the official release. Please do not use them for forks or re-uploads, and never present a copy as the official app or as a paid product.

## Transparency

- **What is public here:** all of the app's own source code, its tests, the tools that turn the game's files into the app's data, and the documentation.
- **What is not:** the game's artwork and data files, and the community-guide data the recommendations are built from. Those belong to their owners, so they are not published as files here; they are only bundled inside the released exe. The screenshots in this README show the app with the game's artwork blurred.
- **Because of that, this source does not build on its own.** The released exe is built from exactly this code plus those inputs; [docs/BUILD_INPUTS.md](docs/BUILD_INPUTS.md) lists them and what the build checks.
- **What the app does on your PC:** see [PRIVACY.md](PRIVACY.md) and [docs/SECURITY.md](docs/SECURITY.md) (helper boundaries).

## Building

For people who have the separate inputs above: Node.js and the Windows Rust/Tauri prerequisites, then `npm ci`, `npm run typecheck`, `npm test` and `npm run build` (or double-click `Build App.bat`): the exe appears in `release-tauri\<version>\`. `node scripts/check-build-inputs.mjs` lists anything missing. Details: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Issues and suggestions

Bug reports and ideas are welcome in [Issues](../../issues), or use the **Feedback** button in the app's sidebar. For a bug, the app's **Copy diagnostic info** button (Settings) and the crash report it saves next to the exe help a lot; check them for anything personal before posting. See [CONTRIBUTING.md](CONTRIBUTING.md).

If you are a rights holder and want something changed or removed, please open an issue and it will be handled promptly.

## License and credits

The app's own code is released under the [MIT license](LICENSE). Third-party code, data sources and credits (hub-czn, Vribbels CZN Optimizer, Tesseract, mitmproxy, Prydwen, Sproot and others) are listed in [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md). Thanks to everyone who tested the app and sent feedback.
