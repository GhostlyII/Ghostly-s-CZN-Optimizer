# How the optimizer works

Written for Release 1.0. This document describes the current implementation; [LIMITATIONS.md](LIMITATIONS.md) separates its assumptions from verified game facts.

## Recommended builds and customization

A character's **Recommended** build is the game's own recommendation: its sets, main stats and useful sub-stats. The app's math (damage, Shield and Heal on the character's own cards) sets the order and weight of the sub-stats and the objective, so the guide opinions that earlier versions used for builds are not part of the Recommended build. Characters with more than one real way to play have a **Play style** (`data/game/play-styles.json`) that sets the damage mix, the goal and the relic role; a character used as a support opens on its support style. Community builds, where the app has them, are alternatives. Team roles and team recommendations are separate.

Optimize searches the eligible inventory for the highest score under the selected settings. DPS and offensive builds default to Weighted stats with **Kit damage** (expected damage from the kit's damage mix, crit averaged with Crit Chance capped at 100%); Support builds default to **Guide priorities** (the build's stat order as weights). The build still supplies sets, main-stat preferences and stat goals. When the defaults change, saved Optimizer settings that were never customized move to the new defaults once (a version stamp in the saved settings); custom builds are untouched. Customize build exposes other objectives, weights, uptimes and filters. Selecting a build previews its settings; applying a build changes settings without equipping equipment.

Automatic roster optimization uses each character's Recommended build. Explicit alternative/custom selections remain authoritative. It does not choose whichever build happens to give the highest relative grade. Characters whose required stat goals are met are placed first, then characters higher in your list get the stronger builds; optional goals change the grade only and never decide who gets a piece.

Implementation: `src/domain/buildPresets.ts`, `calc/accountRanks.ts`, `optimizer/prepare.ts`, `optimizer/roster.ts`.

## Character stats and goals

The continuous combat stat model is:

```text
ATK = ((Base ATK + Partner flat ATK) * (1 + Fragment ATK% + Potential ATK%)
       + Fragment flat ATK + Affinity ATK)
      * (1 + Partner ATK% + Other ATK%) + Other flat ATK
```

DEF and HP follow the same pattern. Percentages are divided by 100. The game data supplies base Crit Chance 3%, displayed Crit DMG 125%, and base Ego Recovery 0. Flat partner stats use extracted growth tables when available; fallback estimates are labeled. Selected conditional partner crit effects are modeled at configured uptimes; this does not model every partner passive or Ego skill.

The **Game screen** layer excludes combat-only partner percentages and manual combat bonuses. ATK/DEF/HP round their base and bonus components as implemented in `calc/stats.ts`; crit and damage percentages display to one decimal. Combat scoring retains precision.

Guide stat goals default to Game screen. Each enabled goal can instead use In combat. Search feasibility, closest-build evaluation, grades and Compare use the selected layer. Search bounds allow conservative rounding margins before checking actual rounded values at a leaf.

Potential 7 uses inclusive thresholds and the stated growth steps for supported effects. Broad card-specific and Ego/deck interactions are incomplete; an Ego selection is not a complete rotation simulation.

Implementation: `calc/stats.ts`, `calc/partners.ts`, `calc/kit.ts`, `optimizer/prepare.ts`.

## Objectives and grades

Guide-priority scoring starts with:

```text
sum(weight[stat] * (combatStat[stat] - noGearStat[stat]) / rollUnit[stat])
```

The units normalize stats to an average legendary roll. Conditional crit and relevant set/partner bonuses add their modeled contribution. Crit Chance above 100% earns no further value; conditional crit applies the cap in nested uptime states. Damage Amount effects count as attribute damage for this heuristic. This score is a preference model, not measured DPS. Mainstat recommendations do not impose mandatory filters unless the user selects them.

Other objectives remain available:

- **Kit damage:** estimates expected damage across direct, Extra Attack, DoT and Agony shares. It includes supported Potential 7 effects and conditional bonuses, with crit averaged. Shares and effect overlap are assumptions.
- **Damage:** one basic direct 100% coefficient critical hit before enemy reduction. Extra Attack and DoT bonuses do not increase this reference hit. Applicable nonzero-uptime bonuses count in full.
- **Shield / Heal:** `0.3 * (own Base DEF + 0.5 * max(0, Final DEF - own Base DEF))` for a reference 100% card.
- **HP:** modeled final HP.

