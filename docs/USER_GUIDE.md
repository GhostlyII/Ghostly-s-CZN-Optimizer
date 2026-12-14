# User guide

## Sync from game

A sync also sets each owned character's exact **Affinity** bonus and **Potential** levels. Partners come with their exact level, Promotion and Ego Manifestation.

Import / Export now offers an optional account sync using the local certificate/proxy method used by hub-czn and Vribbels. JSON imports and the screen-based Game Reader remain available.

1. Choose **Install sync component**. The app downloads mitmproxy 12.3.1 from PyPI and the official embeddable Python 3.14 from python.org, checks every file's SHA-256 against a pinned list, and installs them inside the `account-sync/engine-py` folder. Nothing is installed elsewhere on your PC. The download is about 26 MB; the main portable EXE stays small. (Since 2026-10-24 the engine leaves out the WinDivert driver, which Windows Defender flags as "Trojan:Win64/WinDivert" in mitmproxy's own mitmdump.exe. This app never used it. If an older copy shows **Update sync component**, press it.)
2. Open **Disclaimer & certificate removal**. Read the trust/routing explanation, tick consent and choose **Accept and set up this app's certificate**. This creates a separate CA but adds nothing to Windows yet. The certificate is trusted for the current Windows user only while a sync runs (Start sync, in the administrator copy) and is removed when the sync stops or the app closes. It does not reuse or remove an existing Vribbels/hub-czn certificate.
3. Choose **Restart as administrator**, select Global or Asia, and **Start sync before launching the game**. Stop other capture tools first. Wait until inventory and characters arrive; do not switch accounts during capture.
4. Choose **Stop & preview**, confirm the account/region and review the existing import preview. Applying the import makes a safety backup and updates matching game IDs. User notes, tags and profiles follow the existing import rules. Once linked, a different account/region is refused: use a separate profile for another account. Missing entries in partial responses are never treated as deletions.

The local proxy is restricted to loopback and the selected game server. It preserves upstream certificate verification. The app does not issue gameplay commands, request passwords or upload account data. Snapshots omit the login user/authentication payload. This is unofficial software; publisher acceptance and future compatibility are not guaranteed. If an update changes the protocol, retain the last good account and use JSON/OCR while the adapter is updated.

**Stop and recovery:** Stop / repair routing restores only this app's marked hosts block. Normal close or administrator restart stops capture. A separate watchdog restores routing if the app exits unexpectedly, and a Windows Job Object terminates the capture engine if its controller dies. Following a controller/OS crash, restart as administrator and use Stop / repair routing if the game cannot connect. Other capture tools' hosts entries are preserved; an existing redirect or occupied port causes an error.

**Safely remove the certificate:**

1. Stop sync/repair routing and close the game.
2. Open the disclaimer and choose **Remove this app's certificate**. Only the exact fingerprint belonging to this app's CA is removed. If the same CA was manually installed in Local Computer, removal may require administrator permission. Verification happens before known private-key files are deleted; failure keeps them for retry.
3. For manual verification, open `certmgr.msc` (Win+R), navigate to Trusted Root Certification Authorities / Certificates, and compare Details / Thumbprint with the value shown in the app. Remove only that exact matching certificate. If applicable, also inspect `certlm.msc` as administrator for the same fingerprint. Do not remove unrelated roots or certificates merely named mitmproxy.
4. Public certificate files remain as a fingerprint reference; removing a public file alone does not remove Windows trust. Before sharing or deleting private CA files, verify the matching certificate is no longer trusted. Setting up sync again creates a new key/certificate.

Do not share the `account-sync/ca` folder or upload an entire data folder containing its keys while its certificate is trusted. Normal exported JSON account backups contain neither the CA nor its private key. Our CA is independent of the shared `~/.mitmproxy` folder used by other tools.

This guide follows the sidebar from top to bottom. **Alt+1 … Alt+0** and a few letter keys (see *Keyboard shortcuts*) jump to each page, and **Ctrl+K** opens quick search for any page or character. **Always on top** (bottom of the sidebar) keeps the app above other windows, including the game in Fullscreen Borderless, so you can follow a build while equipping it; click it again to turn it off.

Your changes are saved automatically about half a second after each edit. The status bar at the bottom shows *Saved just now*, or an error if saving failed. Nothing about you or your data is ever sent anywhere. The only thing the app looks up online is whether a newer version exists (you can turn that off in Settings → About).

## 1. Dashboard

The Dashboard shows an overview:

