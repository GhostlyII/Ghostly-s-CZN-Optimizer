# Limitations and assumptions

Written for Release 1.0 (game version of 2026-12-01). The optimizer finds the best build **within the selected model, inventory and rules** when the search completes with proof. It is not a full combat simulator.

## Data and settings

- The bundled data is a versioned snapshot, not a live feed. Game updates require a new data bundle or compatible override. Game data takes precedence over community estimates: a character's Recommended build is the game's own recommendation, and community builds, teams and partner suggestions are alternatives. A new character may have no community suggestions at first.
- Damage and set shares per character are estimates of a typical deck. A newly released character can have an estimate until a community source covers it; the app says so on the character.
- Character level, Promotion, Ego, Potential, Affinity, equipped partner and chosen build profile affect results. Manual edits and game-data overrides can change every calculation they apply to. Match these to the game when comparing stats.
- Displayed character stats and combat-only bonuses are separate. Displayed stat components are rounded; scoring retains precision. Potential 7 uses inclusive, stepped checks against before-combat values: the character-screen stats plus the counted Save Data relics (the game applies those before combat without showing them on the character screen). Stat goals come from the game's Potential 7 numbers: the threshold is required for A, the point where the bonus is full is optional and needed for S; optional goals rank builds but are not search targets. Threshold rounding and some combat effects remain assumptions where no controlled game fixture exists.
- Item scans and imports can be partial or uncertain. Review flagged values; absence from a partial response is not proof that an item was deleted. Preserve a backup before applying changes.

## Scoring and formulas

- **Weighted stats** defaults to kit damage for DPS and offensive builds and to the build's stat priorities for Support builds; either basis can be chosen under Customize build. Damage mix, set/partner uptimes and effect overlap are estimates for a typical deck; adjust them for yours. Support priority scores are not damage predictions.
- **Damage** compares one basic 100% direct hit that crits, before enemy mitigation, using the selected ATK or DEF scaling. It deliberately excludes Extra Attack/DoT bonuses for that reference hit. It is not the number guaranteed to appear against a particular enemy.
- Extra Attack, DoT and Agony are distinguished in kit components. Specific card multipliers, all deck choices, rotation/AP costs, enemy defense, every partner effect and team interaction are not fully simulated. Share estimates cannot replace a complete rotation model.
- The configured damage coefficient is 0.36 from game data; Prydwen's guide lists 0.35. This changes reference numbers by a common factor, without changing rankings when all else is equal. Set stacking (two copies of a 2-piece set give one bonus) is verified in game. The displayed Crit DMG interpretation remains a documented configuration assumption.
- Temporary Crit Chance is capped at 100% per nested uptime state. Other conditional bonuses are averaged separately; correlated effects may differ from that approximation. A peak calculation assumes applicable bonuses can be active for the reference hit.
- Shield uses the configured base/additional DEF efficiency for a reference shield. It does not represent every shield/healing card or set interaction. HP ranks the modeled final HP.
- Build grade is 80% piece ratings and 20% damage/role score against the same profile's standard build. Different build profiles value the same pieces differently. A missed required target caps a qualifying grade at B+; a missed optional target caps it at A+. Check the selected profile and unmet goals before treating a grade change as a regression.

## Search limits

Completing the exact search proves the result only for the configured objective and constraints. A time limit, Stop, candidate cap or approximate setting can leave results as best found so far; inspect the result status. Diversity/candidate-cap paths may run on one thread. Runtime depends on the inventory and constraints; synthetic benchmarks are not a promise for every account or PC.

## Suggested relics and relic worlds