The damage coefficient is **0.36** from the extracted game constant; Prydwen lists **0.35**. This common factor changes reference damage values, not ordering within the same damage model. DEF scaling uses `0.3 * ATK + 2.1 * DEF`. The default interpretation of displayed 125% Crit DMG is a total x1.25 multiplier; the alternative remains configurable. These assumptions should not be presented as controlled gameplay proof.

All objectives are non-decreasing in modeled gear stats; negative guide weights are ignored. This property underpins search bounds.

Build grade is separate from search score:

```text
grade percent = 0.8 * mean(six piece ratings) + 0.2 * relative role contribution
```

The reference is that preset's standard legendary +5 build with recommended mains, sets and useful substats. Empty slots contribute zero piece rating. The role contribution uses the same partner and character settings. SS starts at 100%, SS+ at 106%, SSS at 113%, SSS+ at 121%, WTF at 130%, and WTF+ at 140%. A missed required goal caps the grade at B+; a missed optional goal caps it at A+.

**Changing preset or scoring basis changes the benchmark.** Equal gear can receive different grades; a downgrade after selecting another preset does not itself establish worse combat performance. Roll quality and upgrade potential are separate measures. No new blanket mainstat multiplier is applied.

Implementation: `calc/objectives.ts`, `calc/buildRank.ts`, `calc/pieceRating.ts`, `calc/rolls.ts`, `calc/potential.ts`.

## Sets and legal builds

The current bundle contains **22 sets**. By default an active set effect counts once, including when wearing two copies of a two-piece set; this was verified in the game. The alternate stacking setting remains available. Plain stat effects enter the gear vector; conditional effects enter the objective at their configured uptimes/shares. A recommended conditional effect at zero uptime is disclosed in the Optimizer.

Legal builds use at most one eligible piece per slot. A slot can be empty only when no eligible piece exists. The pool respects ownership/priority restrictions, locked characters, reservations, rarity/level/set/mainstat filters and pinned slots. Required set combinations and optional extra two-piece bonuses are never silently relaxed. Broken pieces are allowed only by the selected set rules.

Implementation: `calc/sets.ts`, `optimizer/prepare.ts`, `optimizer/setRules.ts`.

## Exact search and limits

Single-character search uses branch and bound, assigning Ideal, Desire, Imagination, Shock, Suppression and Denial in that order. Safe pruning includes N-dominance within relevant set classes, optimistic stat bounds, separable linear bounds/set knapsack, damage upper bounds, and conservative target feasibility. The actual leaf checks use the configured model and goal layers.

CPU workers split the first slot into disjoint partitions, share safe cutoffs and merge their top results. Automatic thread count leaves one hardware thread free and caps at eight. Diversity, a candidate cap and small pools use one worker. The GPU is not used. Workers retire after inactivity; worker failure rejects pending work rather than leaving searches stuck.

When no build meets all goals, the enabled closest-build fallback searches with shortfall penalties. It does not relax required sets. Diversity selects sufficiently different builds from a limited top-K result list and reports that scope.

Completing an uncapped exact search proves optimality **within this model and eligible inventory**. Stop, a time/node limit or a candidate cap gives best found results with the applicable limitation. A proof does not validate every game formula or unknown interaction. Roster optimization combines limited per-character candidate lists and repairs conflicts; it is not a proof of the best possible whole-account allocation.

Optimizer and Compare invalidate results when relevant inputs/settings change. Outdated optimizer results cannot be applied from either page. Saved builds remain equipment selections that can be rescored under current settings.

Implementation: `optimizer/search.ts`, `optimizer/linearBound.ts`, `optimizer/parallel.ts`, `optimizer/client.ts`, `optimizer/rosterCombine.ts`, `ui/searchInputs.ts`.

## Verification and maintenance

Tests compare the optimized search with `optimizer/bruteForce.ts` across randomized inventories, goal layers, set restrictions and objectives. The brute-force implementation is deliberately retained as an independent search reference. Additional tests cover parallel partition/merge behavior, worker errors, persistence/recovery, import, OCR parsing and UI flows.

`npm run test:perf` measures synthetic search/filter cases. Its partition timings are sequential estimates, not real concurrent speed-up measurements; default guide-score timings should not be compared directly with old kit-damage timings. Inventory filters and account constraints change workload substantially.

Bundled inputs are a dated snapshot. Matching local source files establishes transcription consistency, not that every online recommendation is current. See [DATA_MAINTENANCE.md](DATA_MAINTENANCE.md) for refreshes, [LIMITATIONS.md](LIMITATIONS.md) for assumptions and [WORKFLOW.md](WORKFLOW.md) for release checks. Live game/helper acceptance is separate from automated tests.