- **Best-built characters**: your three best-built characters as tall portraits, with their partner in the bottom corner, Ego level, **build rank** and percentage, for example "S 92% of the standard build" (100% is SS). Empty slots and a missed stat goal are mentioned there too. Click a card to open the character, or **Optimize**.
- **Totals**: fragments, equipped pieces, and **Roster owned** (owned / released characters, with the missing ones named when there are a few).
- **Characters**: everyone you own, have geared or favorited (**Show all** for the whole roster), sorted by **build rank**, **Newest** (release order, from the game's character ids), **recently added** (the date you got the character in game, from a hub-czn import; otherwise when it was first marked owned here) or **level** (from a hub-czn import or the equipment pass).
- **Fragments by set and slot**: one table with a row per set and a column per slot (I–VI), shaded by count, with totals and the count per rarity.
- **Worth investing in**: the best next character for each attribute without an A build, then supports (**Include unowned** adds characters you do not own yet). **Customize** at the top shows, hides and reorders Dashboard sections.
- Notes: sample data, values to check.

**Build rank** uses a grade scale adapted from Fribbels' optimizer. It compares your gear with a generated standard for this character: six +5 Legendary pieces with the chosen build type's recommended sets and main stats, three useful sub-stats and one filler per piece, two average rolls each.

The percentage combines **80% piece ratings and 20% damage or role contribution**. The standard is **100% (SS)**; it is not a measured player average. The chosen build type, Optimizer goal and combat-bonus assumptions affect the score. Different characters and roles have different standards.

| Grade | Minimum percentage |
| --- | --- |
| F / F+ | 40 / 45 (below 40 stays F) |
| D / D+ | 50 / 55 |
| C / C+ | 60 / 65 |
| B / B+ | 70 / 75 |
| A / A+ | 80 / 85 |
| S / S+ | 90 / 95 |
| SS / SS+ | 100 / 106 |
| SSS / SSS+ | 113 / 121 |
| WTF / WTF+ | 130 / 140 |

There are **no minus grades**. Missing an enabled required stat goal caps the grade at **B+**; missing an optional goal caps it at **A+**. Hover a grade for its exact percentage and unmet goals. The Dashboard rounds the displayed percentage down.

**RQ** measures sub-stat roll quality. **Piece grade** describes one fragment; **Fragment Potential** estimates how useful that piece can become for a character after its remaining upgrades. **Build grade** evaluates all equipped pieces together. These are different measures.

On first start, **Load sample inventory** adds 240 generated fragments so you can try every feature. They are marked as sample data. If no characters are marked owned, the sample also marks the roster owned for trying the app. Removing sample fragments leaves roster choices in place. Remove them with **Inventory → Remove sample data**.

## 2. Characters

The roster lists all 41 released characters (Global server, game version of 2026-12-01). Search by name or filter by attribute and class.

Each card shows the Ego level (E1–E6) in the top corner and how many slots are filled (n/6) at the bottom left of the portrait. The name box shows the build rank and percentage on its right. **Clear filters** (after *Favorites*) resets the search and every filter.

**Reset all builds** (Characters or Optimizer) clears every fragment/partner assignment and saved build in the current profile. Imported pieces and partner cards, priority order, locks, roster and progression stay. It changes this app only, not the game. Four confirmations and a successful safety backup are required. Ctrl+Z restores fragment assignments only; restore the safety backup for partner assignments and saved builds too.

Open a character to get four tabs. At the top, next to **Owned**, the **E0–E6** selector sets the character's Ego Manifestation level (a hub-czn import fills it in). The *Character settings* tab lists the six Ego Manifestations with the unlocked ones marked. They mainly unlock card and combat effects; effects outside the supported calculation model are not simulated. Check the character's settings and limitations for what is counted.

**Build & stats**

- **Equipped Memory Fragments:** click a slot (I–VI) to pick a fragment for it. The picker lists only pieces for that slot, best first, with the change in score and stats each one would make. Taking a piece from another character asks first. Each piece shows its roll quality (RQ) and rank; potential is left out here, since a worn piece is already chosen (see *Inventory* for potential).
- **Current equipped partner:** see *Partners* below. **Edit stats** enters the partner card's ATK / DEF / HP and % bonuses as the game shows them; they replace the game data for that copy of the partner everywhere in the app (every character it is equipped on, scores, the optimizer, the showcase). **Use game data** in the same window goes back. A re-import keeps your numbers while the card's level, Promotion and Ego stay the same.
- **Set effects:** active sets with their effects, plus sets you are building towards marked *not active* with how many pieces they still need.
- **Character-screen stats** with a breakdown: click a stat to see its parts (Base, Partner, Fragment main stat % and flat, Fragment sub-stat %, Set effect %, Potential %, Affinity, Final). **Total fragment %** is always listed, even at 0%. These should match the in-game character screen. If they don't, check the character settings.
- **In combat / Fully buffed:** the stats table (also in Optimizer results under *Stats vs. current build*) adds a **Fully buffed** column with every combat-only set and partner Crit bonus at full stacks. Crit Chance stops at 100% (hover for the uncapped value); the header tooltip lists the bonuses, including "+X% damage" effects. It is display only: scores still use the shares set under *Combat-only bonuses*.
- **Build score:** this build's score and build rank under the character's optimizer settings (same Stats Priority as the optimizer), and whether each stat goal is met. *Find better builds* opens the optimizer.
- **Save build** stores the current six pieces under a name (see the **Saved builds** tab).

**Recommendations**

**Recommended build.** A character's Recommended build is the game's own recommendation: its sets, main stats for slots IV-VI and useful sub-stats. The app's damage, Shield and Heal math then decides how much each stat is worth, so the sub-stat order and the goal come from the math, not from a guide. Optimize roster uses that Recommended build unless you picked another. Selecting an alternative or custom build keeps that choice fixed; the app never swaps it for you. Inventory protections, priority and locks stay in force; team roles are separate from equipment builds.

**Play style.** A character with more than one real way to play (for example Hilde, Magna, Maribell, Olga, Veronica, Nia, Owen and Anika) has a **Play style** choice under the build type. It sets the damage mix and the goal the math uses; a character used as a support opens on its support style, with a damage style where the game offers one.

Choosing a build type, or a build in the Optimizer, records an explicit choice: Optimize roster keeps that build and its matching saved settings, and the Optimizer defaults to it. **Allow automatic recommendation** removes the explicit choice without moving equipment or changing settings. The roster plan names each build and labels it Automatic or Your selection. Neither browsing Goals nor creating a plan changes data. **Apply** saves the builds and equipment together after a safety backup. Ctrl+Z restores piece assignments only; restore the safety backup to recover build settings too.

Selecting a build type previews the grade of your currently equipped fragments under it, beside the active build grade. Browsing does not change your active choice or equipment. **Use this build type** activates the build and applies its default optimizer settings, including scoring and goals; result count and time limit are retained. A character without equipped fragments gets a prompt instead of a grade.

- **Builds** are grouped as **Recommended**, **Alternative builds** and **Custom builds**. **Customize a copy** makes your own editable build. Grades show two decimals and are never rounded up past the next grade.
- **Community sources** (Settings, off by default) adds links to community spreadsheets and guide sites. They open only when you click them, and nothing is downloaded.

**Character settings**, which make the calculator match your game:

- **Base stats.** The bundled game tables cover all 41 characters in the stated snapshot. Published base stats are cross-checked against those tables; the game table supplies the fallback when a community entry is missing. Game numbers take priority over conflicting community entries. To check them in your game, open the character's **Stats** tab and click the (i) next to *Stats*. With no partner equipped, the white number is the base stat plus your Affinity bonus. To use your own numbers, enter them, or use one of the helpers:
  - *Calibrate from the character screen:* equip the same partner in the app as in the game, enter the white ATK/DEF/HP numbers before the green bonus, and press **Calculate base stats**. The app subtracts the partner flat stats and Affinity. Nothing needs unequipping.
  - *Estimate from similar characters:* copies stats from a character of the same rarity and class. This is marked as an unverified estimate.
- **Potential stat nodes:** set the levels you have unlocked.
- **Partner (manual):** flat stats and % bonuses for a partner that isn't in the app's list. These are used only while no partner is equipped from the gallery.
- **Affinity and other bonuses:** pick the character's **Affinity level** (1–40, shown in the game's Affinity window) and the app fills in the Attack / Defense / Health bonus from the game's table, or choose *Custom* and type the numbers. There is also a place for any permanent bonus the app does not model.
- **Portrait:** characters show their bundled game portrait. You can choose your own picture instead; it is stored locally.

**Saved builds**: named sets of six pieces for this character (for example one for bosses and one for farming). Equip one (it asks first, Ctrl+Z undoes it), compare it, rename, duplicate or delete it. Pieces deleted from the inventory show as missing, never silently replaced. **Equip in game…** opens the guided equipping below.

**Guided equipping** (from an Optimizer result or a saved build):

1. The guide lists the six slots: the piece to wear (set, level, main stat, sub-stats, picture), and whether it is a **Change** (and who wears it now) or already worn.
2. In the game, open *Combatants → the character → Memory Fragments*. For each Change, click the slot, then *Filter → Set → that set → Apply*, and pick the piece with those stats.
3. Press **Check in game** and switch to the game within a minute. It never presses Equip, Remove or Dismantle. Each slot then shows *in place*, *has (another piece)*, *empty* or *could not read*. If the game shows a different character, it says so and reads nothing.
   - **From the fragment list** (a slot clicked, the list on the left showing): it clicks the six slot circles on that screen and reads each piece. Your filter stays as you set it, because the app never leaves the screen.
   - **From the Stats or Memory Fragments tab:** it reads the slots like the equipment pass, opening each slot and going back. Going back resets the game's filter, so start from the list if you have set one.