- Suggested relics are estimates for one character, one relic at a time. They do not look at teammates, and for a damage dealer they use an average hit on the character's Save Data cards (a relic that adds extra hits to a multi-hit card is not valued for the extra hits). A relic that works every fight is preferred to a bigger one that needs a condition; conditional relics that could beat the pick are listed as **Fits if met**.
- Supports have no damage number. Their relics are ranked by role: team relics first, then survival and utility, and among team relics by how much they give and how dependable it is. That is a rough size, not a simulation, and it does not yet check whether the character's own cards can trigger a team relic's condition.
- Which Chaos world a relic drops in comes from the game's collection books and shop and encounter tables. Relics no world lists are treated as **General** (available in just about any Chaos); that is an assumption and a few may turn out to be tied to one world.
- Ego Recovery from relics counts as 0 in scores for now, and the app says so where it would appear.
- Teams shows the game's recommended boss teams first and community teams as alternatives. It does not check gear, and a character is viable whatever its Memory Fragments.

## Keep upgrading? and the game helpers

Keep upgrading? reads the game's Upgrade pop-up with screen OCR, only while the Chaos Zero Nightmare window is in front. The chances and next-roll ranges use the game's roll tables and assume the displayed lines are read correctly; a misread number gives a wrong verdict, so check an unexpected one before you rely on it. The upgrade pop-up's layout can change with a game update.

## Relics compare and Cards

The Relics estimate is display only: no score, grade or optimizer result uses it. (The relics of the counted Save Data are different: they add their stats before combat, see below.) "Show the math" under the estimate prints each number's formula.

- Each character's cards and every relic effect come from the game's files. A relic's conditions count as met unless the character's own cards can never trigger them; effects whose size changes during a fight (per card in hand, per stack, per target) are named but not counted as a flat number. Statuses (Punishment, Vulnerable, Mark, Morale...) show their own numbers next to the hit and are not added into it.
- Damage Amount sources are added together in Relics compare; the optimizer multiplies set bonuses one by one. How the game itself combines several Damage Amount sources has not been tested in game.
- Enemy defense is off by default (0 defense). An enemy level uses the game's damage rate for that monster stat level; stages use their own enemy rows, so it is a close guide, not the exact number for a given stage. Fixed Damage is left as it is.
- Not read yet: Manifestation upgrades (cards that upgrade at high Manifestation), a few card texts whose percent is not in the game data (shown as "?%"), and 18 card bonuses aimed at the caster rather than the card itself. One relic number belongs to a discarded card rather than the relic (Incomprehensible Holy Object, Mutation) and is not counted.
- Save Data relics: a relic counts its flat stat at its star grade and its stat effects without a condition. Effects with a condition (in the game data or in the text), a turn, a trigger, stacks, or only for certain cards are not counted. The default save is the one with the highest favourite mark, then the highest score; you can pick another, enter relics by hand, or choose none.
- Assumptions kept in the math: an X-cost card's "+N% base Damage Amount for each X" adds to Damage Amount, and Extra Attacks get the weakness bonus like normal hits.

## Desktop, profiles and recovery

The current app is a single Windows x64 Tauri EXE using WebView2, not a self-extracting installer. English OCR is bundled. Other languages, screen layouts, scaling or future game changes can affect reading and input reliability. See [SETUP.md](SETUP.md).

Profiles separate account inventory, progression, builds, priorities, settings and backups. Appearance, helper consents and game-data edits are shared. Data normally stays beside the EXE with an AppData fallback. Automatic backups share the same drive, so also keep an off-PC full backup.

Reset all builds clears current assignments and saved builds in the current profile after confirmations and a safety backup. It keeps imported data, priority order and progression. Undo restores fragment assignments only; restore the full safety backup for saved builds and partners.

Optional game input and proxy sync carry account and compatibility risks despite consent and safeguards. STOVE's Terms of Service (Art. 9) and Operational Policy (8.1.4) prohibit programs it has not authorized; see the disclaimer. Manual entry/import/optimization remain available without them. Stop/repair routing and remove the app's certificate when appropriate. See [SECURITY.md](SECURITY.md), [privacy](../PRIVACY.md) and the [disclaimer](../DISCLAIMER.md).

Unit tests, screenshot checks and historical live tests cover specific versions and cases. They do not establish every formula, accessibility scenario, machine configuration or future patch as correct.
