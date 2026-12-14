// Pure helpers of patch-update.mjs (kept apart so scripts/tests/laneD-importers.test.mjs can test them without running an update).
import path from 'node:path';

/** The rip made on 2026-11-20 that the app's data was last imported from (the owner, 2026-11-26: part of the auto-pick). */
export const KNOWN_RIP = '11202026_Rip';
const VALUE_FLAGS = ['--rip', '--only', '--patch-date'];

export function parseArgs(argv) {
  // A flag that needs a value but has none (or is followed by another flag) is an error, never a silent fall-back to a full run or an auto-picked rip.
  const value = (flag) => {
    const i = argv.indexOf(flag);
    if (i < 0) return null;
    const v = argv[i + 1];
    if (v === undefined || v === '' || v.startsWith('--')) throw new Error(`${flag} needs a value (for example ${flag === '--only' ? '--only importers' : '--rip "<rip folder>"'}).`);
    return v;
  };
  return {
    noBuild: argv.includes('--no-build'),
    apply: argv.includes('--apply'),
    ripNow: argv.includes('--rip-now'),
    ripArg: value('--rip'),
    only: value('--only'),
    // the owner, 2026-12-03: the game version shown to users is the official patch notes date, never the rip date.
    patchDate: value('--patch-date'),
    // The first argument that is neither a flag nor a flag's value is the game's manifest.ssra.
    pack: argv.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(argv[i - 1])) ?? null,
  };
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * Every rip folder the app's scripts read (traced 2026-11-29). A game update needs all of them, or new content is missing:
 *   db                 game tables (all importers)            text/en        English names and descriptions
 *   face/character     character and partner art, class crops face/mob       boss portraits (import_bosses --pictures)
 *   piece, img         fragment slot and set icons            item/relics    relic pictures (import_relic_icons)
 *   card_illustration  card pictures (build_card_art)
 * About 1.3 GB, instead of about 30 GB for a full rip. A new script that reads another rip folder must add it here.
 */
export const RIP_FOLDERS = ['db', 'text/en', 'face/character', 'face/mob', 'piece', 'img', 'item/relics', 'card_illustration'];

/** The ripper command line for the folders above. */
export const ripperArgs = (pack, out) => ['--pack', pack, '--out', out, ...RIP_FOLDERS.flatMap((f) => ['--folder', f])];

/** The folders of RIP_FOLDERS a rip does not have (an older or partial rip); the update stops instead of silently skipping new art. */
export const missingRipFolders = (rip, exists) => RIP_FOLDERS.filter((f) => !exists(path.join(rip, ...f.split('/'))));

/** Folder names the update looks for, in order: today's rip under either naming, then the recorded 11202026_Rip. */
export function ripCandidates(now) {
  const stamp = `${pad(now.getMonth() + 1)}${pad(now.getDate())}${now.getFullYear()}`;
  return { today: `SSRA Rip ${stamp}`, list: [`SSRA Rip ${stamp}`, `${stamp}_Rip`, KNOWN_RIP] };
}

/** The date of a rip folder named "SSRA Rip MMDDYYYY" or "MMDDYYYY_Rip" as YYYYMMDD (sortable), or null. */
export function ripDate(name) {
  const m = /^(?:SSRA Rip (\d{8})|(\d{8})_Rip)$/.exec(name);
  if (!m) return null;
  const s = m[1] ?? m[2];
  return `${s.slice(4)}${s.slice(0, 4)}`;
}

/**
 * Chooses the rip folder. `--rip <folder>` always wins. Otherwise today's rip (either naming), then the NEWEST dated rip folder that
 * has a db folder (2026-11-29: a rip made a day or more before the update is used, not skipped for the older recorded one), then the
 * recorded 11202026_Rip. With `--rip-now` only today's own folder counts (so a fresh rip is made). When nothing exists, `found` is false
 * and `rip` is today's folder (the caller then rips into it). `listDirs` returns the folder names in ripperDir.
 */
export function pickRip({ ripperDir, now, ripArg, ripNow = false, hasDb, listDirs = () => [] }) {
  if (ripArg) return { rip: path.resolve(ripArg), found: hasDb(path.resolve(ripArg)), fromArg: true, recorded: false, today: false };
  const { today, list } = ripCandidates(now);
  const dated = listDirs()
    .filter((n) => ripDate(n))
    .sort((a, b) => ripDate(b).localeCompare(ripDate(a)));
  const order = ripNow ? [today] : [...list.slice(0, 2), ...dated, KNOWN_RIP];
  for (const name of order) {
    const dir = path.join(ripperDir, name);
    if (hasDb(dir)) return { rip: dir, found: true, fromArg: false, recorded: name === KNOWN_RIP, today: list.slice(0, 2).includes(name) };
  }
  return { rip: path.join(ripperDir, today), found: false, fromArg: false, recorded: false, today: true };
}

const SCRIPT = (name) => `scripts/data-extraction/${name}`;

/**
 * The four importers in run order. preview (default): each one diffs against the app and writes its proposal into `previewDir` only
 * (--dry-run --out); the app is untouched. apply: each one writes into the app. The relic icons read the icon names of the
 * previewed relics.json, because the app's own file is not updated yet in a preview.
 */
export function importerPlan({ rip, apply, previewDir }) {
  const mode = apply ? [] : ['--dry-run', '--out', previewDir];
  return [
    { id: 'relics', title: 'Relics (seasons, sources, effect lines)', args: ['-I', SCRIPT('import_relics.py'), '.', rip, ...mode] },
    {
      id: 'relic-icons',
      title: 'Relic pictures',
      args: ['-I', SCRIPT('import_relic_icons.py'), '.', rip, ...mode, ...(apply ? [] : ['--relics-json', path.join(previewDir, 'data', 'game', 'relics.json')])],
    },
    { id: 'bosses', title: 'Bosses (Chaos, Sortie, Great Rift rows, attributes, portraits)', args: ['-I', SCRIPT('import_bosses.py'), '.', rip, '--pictures', ...mode] },
    { id: 'character-play', title: 'Character play styles (Relic advisor data)', args: ['-I', SCRIPT('import_character_play.py'), '.', rip, ...mode] },
    { id: 'character-cards', title: 'Character cards (game numbers for the Relics compare estimate)', args: ['-I', SCRIPT('import_character_cards.py'), '.', rip, ...mode] },
  ];
}

/** Reads the `SUMMARY <label>: added=A changed=C removed=R` lines the importers print. */
export function parseSummaries(output) {
  const rows = [];
  for (const m of String(output).matchAll(/^SUMMARY ([\w-]+): added=(\d+) changed=(\d+) removed=(\d+)\s*$/gm)) {
    rows.push({ label: m[1], added: +m[2], changed: +m[3], removed: +m[4] });
  }
  return rows;
}

export const pending = (rows) => rows.filter((r) => r.added + r.changed + r.removed > 0);