4. When every piece is in place, **Equip in this app too** records the build in the app as well (Ctrl+Z undoes it). Nothing changes in the app before you press it.

**Equip for me (optional)** presses Equip for you:

1. In the game, open the character (**Combatants →** the character) on any of its Details tabs. The app goes to the **Stats** tab itself (a navigation click only, after the fragment list's back arrow if a list is open), reads the name there, and stops before equipping anything if another character is showing.
2. Press **Equip for me**, confirm, and switch to the game. Keep your hands off the mouse and keyboard. If you touch them anyway it waits until you let go, checks that the screen is unchanged and carries on (after more than three touches in one run it stops and keeps what it did). It opens **Memory Fragments** itself and goes through the slots. When the game says a piece is equipped by another character, it presses **Confirm** (the piece moves over) and notes whom it came from.
3. On the first slot it sets the game's filter itself: **Filter → Reset → Set: Select →** the build's sets **→ Apply**, then closes the panel. (The game clears the filter when you leave Memory Fragments, so one set beforehand would not last.) Reset also clears any grade, attribute or lock filter, so none can hide a piece. It checks that the panel lists exactly the build's sets, and stops without equipping anything if not, or if a set is not in the game's list. If the game's filter already shows exactly the build's sets it keeps it, and rebuilds it (with the Reset) only if a piece is then not found. The filter stays on for the other slots. After the last slot it reads what the character wears and checks it against the build ("Checked afterwards: every piece of the build is on ..."), and it remembers which slots it finished for the same character and build for 24 hours, so pressing it again after a pause skips them.

Equip for me checks **all six slots** against the build, whatever each piece's rarity or level; when every piece is on in the game, it records the build in the app too. Each run is written to the error log with every slot's outcome. Empty panel labels are re-read with a tighter crop; unreadable candidates get two further reads and are skipped if any label is still missing. Nothing is inferred from the requested build. Failure logs include the rejected OCR fields and up to three candidate images per slot, stored locally. (The Checker reads Legendary pieces only and lists other pieces as skipped.) If the game runs as administrator, Windows blocks the app's clicks: press **Restart as administrator** in the same window. The app saves, restarts with permission, and reopens the Equip in game window for the same character and pieces, so you only press Equip for me again.

It can always be started, also after **Equip on …** in the app: it goes by what the game shows. For each slot it clicks the slot circle; when the worn piece (shown first, with *Remove*) already matches, the slot is skipped without going through the list. Otherwise it reads the listed pieces one by one, dragging the list four rows at a time until the piece is found or the list ends, and presses **Equip** on the piece whose stats match, then checks the button now says *Remove*. It never presses Remove, Dismantle, Craft or Upgrade, and of the confirmations only the swap one, and presses the button only when it reads *Equip*, or *Change* when the slot already holds another piece (the same press swaps the piece in). Unleveled (+0) pieces are read too: they have no "+N" badge, and their locked *Unlock upon upgrading 1* line gives the level. Each slot then reports *equipped*, *already worn*, *not found* or *stopped*. Afterwards press **Check in game** and **Equip in this app too** to record the build in the app.

Check and Equip for me click again as soon as the game shows the expected screen, so fast screens take a fraction of a second. A screen that is slow to appear (Cassius switching in) is waited for up to about 3.5 seconds before the run stops.

Both need the desktop app and a 16:9 window. Check was tested live at 2560×1440; Equip for me was confirmed live too (2026-10-16).

**Showcase PNG** (button at the top of the page) draws a picture of the build: the class picture by default (Standing, Collapse and Collapse 2 are alternative poses at the bottom of the window) over the class picture blurred for color, the equipped partner with its own art, the Stats-tab values, the build rank, active set effects, in-combat ATK and crit, and all six fragments (rarity, level, main stat, sub-stats with their upgrade marks, roll quality and grade). **Light version** switches colors and **Save PNG** asks where to save it (3200 × 2000).

**Appearance** (Settings): pick an accent color (or your own, or *Change accent automatically* to match the background), and a background picture (a character's art or your own image) with dim, blur, see-through panels and *Adjust background image* (zoom up to 300 %, position across and down; sliders or typed values). *Back to the standard look* undoes it. See [SECURITY.md](SECURITY.md) for what the app stores and can reach.

### Partners

Every character's **Build & stats** tab has a **Current equipped partner** section showing:

- the partner's portrait, name, rarity and class
- its level, Promotion and Ego (E0–E4)
- the stats it adds (exact at every level, Promotion and Ego, from the game's own tables) and its passive at your Ego level, in the game's wording
- its Ego skill
- recommended partners (community suggestions, credited under Game data → Sources)

What you can do there:

- **Select partner** (or **Change partner**) opens the partner gallery.
  - Search, and filter by class, rarity or *My collection*.
  - Each card shows the partner's effects and the character's build score with the supported bonuses and configured combat-effect uptimes. Ego skills and unmodeled passive effects are excluded.
  - **Equip** uses a partner from your collection.
  - **Add & equip** first asks for its level, Promotion and Ego.
  - **Cancel** changes nothing.
- **Unequip** removes the partner, after asking. It stays in your collection.

If the partner is already on another character, the app asks before moving it. A partner copy belongs to one character at a time; confirming the move unequips it from its previous holder.

The **Partners** page in the sidebar lists your collection: edit level, Promotion and Ego, lock, remove, and see who each partner is equipped on. Sort it by name, **progression** (level, then Promotion, then Ego) or **equipped on**, ascending or descending.

Below it, **Add partners** lists every known partner with the date of the partner data. Press **+** once for each copy you own: the card shows `Owned 1 (+1)`, with the change in green, and **−** takes one back. Nothing is added until you press **Apply** in the bar at the bottom (**Cancel** discards them). New copies start at level 60, P5, E0; edit their progression in your collection.

## 3. Inventory

**Adding a fragment.** Press **Add Fragment** (or **N**).

1. Choose the slot (I–VI), set, rarity and level (+0 to the rarity's maximum).
2. Choose the main stat and its value. The dropdown only offers main stats that slot can have. The **Use …** button fills in the value for that level, exact at every level (from the game's own tables).
3. Add the sub-stats and their values. Next to each line the editor shows its upgrades as the game marks them: "+2" means two upgrade rolls landed on that line (its starting roll not counted), so the marks on a +5 piece never add up to more than 5. Switching the rarity down and back keeps the level you chose (Legendary +5 → Rare shows +4 → Legendary is +5 again).
4. Optionally, set "equipped by", "reserved for", tags, notes, lock and favourite.

Things a fragment cannot have block saving, for example a main stat the slot can't roll, a repeated sub-stat or more than 4 sub-stats. Numbers that don't fit the published stat tables only show a warning, because the tables may be incomplete. **Save & add another** keeps the slot, set, rarity and level, for fast batch entry.

**Finding fragments**

- **Search** (press `/`) matches set names, stats and tags.
- Filter chips:
  - slots **I–VI**, **Sets**, **Quality**, **Main stat**, **Sub-Stat**
  - **More**: rarity, level, locked, equipped/free/reserved, and who has it equipped
- Filters combine. When sets are selected, their bonuses appear under the filter bar, labelled as *potential*: they only become active on a character wearing enough pieces.
- Each sub-stat line is marked like in the game: **+N** = upgrade rolls it got.
- **Roll quality (RQ, 0–100)** on every card measures how lucky the sub-stat rolls were. 0 means every roll was the lowest possible and 100 the highest, whatever the stats are.
- **Rank (F to SSS)** next to it combines that luck with how far the piece is upgraded, so a +0 piece cannot reach the top ranks. On the owner's 497 pieces, SSS is about the top 5%, SS 12%, S 20%, A 30%, B 45%, C 60%, D 75% and E 90%.
  - It is exact for imported pieces with roll data. A *~* marks an estimate, when the number of rolls isn't certain.
  - Like roll quality, it says nothing about which character a piece suits. That is the **potential**.
- **Potential (0–100)** says how good a piece can become for a character. 100 is a perfect piece for its slot and main stat: +5 Legendary, the four sub-stats worth the most to the character, every roll at the maximum and every upgrade on the best of them. About 60 matches a piece of the standard build behind build rank S.
  - The big number is the **average**: what the piece is expected to reach after its remaining upgrades, with new sub-stats and upgrades landing at random and average rolls. The small number after it is the **best case**: the best new sub-stats, and every upgrade a maximum roll on its best sub-stat. A maxed piece shows one number. Hover for all three (now, average, best).
  - In slots IV–VI the main stat counts too: the character's best main stat for that slot counts fully, others by what they are worth to the character, and one they get nothing from makes the piece 0. Slots I–III have fixed main stats, so only sub-stats count there.
  - On the cards, an **unequipped** piece shows **Potential for +** when at least one character reaches an average potential of 70 with it; click it for their portraits and numbers. Equipped pieces show who wears them instead. The table view lists the numbers for every piece.
  - **Potential for** (above the list) chooses whose: **Owned characters** (the default), **All characters**, or one character (its best sub-stats are then highlighted on the cards).
  - It uses each character's Optimizer settings (Stats Priority and active profile), so pick the profile that matches how you build a character. Set effects are not counted; the optimizer weighs those.
- **Quality** filters by minimum roll quality, minimum potential (average), and **Best case ≤** for pieces that can never get better than a number.
- **Identical stats** shows pieces that are exact copies of each other. They stay separate pieces; nothing is merged.
- **Values to check** shows pieces whose numbers don't fit the stat tables, often a typo.
- **Presets** has two built-in filters, then your own:
  - **Worth upgrading**: Legendary pieces below +5 whose average potential is at least 55, best first.
  - **Dismantle candidates**: free, unlocked pieces that stay at 30 or below even with perfect upgrades, for every character you own. It is only a list: deleting stays your choice (it asks first, and Ctrl+Z undoes it), and nothing changes in the game.
  - **Save current filter** stores the current filters under a name.
- **Sort** by recency, level, rarity, slot, set, main-stat value, roll quality, potential (average, best case or now) or any stat (listed under *Stats*).
- **Grid / Table** switches views. Both handle thousands of pieces.

**Selecting and bulk actions.** Ctrl-click or Shift-click selects several pieces, and **Ctrl+A** selects all shown. The action bar can:

- Lock, Unlock, Tag, Reserve for…, Unequip, Export or Delete
- Duplicate (one piece selected)
- Compare (two pieces selected)

Deleting asks for confirmation and mentions locked or equipped pieces. **Ctrl+Z** brings pieces back.

### Fragment Analysis (Inventory → Fragment Analysis tab, Alt+A)

Every piece you own gets a verdict with its reasons:

- **Keep**: already better than the piece a character who uses its set wears in that slot, or protected (locked, worn, in a saved build, or tagged "keep").
- **Enhance**: upgrading it should, on average, beat that piece. **Upgrade / Stop** shows the chance that upgrading it fully gets there; below 25% it says Stop.
- **Spare**: only its best rolls would help, or it suits a character you don't own yet. Never marked; it can go first if storage gets full.
- **Discard**: no character who uses its set could realistically use it. Either its main stat isn't in their builds (slots IV-VI), it fails the goal sub-stat rule (a 3-line piece with one goal sub-stat that is not a top-two, a 4-line piece with one), or even its best rolls stay under what they wear. **Keep it** tags a piece so it is never discarded.

**Mark in game** marks the Discard pieces with the game's trash icon. In the game, open Storage → Memory Fragments and click the first fragment, then press Mark in game and switch to the game, keeping your hands off the mouse and keyboard (if you touch them it waits until you let go, checks the pop-up and carries on, up to three times). The app reads each fragment, clicks the trash icon only on Discard pieces, checks that it turned red, and presses › for the next. It never dismantles anything; dismantling is up to you in the game. It stops when every Discard piece is marked or Storage ends, and writes each run to the error log.

**Keep upgrading?** shows a piece's grade and whether it is still worth upgrading. Press **Start** on the Assessment page and switch to the game; a small window appears on top of the game, and only while the Chaos Zero Nightmare window (never the STOVE launcher or another program) is in front. Open a piece's Upgrade screen (Storage → a fragment → the orange button, or a character's Memory Fragments → Upgrade). The app reads the screen by itself when the numbers change; press **Scan** on the window to read again:

- the piece's **grade now** (F to SSS, the same letters as the Optimizer's piece ratings), its **likely grade at +5** and the **chance of A or better**;
- **Upgrade**, **Stop** (below 25%) or **Max**;
- after each upgrade, what rolled and how the grade changed;
- with the game's level picker, one click shows "+0 → +5" with every change and one verdict;
- **next-roll ranges** beside each sub-stat line (for example "→ 11.9–13.5%"): what the line would become if the next roll lands on it. They show only while a line can roll (four lines, not maxed) and hide while the numbers change. Turn them off with **Show next-roll ranges beside each line** under Keep upgrading? → Options.

It never clicks. An upgrade also updates the piece in the app (Ctrl+Z undoes it; two switches under **Options** turn off the automatic reading and the app update). The window follows the game when it moves or resizes and hides while the game is not in front. **Ctrl+Shift+U** hides or shows it, you can drag it anywhere inside the game window (the spot is remembered), **Reset overlay position** (Options) returns it to the top left, and **Compact** makes it one line. If it was on when you closed the app, it starts again next time and waits for you to switch to the game. When you stop it, the card shows a short summary of the session.

## 4. Optimizer

Choose a character, choose **Recommended DPS** or **Recommended Support** when available, then press **Optimize** (**Ctrl+Enter**). The default is the game's recommendation; other variants remain under **Alternative builds**. The search finds the best match to that preset from eligible inventory and respects its stat goals, sets and your locks. It runs in the background on several CPU threads.

**Partner.**

- By default builds are scored with the partner the character has equipped, shown as *<partner> (equipped)*.
- To see what another owned partner would do, pick *Try <partner>* or *Without a partner*. The results then say which partner they assume and offer **Equip <partner> too**, which asks first.
- Equipping a build never changes the partner on its own.

**Customize build** is optional and starts collapsed. DPS builds score by **Kit damage**, the most damage your gear gives this character's kit. Support builds use **Guide priorities**: the build's stat order becomes editable weights. Useful stat goals are checked first, on the character screen before in-combat buffs. Switching build type keeps your slot locks, piece filters and stat goals, and replaces the old build's scoring, sets and mainstat preferences. Mainstat preferences do not add a separate multiplier to your score. You can change weights, sets and mainstat filters, or customize a copy of a preset.

Advanced objectives remain available in Customize build:

- **Kit damage:** the existing approximate Extra Attack/DoT mix, crit and supported Potential effects. This is optional; it is not required for recommended presets.
- **Damage:** one basic critical 100% direct hit before enemy reduction, excluding Extra/DoT and Crit Chance from the reference value.
- **Shield / Heal** and **Max HP:** their existing reference objectives.

Guide scores measure fit to recommendations, rather than predicting a full rotation or every Ego/card interaction. Character progression and supported partner bonuses still affect modeled stats and goals. Compare character settings with the game when importing data.

**Advanced damage mix defaults.** For the 38 characters covered by the archived reference, the Extra Attack and DoT shares and the combat-only set shares come from the Vribbels CZN Optimizer, whose maintainers read them off each character's deck: the fraction of the deck's damage that is Extra Attack, Agony or Fracture/Scorched. For example Olga is 79% DoT (Agony 10% + Fracture 69%); the other 21% is her cards' direct hits. *Of which Agony* matters because Agony takes no "+X% damage" set effects (crit and DoT DMG% still apply). The sliders show for Damage and for Weighted stats, where they only affect the combat-only bonuses. Raising the share above what the deck deals over-values DoT DMG% against ATK and crit, so it doesn't make the build stronger. A custom profile keeps its own mix. The simplified preset defaults refresh once from older versions. Explicit advanced objectives, current-version customization, custom profiles and equipment locks are preserved. Reset a section to restore its preset defaults.

**Combat-only bonuses.** Some bonuses only apply in combat, so the character screen never shows them. Examples are Sanguine Thorn's +25% Crit DMG after Fracture, Conqueror's Aspect's +35% Crit DMG on 1-cost cards, and Emilie's +10% Crit Chance after Fracture. This section lists them for the equipped (or tried) partner, the sets your requirement names and the sets the character wears; **Show all sets** lists the rest.

- Each has a switch and a slider for **how often it applies**. A bonus counts as *value × that share*; switched off, it doesn't count at all. The starting shares are the deck shares above. A set the deck does not use starts at 0, and Cursed Corpse, which needs Agony on the target, keeps its general share unless the character applies Agony itself. Set them for your deck.
- They count in the Damage and Weighted stats goals. In **Weighted stats**, crit bonuses count with your Crit Chance / Crit DMG weights, and "+X% damage" bonuses count like your attribute DMG% (an assumption: both add damage %). Shield / Heal and Max HP ignore them.
- **Partners:** only passives that are a plain Crit Chance or Crit DMG bonus are counted: Emilie, Janet, Serithea, Sophia and Sylvia. A stacking bonus counts at full stacks. Other partner effects (damage to certain cards, Fracture damage, fixed damage) are described but not counted.
- The character page's **Build score** card lists the bonuses its score includes, and build ranks and potentials use the same settings.

**Stat goals.** Require minimum or maximum stats, for example *Crit Chance ≥ 60*. Guide goals use rounded **Game screen** values, excluding partner combat passives and manual bonuses. Custom goals default to **In combat**; each goal has a selector to change this. If no build meets them all, the app says so and offers the closest builds.

- **Default goals:** available goals are pre-filled, including game-verified inclusive boundaries (for example Hugo 700 ATK, Nine 350 DEF and Diana 50% Crit Chance). Optional guide goals are enabled too and identified as optional: missing a required goal caps a qualifying grade at B+, while missing an optional one caps it at A+. Goals use Game screen values unless you explicitly change their layer.
- Targets are minimums: the **Stats Priority** still decides which qualifying build is best.

**Sets.** Either *Any sets*, or *Require set effects*: one or more options joined by OR. For example "Sanguine Thorn 4pc + Executioner's Tool 2pc" OR "Black Wing 2pc + Executioner's Tool 2pc + any 2pc". Every result has all the set effects of one option. This is never relaxed behind your back.

- **+ any 2pc** adds a 2-piece set effect of any set, the "flex" pair.
- **No broken sets** (on by default) means every piece must count toward a set effect, so there are no lone "rainbow" pieces. With it on, slots an option doesn't name must complete set effects too. Turn it off to allow pieces that give no set effect.
- **Add from <profile>** copies a profile's recommended options. *Allowed sets* excludes sets completely.
- **Default:** *Require set effects* with the active build's recommended options, with no broken sets.
- If no build can meet the sets, the results say so for each option (for example "Judgment's Flames needs 4 different slots but you have eligible pieces in only 1 (IV)"). Nothing else is shown in their place. **Search with any sets instead** and **Allow broken sets** are there if you want them.

**Results follow your settings.** Each search remembers the settings it used. When you change a setting, a quick search (under 3 seconds) runs again by itself. A longer one marks the old results as out of date, with an **Update results** button. Turn off *Update the results when I change a setting* to always update by hand.

Each section has a **Reset** button that puts just that section back to these defaults. Settings you saved before this version keep their values until you press Reset or **Defaults**.

**Main stats.** Limit slots IV–VI to certain main stats. Profiles fill these in.

**Which fragments may be used**

- **Use pieces other characters wear or have reserved** (off by default): one switch for pieces that belong to someone else, worn by them or reserved for them in Inventory. **Never take from → Choose…** opens a grid of characters (those wearing pieces first): click to protect a character, so neither their worn nor their reserved pieces are used. The slot picker on the character page also lists only free pieces and this character's own, unless you switch on *Include pieces worn by others*.
- Locked/unlocked only, minimum level and rarities.
- **Keep current piece in slot** pins slots.

**Search**

- Number of results (top N) and *Diversity*: each result must differ from every better one in at least 2, 3 or 4 slots.
- Time limit.
- Advanced: skip dominated pieces (exact, on by default), and a candidate cap. The cap is faster but the results are no longer proven optimal.

**Reading the results.** The banner at the top tells you what you can trust:

| Banner | Meaning |
| --- | --- |
| **Proven optimal** | These are exactly the best builds for your settings. Every other combination was ruled out mathematically. It also says how many fragments were skipped because enough others are at least as good in every stat that matters (that cannot change the results). |
| **Stopped at the time limit / Stopped by you** - *best found so far, NOT proven optimal* | Good builds, but better ones may exist. Raise the time limit or narrow the search. |
| **Search complete within the reduced pool** | A candidate cap was on. |
| **No build meets all targets - showing the closest builds** | Ordered by the smallest shortfall from your targets. |
| **No build satisfies the settings** | Loosen targets or set requirements. |
| **No build has the required set effects** | Lists, per option, which set you lack pieces for. |
| **These results are from earlier settings** | You changed a setting after the search; press **Update results**. |

The settings column scrolls on its own (on a window at least 1000 px wide), so the results stay in view while you change settings.

Each result card shows the score, the stat changes compared with the current build, the set effects and a **swap plan**: which piece goes where, and which other characters lose a piece. In the six slots, a piece with an orange frame and a **Swap in** tag is not what the character wears now; the others already are. The thin colored line on top of each piece is its rarity: gold Legendary, blue Rare, green Uncommon. Then:

- **Equip** shows the full list of moves and asks before changing anything. **Ctrl+Z** undoes it.
- **Equip in game…** guides you through equipping the build in the game (see *Guided equipping* below).
- **Save build** stores the build on the character's Saved builds tab without equipping it.
- **Compare** opens the build next to your current one.

## 5. Teams

Teams has three modes, named as in the game: **Chaos**, **Full-Scale Offensive** and **The Great Rift**. Each boss fight shows the boss's own mechanics notes and the attribute the game recommends against it (used as the boss's weakness). Team slots follow the game: three characters per team, three teams for Full-Scale Offensive, a Vanguard and a Rearguard for the Rift. In the boss modes each team is locked to its boss or section, and a character can be in only one team.

**What is recommended, in this order:**

1. **The game's recommended teams** for each boss come first.
2. **Community teams** follow as credited alternatives, labelled as such.
3. Where neither covers a boss, teams are built from the roles the characters fill (main damage dealer, sub damage dealer, Draw, Buff/Debuff, AP, Shield, Heal) from the characters you own.

Teams shows no build grades or gear percentages: a character is viable whatever its Memory Fragments, and builds never reorder team suggestions.

**Using the page:**

1. **Enemy weakness:** pick the attribute the boss is weak to, or **All attributes** for a boss weak to everything. Pick several to plan for several bosses: each gets its own column. In Chaos, the boss strip with a boss dropdown and **Find best teams for** choose a boss directly.
2. **Your roster:** use **Include characters** to mark which characters may be used, or mark them owned on the character page (the same *Owned* flag). **All** / **None** set every character.
3. Choose the options (how many teams, whether teams may share characters) and press the search button. Nothing is calculated before you press it; if you change something afterwards the teams stay on screen marked *out of date* until you press it again. **Show more** lists more teams.

**No shared characters**, for modes where a character can only be used once: with one weakness the teams in the list share no character; with several it applies per row, and a character can come back in another row. **Across all rows too** prevents any repeat anywhere in the grid, so lower rows can stay empty when the roster is used up. A cell that cannot be filled from your roster stays empty. Lock a team to keep it in later searches and use **New teams** for the next suggestions in the unlocked cells; **Reset results** clears locks and shown-team history.

Under each member are up to three **roles** in that team. Hover a member for the source's own role names. Supports such as Nia, Veronica, Cassius, Narja, Mika, Adelheid, Rei, Owen, Orlea and Anika do not lead a team.

## Relics and suggested relics

**Relics** lists every relic in the game data, organized by **Chaos world** (the game's collection books). **General** relics are not tied to one world, or drop in every world, so they can turn up in just about any run; they show under every specific world as well as under General. The page has four tabs: **Chaos relics**, **Sortie relics**, **Joint Operation relics** and **Suggested**. Chaos relics are grouped by world as above, and the newest world's pieces are marked **New to Chaos**. Browsing and filtering change nothing: only the relics of your Save Data count before combat. Filter by slot, rarity, effect or search text, and switch between **Cards** and **List**. Select up to four relics of one slot with **Compare** to see them side by side for one character; the estimate uses that character's own cards and has an optional enemy level and a **Show the math** row. With a world picked in this page's filter, the "Suggested for" lines on the cards use that world (this page only).

**Suggested relics** (on the character page, the Optimizer and the Relics → Suggested tab) pick one relic per slot for each character from the chosen world plus the General relics. **How these are picked** explains it in the app:

- **Damage dealers** are ranked by the estimated damage the relic adds on the character's own cards and build. A relic that works every fight is chosen over one with a bigger effect that needs a condition; conditional relics that could beat the pick are listed as **Fits if met**.
- **Supports** (by build role) get team relics first, then survival and utility; never their own damage. Always-on team effects come before conditional ones when two are otherwise equal.
- **All Chaos worlds** uses the one world that suits the character best, because a Save Data never mixes worlds.
- Each slot has **Choices and conditions** with alternatives, situational picks and "already has it" ticks for relics another character uses that do not stack.

The suggestions are estimates for a typical fight; Save Data relics you have are never changed by them.

## 6. Compare builds

Compare any two of: the current build, a saved build, or an optimizer result. You get:

- stat-by-stat differences
- set effects on both sides
- a numbered **swap plan** in game terms (*"Equip the new Ideal (IV) fragment on Renoa"*)
- a warning about other characters affected

## 7. Import / Export

**Export**

- *Full backup (.json):* the current profile's account data and settings, including shared settings. It excludes other profiles, pictures and sync files; copy the full data folder separately to back those up.
- *Inventory (.json)* and *Inventory (.csv)*: the CSV opens in Excel or Google Sheets.
- *Build types & character settings* and *Saved builds*.

**Import.** **Choose file…** accepts:

- all of the above, and a raw `account.json`
- a simple JSON list or a CSV
- a **hub-czn export** (`memory_fragments_*.json`). This brings in your fragments with the game's own ids and exact rolls, which characters wear them, the characters you own, your partner cards and who has which partner.

Importing a newer hub-czn export updates the same pieces instead of adding copies. [IMPORT_FORMAT.md](IMPORT_FORMAT.md) has the formats, and the page has examples under *File formats and examples*.

- A **preview** lists every row as *new*, *update*, *already have*, *same stats as one you have* or *invalid*, with the reason.
- Choose *Add / update fragments*, *Replace my inventory* or *Restore everything from this backup*.
- Nothing changes until you press the button, and a safety backup is made first.

**From a screenshot (experimental).** This import form accepts copied text. Game Reader separately reads the live game window.

1. In Windows 11, open your screenshot with the Snipping Tool.
2. Click **Text actions → Copy all text** and paste the text into the box.
3. The app fills in what it recognizes and opens the editor so you can check every value before saving.

## 8. Game Reader

Reads your Memory Fragments straight from the game's Storage screen, and who wears what. The app looks at the screen like a screenshot. It works offline: no internet connection, and it never touches the game's memory, files or network traffic.

**Before you start**

- Run the game in **Windowed or borderless**, 16:9 (for example 2560x1440 or 1920x1080).
- In the game, open **Storage → Memory Fragments** and click the fragment to start from, so its pop-up is open.

**Two modes**

| Mode | What happens |
| --- | --- |
| **Read as I click** (default) | You press › in the game. Each new fragment is read; wait for the count to go up before pressing again. Going back with ‹ does not add pieces twice. Press **Pause** in the app when you are done. No input is ever sent to the game. |
| **Click › for me** | The app presses › about once a second and stops by itself at the last fragment. The first time, it explains what it does and asks you to confirm. |

**Running a scan**

1. Press **Start**, then switch to the game with Alt+Tab or its taskbar button within a minute. Don't click inside the game to switch: a click outside the pop-up may close it.
2. In *Click › for me* mode, keep your hands off the mouse and keyboard. If you touch them, or another window comes to the front, the scan waits (up to 20 seconds for the game to return, until you let go of the mouse), reads the pop-up again and carries on; after more than three interruptions it pauses and the app comes back to the front to say why.
3. **Resume** continues where it stopped, even after closing the app: progress is kept after every piece. **Start over** discards what was read (your inventory is not touched).

If the game runs as administrator, Windows blocks clicks from normal apps. The app tells you, and offers **Restart as administrator**; *Read as I click* works either way.

**Review and import**

- Every piece is checked against the game's roll tables. The slot must also agree between the main stat, the numeral badge and the title.
- **ok**: all checks passed. **corrected**: a misread digit was repaired because only one value fits (for example a missed decimal point). **check**: something does not add up. These pieces are left out until you tick them, or press **Fix…** to open them in the fragment editor. The picture button shows the pop-up as it was on screen. The **Check** column, shown only when a piece needs it, says why, or which digit was repaired. The list shows about ten rows at a time and scrolls.
- **Import** adds the ticked pieces. Pieces with the same stats as one you already own (for example from a hub-czn import) are skipped (*Skip (already imported)*) unless you choose *Add as separate pieces*.
- Scanned pieces come in **unlocked and unequipped**: the storage scan does not read the lock icon or who wears a piece. A safety backup is made before importing.

**Checker: who wears what**

Run it after the storage scan (or on its own) to tell the optimizer which pieces are in use.

1. In the game, open **Combatants** and click the **first character** (any tab can be open).
2. Press **Start** on the **Checker** tab in **Game Reader** and switch to the game within a minute.
3. For every character, the app:
   1. opens the **Stats** tab and reads the name and level;
   2. clicks the **Affinity heart** (top right), reads the Affinity bonus (Attack / Defense / Health), and closes the window with its X;
   3. opens the **Memory Fragments** tab and clicks the **filled** slot circles one after another (the circles stay in place while a piece is shown, so it goes back only once per character);
   4. clicks the next portrait in the left column. The game keeps the open tab when the character changes.

   It stops when the list ends.

It only ever clicks the two tab names, the Affinity heart and that window's X, filled slot circles, the back arrow and the next portrait, each time after checking that the expected screen is showing. If the Affinity window doesn't open, the pass carries on without it. If it doesn't close, the pass stops and asks you to press ESC in the game, then Resume. It never presses Equip, Remove or Dismantle. If you touch the mouse or keyboard it waits until you let go, checks the screen and carries on (a fourth touch in one run pauses it). When it does pause, the message names the last character read: open any page of the character to continue from in the game and press **Resume**; the characters already read are passed over until the first one not read yet, and a finished pass starts a new full pass. **Check in game** (in the guided equipping window) reads whichever character is open and says so if it is not the one asked for. If it stops on a screen it did not expect, *What the scan saw when it stopped* shows the picture, and the stop is saved to the error log with that picture (Settings → Open error log). A character that is slow to switch in, such as Cassius, is read again a few times before the scan gives up.

The review (about ten rows at a time, with a scrollbar) shows each character with their level, Affinity and six slots:

| Badge | Meaning |
| --- | --- |
| kept | The app already has that piece on that slot |
| equip | A piece from your inventory (moved from another character if the app had it elsewhere) |
| new piece | Worn in game but not in your inventory; it is added |
| unequip | The slot is empty in game but not in the app |
| check | The slot could not be read; it is left as it is |

Tick the characters to update and press **Update characters**. This changes Ghostly’s CZN Optimizer only, never the game. A backup is made first, and **Ctrl+Z** undoes the whole change. Updating also marks those characters as owned and stores the level the game showed.

The **Affinity** column shows the bonus the game showed. It's orange when it differs from the app, and ticking that character then also stores the game's Affinity bonus (the confirmation says so). That way your Affinity is in the app without typing it in; you can still edit it on the character page. The pass never changes base stats or partners.

## 9. Game data

What the calculator knows: data version, characters, sets, main-stat and sub-stat tables, formulas and sources. Every item shows a **confidence** badge:

| Badge | Meaning |
| --- | --- |
| verified | Two or more sources agree, or an official source |
| single-source | One reputable source, not contradicted |
| community-opinion | Build advice, not a game rule |
| estimate | Derived by this app |
| unverified | Could not be confirmed. Check in game |

**Your own corrections.** When the game changes a number before the app is updated, click the value and type the new one:
- level-60 ATK, DEF and HP on **Characters**;
- set effect values on **Sets**;
- base Crit Chance, Crit DMG and Ego Recovery on **Formulas**.

The new value applies everywhere in the app at once. It shows in the accent color and has its own reset button. **Overview → Your edits** lists every edit next to the app's own value. After an update, it offers to remove the edits the app's data now matches.

**Update data** loads a game-data override file (new characters, changed values) without reinstalling. See [DATA_MAINTENANCE.md](DATA_MAINTENANCE.md).

## Profiles

One profile per game account. Each profile keeps its own fragments, characters, partners, builds, priorities, Optimizer settings, backups and Sync from game link. Appearance, calculation options, helper consents and game-data changes are shared.

- **Profiles** (sidebar, Alt+7) starts with one profile, "Main", which is your existing data.
- **Add Account** creates an empty profile with the name you give it.
- **Open** switches profiles: the app saves first, then reloads with the other profile's data. The open profile's name shows in the status bar once there are two or more.
- **Rename** works on any profile.
- **Delete** works on any profile except the open one and Main. You confirm by typing the profile's name, and its data is first saved as a backup of the open profile (Settings → Backups).
- Sync from game refuses to import a different game account into a profile that is already linked; open or add that account's profile instead.

## 10. Settings & backups

- **Community sources:** off by default; adds links to community spreadsheets and guide sites on the pages that use them, opened only when you click.
- **Appearance:** Dark, Eye-saver (warm tan) or High contrast theme, zoom (Ctrl+= / Ctrl+- / Ctrl+0, or Ctrl+Mouse wheel). The window opens at 1760×990 the first time (smaller if your screen is) and then keeps its size and position; **Reset window size** puts it back to the default size.
- **Calculation model:** Crit DMG interpretation remains a configurable assumption. Duplicate 2-piece sets count once, confirmed in game; the alternate stacking switch remains for testing. See [LIMITATIONS.md](LIMITATIONS.md).
- **Behavior:** confirmation before deleting, and optimizer defaults.
- **Performance:**
  - shows your CPU, its thread count and the installed memory, read on this PC only
  - **Optimizer threads**: *Automatic* uses all threads but one, up to 8
  - completed exact searches return the same top scores; time-limited searches can explore different combinations
- **Backups:**
  - **Create backup** with an optional label, and restore or delete any backup.
  - The app also keeps one automatic backup a day, at start-up, but only when your data changed since the newest backup (the last 7 are kept). It also makes a safety backup before big changes: imports, restores and **Reset all builds** (the last 10 of each). Manual backups are never deleted by the app.
  - Restoring first backs up the current state.
- **Where your data is:** the folder path, **Open data folder**, **Open latest error log** (errors, and every time the Game Reader stopped, with a picture of what it saw; kept on this PC for 30 days) and **Open crash reports** (see below). Send those along when reporting a problem.
- **Reset → Erase all data:** requires a successful backup, clears the current profile and resets shared app settings and game-data changes for all profiles. Other profiles keep their inventories and builds. Use Reset all builds instead to keep imported data and clear only assignments and saved builds.
- **About:** version, game-data version, **Changelog** and **Open documentation**.

### Changelog

**Updates (desktop app).** *Settings → About → Check for updates* looks on the app's GitHub page for a newer version. If there is one, you see what changed and can press **Update and restart**, **Later** or **Open release page**. Nothing installs without your click. The app checks for itself when it starts, at most once a day; turn that off with *Check for updates when the app starts*. Only the version check and the download use the internet, and nothing about you is sent. The new version is checked against the author's signature before it replaces the old one, keeps your file name and your data, and the old copy is kept as `<name>.old` until the new one has started properly. If an update won't start, close it and rename `<name>.old` back to the app's name to get the previous version. If the folder can't be written to, use **Open release page** and download it yourself. Under **Update channel** choose *Stable (recommended)* for full releases only, or *Beta* to get betas too (a beta build starts on Beta). Switching to Stable never downgrades: a beta stays until a newer stable version is out. Releases are named like **Release 1.0 - Dahlia**; betas like **Beta 1.0.0 (2026-12-03 15:30)**, and on the Beta channel the Changelog has a *Beta changes* tab. Test builds don't check GitHub.

After an update, the first start shows *What's new* with every change since the version you used last, once. **Changelog** at the bottom of the sidebar (or Settings → About) shows the full list any time. The same text is in [CHANGELOG.md](CHANGELOG.md).

### Crash reports

If a page fails to draw, only that page shows *This page stopped working*: press **Try again**, open another page from the sidebar, or **Go to Dashboard**. If the whole window fails, a *The app hit an error* screen offers **Reload the app**. Your data is saved either way; nothing is reset.

Each crash writes a report named with its date and time (for example `crash-2026-11-16_14-32-05.log`) to the **CZN-Optimizer-Crash-Reports** folder beside the app (inside the data folder if the app runs from AppData). Open it with **Open crash reports folder** on the error screen or in Settings. Each report lists:

- **What happened:** the error message and whether one page or the whole window failed.
- **Where:** the page, the open character, the part of the screen and the first line of app code involved.
- **Steps just before the crash:** the last pages opened, buttons pressed and shortcuts used, with times. Typed text is never recorded.
- **How to recreate:** those steps in order, to try again.
- **Technical details** for the developer.

Reports contain no inventory, builds or account data, and your Windows user name is hidden. The newest 30 are kept. A crash on the app's native side writes a report too.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+K | Quick search (pages and characters) |
| Alt+1 … Alt+0, Alt+P, Alt+E, Alt+A, Alt+S | Go to a page (Alt+1: Dashboard, Alt+2: Characters, Alt+3: Inventory, Alt+4: Optimizer, Alt+5: Compare builds, Alt+6: Teams, Alt+7: Profiles, Alt+8: Import / Export, Alt+9: Game data, Alt+0: Settings, Alt+P: Partners, Alt+E: Relics, Alt+A: Fragment Analysis, Alt+S: Game Reader) |
| Mouse Back / Forward buttons, Alt+Left / Alt+Right | The previous / next page you visited |
| Ctrl+Z / Ctrl+Y | Undo / redo inventory and equipment changes |
| Ctrl+S | Save now (saving is also automatic) |
| Ctrl+= / Ctrl+- / Ctrl+0, Ctrl+Mouse wheel | Zoom in / out / reset |
| N | Inventory: add a fragment |
| / | Inventory: search |
| Ctrl+A, Delete | Inventory: select all shown, delete selected |
| Ctrl+Enter | Optimizer: run |
| Esc | Close dialogs, clear the selection |
| Ctrl+Shift+U | Keep upgrading? window: hide or show it |

Every shortcut except Esc and undo / redo can be changed under **Settings → Shortcuts**.

## Good habits

- Lock your best pieces, so you never delete them by accident (the optimizer can also be limited to them).
- Use **Reserve for…** to keep pieces for a character you are building, so other optimizer runs leave them alone unless you allow it.
- Make a **Full backup** to a USB stick or cloud folder now and then. The automatic backups live on the same disk as your data.


### Startup stalls after restarting as administrator

If saved account data or shared settings do not finish loading within 35 seconds, the app shows a Startup error instead of remaining on the splash screen. A rejected desktop read also opens this screen. Saving stays blocked; there is no reset or restore action on this screen. Close any older copy of the optimizer, then use Retry loading or close and reopen the app. Open logs folder provides the local startup phase/error log for troubleshooting. A late read cannot replace the error screen's account state after its timeout. These safeguards do not establish the cause of every administrator-restart failure.


## Closing the app

Use **Exit** at the bottom of the sidebar or the window's close button. Both save pending changes, stop the reader and sync helpers, and close the app after cleanup. While this runs, a Closing app message stays visible. If saving or helper cleanup fails, the app stays open and explains the problem; retry saving with Ctrl+S, or finish stopping sync, then try Exit again. Do not end the task while it is saving. The startup splash remains until the app has loaded, including on slower computers. Windows reduced-motion preferences disable decorative transitions and startup typing.

If shared settings cannot be saved, the status distinguishes that failure from an account save. Ctrl+S retries unchanged settings; a successful account write alone is not reported as a successful shared-settings save.
