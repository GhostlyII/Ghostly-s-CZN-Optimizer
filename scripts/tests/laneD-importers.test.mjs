// Fixture tests of the four rip importers and the update script's helpers (Phase 6, lane D, 2026-11-27).
// Run: node --test scripts/tests/laneD-importers.test.mjs   (also pulled in by `npm run test:workflow`).
// Every test builds a tiny fake rip and a fake app folder in the OS temp folder; the real rip, the real app data and the game are never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildBosses, buildPlay, buildRelics, png, readJson, writeJson } from './laneD-fixtures.mjs';
import { importerPlan, missingRipFolders, parseArgs, parseSummaries, pending, pickRip, ripDate, ripperArgs, KNOWN_RIP, RIP_FOLDERS } from '../patch-update-lib.mjs';

const scripts = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const app = path.dirname(scripts);
const tools = path.resolve(app, '..', 'tools');
const venvPython = path.join(tools, 'python-env', 'Scripts', 'python.exe');
const python = fs.existsSync(venvPython) ? venvPython : 'python';
const havePillow = spawnSync(python, ['-I', '-c', 'import PIL'], { encoding: 'utf8' }).status === 0;
const skip = havePillow ? false : 'Python with Pillow not found (tools\\python-env)';

// ---- fixture helpers ----------------------------------------------------------------------------------------------------------
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'czno-laneD-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const appDir = path.join(root, 'app');
  const rip = path.join(root, 'tools', 'fixture_Rip');
  const out = path.join(root, 'preview');
  fs.mkdirSync(path.join(appDir, 'data', 'game'), { recursive: true });
  return { root, appDir, rip, out };
}
function runImporter(name, ws, extra = []) {
  const r = spawnSync(python, ['-I', path.join(scripts, 'data-extraction', name), ws.appDir, ws.rip, ...extra], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${name} ${extra.join(' ')} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}
const summary = (stdout, label) => parseSummaries(stdout).find((r) => r.label === label);

test('the roster importer keeps character citations and leaves the profile file untouched', (t) => {
  const ws = workspace(t);
  const put = (file, value) => writeJson(path.join(ws.appDir, 'data', file + '.json'), value);
  const base = { atk: 140, def: 100, hp: 180 };
  put('sources/prydwen/characters.extract', []);
  put('sources/curated/sproot-profiles', { characters: { unit: { tab: 'Unit', gid: 2 } } });
  put('sources/curated/game8-profiles', { characterInfo: { unit: { name: 'Unit', rarity: 4, class: 'hunter', attribute: 'order', faction: 'test' } } });
  put('sources/curated/game-screens', {
    archive: { unit: { level1: base, max: { atk: 250, def: 250, hp: 250 } } },
    measuredLevel60: { unit: base }, level60Estimate: { reference: 'unit', characters: [] }, potentials: {},
  });
  put('sources/czngg/characters.extract', { characters: [] });
  put('game/assets', { characters: {} });
  put('game/game-tables', {});
  const profileFile = path.join(ws.appDir, 'data/game/profiles.json');
  const sentinel = '{"profiles":[{"id":"existing-record"}]}\n';
  fs.writeFileSync(profileFile, sentinel);
  runImporter('build_game_data.py', ws);
  const [unit] = readJson(path.join(ws.appDir, 'data/game/characters.json')).characters;
  assert.equal(unit.id, 'unit');
  assert.equal(unit.sources[0].source, 'sproot-sheet');
  assert.equal(fs.readFileSync(profileFile, 'utf8'), sentinel);
});

test('each boss encounter retains its game rank when the party also appears on a community sheet', (t) => {
  const ws = workspace(t);
  const put = (file, value) => writeJson(path.join(ws.appDir, 'data', file + '.json'), value);
  const members = ['alpha', 'beta', 'gamma'];
  put('game/characters', { characters: members.map((id) => ({ id })) });
  put('game/assets', { characters: Object.fromEntries(members.map((id, i) => [id, { gameId: i + 1 }])) });
  const encounters = [1, 2].map((phase) => ({ id: 'boss-phase-' + phase, bossId: '9000', season: 6, phase, members: [3, 2, 1] }));
  put('game/bosses', { source: 'SSRA Rip 12022026', recommendedTeams: encounters });
  put('sources/curated/sproot-teams', { retrieved: '2026-10-15', sheets: { alpha: { teams: [members], roles: [] } } });
  put('sources/curated/team-roles', { prydwen: { activeDps: [], passiveDps: [], support: {} }, sprootOnly: [] });
  put('sources/prydwen/teams.extract', { retrieved: '2026-10-14', teams: [{ members, pages: ['beta'], tier: 'T1' }] });
  put('sources/curated/prydwen-manual-profiles', { characters: {} });
  put('sources/curated/sproot-unit-roles', { roles: {} });
  put('sources/curated/review-kits', { kits: {} });
  runImporter('build_teams.py', ws);
  const { teams, retrieved } = readJson(path.join(ws.appDir, 'data/game/teams.json'));
  assert.deepEqual(teams.map((team) => [team.source, team.sourceRank]), [
    ['game-teams', 0], ['game-teams', 0], ['sproot-teams', 1], ['prydwen-teams', 1],
  ]);
  for (const [i, encounter] of encounters.entries()) {
    assert.deepEqual(teams[i].members, [...members].reverse());
    assert.deepEqual([teams[i].recommendationId, teams[i].bossId, teams[i].season, teams[i].phase],
      [encounter.id, encounter.bossId, encounter.season, encounter.phase]);
  }
  assert.equal(retrieved['game-teams'], '2026-12-02');
  assert.deepEqual(teams[2].ranks, { alpha: 0 });
  assert.equal(teams[3].tier, 'T1');
});

/**
 * The same five checks for every JSON importer: a dry run writes nothing, --out writes only into the folder, applying writes into the app,
 * a second dry run finds no change, and a changed rip is reported as added / changed / removed without touching the app.
 */
function jsonScenario({ script, label, rel, build, totalsV1, listLines, extra = [] }) {
  return (t) => {
    const ws = workspace(t);
    const appFile = path.join(ws.appDir, rel);
    build(ws, 1);

    let out = runImporter(script, ws, ['--dry-run', ...extra]);
    assert.ok(!fs.existsSync(appFile), 'dry run must not write the app file');
    assert.ok(!fs.existsSync(ws.out));
    assert.match(out, /dry run, nothing written/);
    assert.deepEqual(summary(out, label), { label, ...totalsV1 });

    out = runImporter(script, ws, ['--out', ws.out, ...extra]);
    assert.ok(fs.existsSync(path.join(ws.out, rel)), '--out writes into the folder');
    assert.ok(!fs.existsSync(appFile), '--out must not touch the app');
    assert.match(out, /the app is untouched/);
    const proposal = readJson(path.join(ws.out, rel));

    runImporter(script, ws, extra); // apply
    assert.deepEqual(readJson(appFile), proposal, 'apply writes the same file --out proposed');
    out = runImporter(script, ws, ['--dry-run', ...extra]);
    assert.deepEqual(summary(out, label), { label, added: 0, changed: 0, removed: 0 }, `second run should find nothing:\n${out}`);

    build(ws, 2);
    const before = fs.readFileSync(appFile, 'utf8');
    out = runImporter(script, ws, ['--dry-run', ...extra]);
    assert.equal(fs.readFileSync(appFile, 'utf8'), before, 'dry run leaves the app file byte for byte');
    for (const re of listLines) assert.match(out, re);
  };
}

// ---- import_character_play ----------------------------------------------------------------------------------------------------
test(
  'import_character_play: dry run, --out, apply, and an added / changed / removed diff',
  { skip },
  jsonScenario({
    script: 'import_character_play.py',
    label: 'character-play',
    rel: path.join('data', 'game', 'character-play.json'),
    build: buildPlay,
    totalsV1: { added: 2, changed: 0, removed: 0 },
    listLines: [/character-play characters: 2 now, \+1 added, ~1 changed, -1 removed/, /\+ app9003/, /~ app9001  Test Hero  \[guide: "Guide sentence" -> "New guide sentence"\]/, /- app9002/],
  }),
);
test('import_character_play: Bind is read as a card talent, the keyword is kept', { skip }, (t) => {
  const ws = workspace(t);
  buildPlay(ws, 1);
  runImporter('import_character_play.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'character-play.json'));
  assert.equal(doc.meta.rip, 'fixture_Rip');
  assert.deepEqual(doc.characters.app9001.talents, { TALENT_BIND: 1 });
  assert.deepEqual(doc.characters.app9001.cards[0].keywords, ['Damage']);
  assert.equal(doc.characters.app9001.attribute, 'passion');
});

// ---- import_relics ------------------------------------------------------------------------------------------------------------
test(
  'import_relics: dry run, --out, apply, and an added / changed / removed diff',
  { skip },
  jsonScenario({
    script: 'import_relics.py',
    label: 'relics',
    rel: path.join('data', 'game', 'relics.json'),
    build: buildRelics,
    totalsV1: { added: 2 + 1 + 5, changed: 0, removed: 0 }, // 2 items, 1 stat tier, 5 rarity rates
    listLines: [/relics items: 2 now, \+1 added, ~1 changed, -1 removed/, /\+ eq_c {2}Gamma Charm/, /~ eq_a {2}Alpha Sword {2}\[name: "Alpha Blade" -> "Alpha Sword"\]/, /- eq_b {2}Beta Shell/],
  }),
);
test('import_relics: the effect line is resolved, scoped and classified; developer test rows are dropped', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  runImporter('import_relics.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json'));
  assert.deepEqual(doc.items.map((i) => i.id), ['eq_a', 'eq_c']);
  const a = doc.items.find((i) => i.id === 'eq_a');
  assert.equal(a.slot, 'weapon');
  assert.equal(a.lines[0].text, '+10% Attack');
  assert.deepEqual(a.lines[0].stats, [{ stat: 'atkPct', value: 10 }]);
  assert.equal(a.lines[0].scope, 'self');
  assert.equal(a.newInSeason, 'disaster_s01');
  assert.deepEqual(a.seasons, ['ds01']);
  assert.equal(doc.meta.unresolvedLines, 0);
});

test('import_relics: relic(multi) pieces are Joint Operation only (jointOnly, no Chaos world); a rip without that table has none', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  runImporter('import_relics.py', ws);
  assert.ok(readJson(path.join(ws.appDir, 'data', 'game', 'relics.json')).items.every((i) => i.jointOnly === false));
  const db = (n) => path.join(ws.rip, 'db', n);
  writeJson(db('relic(multi)@relic.json'), [{
    id: 'eq_mp_001', relic_type: 'EQUIP_ARMOR', rarity: 'RARITY_UNIQUE', name: 'name_eq_a', s5_description: 'desc_eq_a', s5_link_cs_id: '[cs1]', s5_cs_value: '[10]', s5_nb_eff_value: '', s5_link_nb_eff_id: '',
    link_extra_tag_id: '[ds01]', assault_tag: '', hammer_use: 'n', icon_name: 'item/relics/icon_eq_mp_001', reward_tag: '',
  }]);
  for (const f of ['cs', 'skill_eff', 'nb_eff', 'tooltip']) writeJson(db(`relic(multi)@${f}.json`), []);
  runImporter('import_relics.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json'));
  const mp = doc.items.find((i) => i.id === 'eq_mp_001');
  assert.equal(mp.table, 'multi');
  assert.equal(mp.jointOnly, true);
  assert.equal(mp.sortieOnly, false);
  assert.deepEqual(mp.chaosWorlds, []);
  assert.equal(doc.items.filter((i) => i.jointOnly).length, 1);
});

test('import_relics: 5.0.140 a piece the collection book does not list is filed by its season tag; 2026-12-12 rule 1: the season tag also wins over the book; a Sortie piece gets none', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  const db = (n) => path.join(ws.rip, 'db', n);
  const rel = (id, tag, slot = 'EQUIP_ACC') => ({ id, relic_type: slot, rarity: 'RARITY_RARE', name: `name_${id}`, s5_description: 'desc_eq_a', s5_link_cs_id: '[cs1]', s5_cs_value: '[10]', s5_nb_eff_value: '', s5_link_nb_eff_id: '', link_extra_tag_id: `[${tag}]`, assault_tag: '', hammer_use: 'n', icon_name: `item/relics/icon_${id}`, reward_tag: '' });
  // eq_a: tag ds02, in no book -> chaos_07 (ds02 = disaster_s02 = chaos_07). eq_c: tag ds02 but the book lists it under chaos_03 -> the book wins. eq_s: Sortie piece with tag ds02 -> none.
  writeJson(db('relic@relic.json'), [rel('eq_a', 'ds02', 'EQUIP_WEAPON'), rel('eq_c', 'ds02')]);
  writeJson(db('relic(assault)@relic.json'), [rel('eq_s', 'ds02', 'EQUIP_ARMOR')]);
  writeJson(db('chaos@chaos.json'), [{ id: 'chaos_03', sort: '3', title: 'c3', link_savedata_season_id: 'ss03' }, { id: 'chaos_07', sort: '7', title: 'c7', link_savedata_season_id: 'ss07' }]);
  writeJson(db('savedata_season@savedata_season.json'), [{ id: 'ss03', link_disaster_season_id: 'disaster_s01' }, { id: 'ss07', link_disaster_season_id: 'disaster_s02' }]);
  writeJson(db('chaos_collection_relic@chaos_collection_relic.json'), [{ id: 'chaos_03_relic_01', link_relic_id: 'eq_c', point: '[1]' }]);
  runImporter('import_relics.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json'));
  const worlds = (id) => doc.items.find((i) => i.id === id).chaosWorlds;
  assert.deepEqual(worlds('eq_a'), ['chaos_07']);
  assert.deepEqual(worlds('eq_c'), ['chaos_07']); // 2026-12-12 relic world rule 1: a dsNN piece is only in season NN's world
  assert.deepEqual(worlds('eq_s'), []);
});

test('import_relics: a ^card@id^ placeholder becomes the card name; an unnamed id reads "a special card" without a count; names never change kinds', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  const textFile = path.join(ws.rip, 'text', 'en', 'text.json');
  const text = readJson(textFile).filter((e) => e.id !== 'desc_eq_a' && e.id !== 'desc_eq_c');
  text.push(
    { id: 'desc_eq_a', text: 'At the start of battle, create #rev_0_0# ^card@card_arena_x1^' },
    { id: 'desc_eq_c', text: 'Create #rev_0_0# ^card@card_arena_none^ each odd turn' },
    { id: 'card@name@card_arena_x1', text: 'Shield Blast' },
  );
  writeJson(textFile, text);
  runImporter('import_relics.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json'));
  const line = (id) => doc.items.find((i) => i.id === id).lines[0];
  assert.equal(line('eq_a').text, 'At the start of battle, create 10 Shield Blast');
  assert.equal(line('eq_c').text, 'Create a special card each odd turn');
  assert.ok(!line('eq_a').kinds.includes('shield'), 'the card name is not read as a Shield effect');
  assert.ok(!line('eq_a').keywords.includes('shield'));
  // createdCards names the card for the app (skipped by keyword tips, shown by the advisor): present for the named card, absent for the unnamed one
  assert.deepEqual(line('eq_a').createdCards, ['Shield Blast']);
  assert.ok(!('createdCards' in line('eq_c')), 'an unnamed card id has no createdCards');
  assert.ok(!JSON.stringify(doc).includes('^card@'));
});

// ---- import_bosses ------------------------------------------------------------------------------------------------------------
test(
  'import_bosses: dry run, --out, apply, and an added / changed / removed diff',
  { skip },
  jsonScenario({
    script: 'import_bosses.py',
    label: 'bosses',
    rel: path.join('data', 'game', 'bosses.json'),
    build: buildBosses,
    totalsV1: { added: 2 + 2 + 6, changed: 0, removed: 0 }, // 2 bosses, 2 encounters, 6 counters (counts are compared key by key)
    listLines: [/bosses bosses: 2 now, \+1 added, ~0 changed, -1 removed/, /\+ 3000102 {2}Fixture Boss 3000102/, /- 3000103 {2}Fixture Boss 3000103/, /~ 101 .*attributes/, /encounters: 2 now, \+1 added, ~1 changed, -1 removed/],
  }),
);
test('import_bosses: the ego colour becomes the attribute and the source names the rip folder', { skip }, (t) => {
  const ws = workspace(t);
  buildBosses(ws, 1);
  runImporter('import_bosses.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'bosses.json'));
  assert.equal(doc.source, 'fixture_Rip');
  assert.deepEqual(doc.encounters[0].attributes, ['passion']);
  assert.equal(doc.encounters[0].mode, 'chaos');
  assert.equal(doc.encounters[0].season, 1);
  assert.equal(doc.bosses[0].name, 'Fixture Boss 3000101');
});
test('import_bosses --pictures: dry run lists new pictures, --out writes them beside the proposal, the app stays clean', { skip }, (t) => {
  const ws = workspace(t);
  buildBosses(ws, 1);
  const appPics = path.join(ws.appDir, 'public', 'game', 'bosses');
  let out = runImporter('import_bosses.py', ws, ['--pictures', '--dry-run']);
  assert.match(out, /boss pictures: 2 new/);
  assert.ok(!fs.existsSync(appPics));
  out = runImporter('import_bosses.py', ws, ['--pictures', '--out', ws.out]);
  assert.deepEqual(fs.readdirSync(path.join(ws.out, 'public', 'game', 'bosses')).sort(), ['3000101.webp', '3000103.webp']);
  assert.ok(!fs.existsSync(appPics));
  runImporter('import_bosses.py', ws, ['--pictures']);
  assert.equal(fs.readdirSync(appPics).length, 2);
  out = runImporter('import_bosses.py', ws, ['--pictures', '--dry-run']);
  assert.match(out, /boss pictures: 0 new \[\], 0 with a newer source/);
});

// ---- import_relic_icons -------------------------------------------------------------------------------------------------------
test('import_relic_icons: dry run, --out, apply, newer source, unused pictures and --relics-json', { skip }, (t) => {
  const ws = workspace(t);
  const relicsFile = path.join(ws.appDir, 'data', 'game', 'relics.json');
  const appIcons = path.join(ws.appDir, 'public', 'game', 'relics');
  const ripIcon = (n) => path.join(ws.rip, 'item', 'relics', `${n}.png`);
  writeJson(relicsFile, { items: [{ icon: 'ic_a' }, { icon: 'ic_b' }, { icon: '' }] });
  fs.mkdirSync(path.dirname(ripIcon('x')), { recursive: true });
  for (const n of ['ic_a', 'ic_b', 'ic_c']) fs.writeFileSync(ripIcon(n), png(120, 120));

  let out = runImporter('import_relic_icons.py', ws, ['--dry-run']);
  assert.deepEqual(summary(out, 'relic-icons'), { label: 'relic-icons', added: 2, changed: 0, removed: 0 });
  assert.ok(!fs.existsSync(appIcons), 'dry run writes nothing');

  out = runImporter('import_relic_icons.py', ws, ['--out', ws.out]);
  assert.deepEqual(fs.readdirSync(path.join(ws.out, 'public', 'game', 'relics')).sort(), ['ic_a.webp', 'ic_b.webp']);
  assert.ok(!fs.existsSync(appIcons), '--out leaves the app alone');

  runImporter('import_relic_icons.py', ws); // apply
  assert.deepEqual(fs.readdirSync(appIcons).sort(), ['ic_a.webp', 'ic_b.webp']);
  out = runImporter('import_relic_icons.py', ws, ['--dry-run']);
  assert.deepEqual(summary(out, 'relic-icons'), { label: 'relic-icons', added: 0, changed: 0, removed: 0 });

  // A newer source file counts as changed; a picture no relic uses is listed (never deleted); the previewed relics.json is honoured.
  const future = new Date(Date.now() + 60000);
  fs.utimesSync(ripIcon('ic_a'), future, future);
  const preview = path.join(ws.root, 'preview-relics.json');
  writeJson(preview, { items: [{ icon: 'ic_a' }, { icon: 'ic_c' }] });
  out = runImporter('import_relic_icons.py', ws, ['--dry-run', '--relics-json', preview]);
  assert.deepEqual(summary(out, 'relic-icons'), { label: 'relic-icons', added: 1, changed: 1, removed: 0 });
  assert.match(out, /1 no longer used \['ic_b'\]/);
  assert.ok(fs.existsSync(path.join(appIcons, 'ic_b.webp')), 'unused pictures are never deleted');
});

// ---- the options themselves ---------------------------------------------------------------------------------------------------
test('the importers refuse unknown options and a missing --out folder', { skip }, (t) => {
  const ws = workspace(t);
  buildPlay(ws, 1);
  const run = (...extra) => spawnSync(python, ['-I', path.join(scripts, 'data-extraction', 'import_character_play.py'), ws.appDir, ws.rip, ...extra], { encoding: 'utf8' });
  assert.notEqual(run('--dryrun').status, 0);
  assert.notEqual(run('--out').status, 0);
  assert.equal(run('--out=' + ws.out).status, 0);
  assert.ok(fs.existsSync(path.join(ws.out, 'data', 'game', 'character-play.json')));
});

// ---- patch-update helpers (no Python needed) ----------------------------------------------------------------------------------
test('parseArgs: flags, values and the manifest path', () => {
  assert.deepEqual(parseArgs([]), { noBuild: false, apply: false, ripNow: false, ripArg: null, only: null, patchDate: null, pack: null });
  const a = parseArgs(['D:\\g\\manifest.ssra', '--rip', 'X:\\r', '--only', 'importers', '--apply', '--no-build', '--rip-now', '--patch-date', '2026-12-01']);
  assert.deepEqual(a, { noBuild: true, apply: true, ripNow: true, ripArg: 'X:\\r', only: 'importers', patchDate: '2026-12-01', pack: 'D:\\g\\manifest.ssra' });
  assert.equal(parseArgs(['--rip', 'X:\\r']).pack, null);
});
test('pickRip: --rip wins; today first, then <date>_Rip, then 11202026_Rip; --rip-now only counts today; nothing found = rip into today', () => {
  const now = new Date(2026, 10, 27); // 27 November 2026
  const ripperDir = path.join('T', 'CZN Ripper');
  const has = (...names) => (dir) => names.some((n) => dir === path.join(ripperDir, n));
  const pick = (hasDb, extra = {}) => pickRip({ ripperDir, now, ripArg: null, hasDb, ...extra });

  assert.equal(pick(has(KNOWN_RIP)).rip, path.join(ripperDir, '11202026_Rip'));
  assert.equal(pick(has(KNOWN_RIP)).recorded, true);
  assert.equal(pick(has('11272026_Rip', KNOWN_RIP)).rip, path.join(ripperDir, '11272026_Rip'));
  assert.equal(pick(has('SSRA Rip 11272026', '11272026_Rip', KNOWN_RIP)).rip, path.join(ripperDir, 'SSRA Rip 11272026'));
  assert.equal(pick(has('11272026_Rip', KNOWN_RIP)).recorded, false);

  const fresh = pick(has(KNOWN_RIP), { ripNow: true });
  assert.deepEqual([fresh.found, fresh.rip], [false, path.join(ripperDir, 'SSRA Rip 11272026')]);
  const none = pick(() => false);
  assert.deepEqual([none.found, none.rip], [false, path.join(ripperDir, 'SSRA Rip 11272026')]);

  const arg = pickRip({ ripperDir, now, ripArg: 'C:\\somewhere\\Rip', hasDb: () => true });
  assert.deepEqual([arg.fromArg, arg.found, path.basename(arg.rip)], [true, true, 'Rip']);
  assert.equal(pickRip({ ripperDir, now, ripArg: 'C:\\nowhere', hasDb: () => false }).found, false);

  // 2026-11-29: a rip made before the update day is the newest one and wins over the recorded rip (a Dahlia rip is not skipped).
  const dirs = () => ['11202026_Rip', 'SSRA Rip 12052026', '12012026_Rip', 'notes', 'SSRA Rip 10212026'];
  const later = pickRip({ ripperDir, now: new Date(2026, 11, 7), ripArg: null, hasDb: has(...dirs()), listDirs: dirs });
  assert.deepEqual([later.rip, later.recorded, later.today], [path.join(ripperDir, 'SSRA Rip 12052026'), false, false]);
  // Today's rip still comes first; --rip-now still ignores the older ones.
  const todayToo = pickRip({ ripperDir, now: new Date(2026, 11, 5), ripArg: null, hasDb: has(...dirs()), listDirs: dirs });
  assert.equal(todayToo.today, true);
  assert.equal(pickRip({ ripperDir, now: new Date(2026, 11, 7), ripArg: null, ripNow: true, hasDb: has(...dirs()), listDirs: dirs }).found, false);
  assert.equal(ripDate('SSRA Rip 12052026'), '20261205');
  assert.equal(ripDate('12012026_Rip'), '20261201');
  assert.equal(ripDate('notes'), null);
});
test('RIP_FOLDERS: the ripper gets every folder the scripts read; a rip without one of them is reported', () => {
  assert.deepEqual(RIP_FOLDERS, ['db', 'text/en', 'face/character', 'face/mob', 'piece', 'img', 'item/relics', 'card_illustration']);
  const args = ripperArgs('M', 'O');
  assert.deepEqual(args.slice(0, 4), ['--pack', 'M', '--out', 'O']);
  assert.deepEqual(args.filter((_, i) => args[i - 1] === '--folder'), RIP_FOLDERS);
  const have = new Set(['db', path.join('text', 'en'), path.join('face', 'character'), 'piece', 'img'].map((f) => path.join('R', f)));
  assert.deepEqual(missingRipFolders('R', (p) => have.has(p)), ['face/mob', 'item/relics', 'card_illustration']);
  assert.deepEqual(missingRipFolders('R', () => true), []);
});
test('RIP_FOLDERS: matches the folders in Rip Game Data.bat and covers every rip folder the Python scripts read', () => {
  // The ripper folder lives outside the repo (tools\CZN Ripper); a copy without it only checks the scripts.
  const batPath = path.join(tools, 'CZN Ripper', 'Rip Game Data.bat');
  if (fs.existsSync(batPath)) {
    const batFolders = [...fs.readFileSync(batPath, 'utf8').matchAll(/--folder (\S+)/g)].map((m) => m[1]);
    assert.deepEqual(batFolders, RIP_FOLDERS);
  }
  const dir = path.join(app, 'scripts', 'data-extraction');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.py'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/os\.path\.join\(RIP, "([^"]+)"(?:, "([^"]+)")?/g)) {
      const rel = m[2] && !m[2].includes('.') && !m[2].includes('{') ? `${m[1]}/${m[2]}` : m[1];
      assert.ok(RIP_FOLDERS.some((r) => rel === r || rel.startsWith(`${r}/`) || r.startsWith(`${rel}/`)), `${f} reads ${rel} from the rip, which RIP_FOLDERS does not rip`);
    }
  }
});
test('importerPlan: preview mode never writes into the app; apply writes into it; the icons follow the previewed relics.json', () => {
  const preview = path.join('P', 'prev');
  const plan = importerPlan({ rip: 'R', apply: false, previewDir: preview });
  assert.deepEqual(plan.map((p) => p.id), ['relics', 'relic-icons', 'bosses', 'character-play', 'character-cards']);
  for (const p of plan) {
    assert.ok(p.args.includes('--dry-run') && p.args.includes('--out'), `${p.id} previews`);
    assert.equal(p.args[p.args.indexOf('--out') + 1], preview);
    assert.equal(p.args[0], '-I');
  }
  assert.equal(plan[1].args[plan[1].args.indexOf('--relics-json') + 1], path.join(preview, 'data', 'game', 'relics.json'));
  assert.ok(plan[2].args.includes('--pictures'));
  const applied = importerPlan({ rip: 'R', apply: true, previewDir: preview });
  for (const p of applied) assert.ok(!['--dry-run', '--out', '--relics-json'].some((f) => p.args.includes(f)), `${p.id} applies`);
});
test('parseSummaries and pending read the importers\' SUMMARY lines', () => {
  const rows = parseSummaries('x\nSUMMARY relics: added=0 changed=0 removed=0\nnoise\nSUMMARY boss-pictures: added=2 changed=0 removed=1\n');
  assert.deepEqual(rows.map((r) => r.label), ['relics', 'boss-pictures']);
  assert.deepEqual(pending(rows).map((r) => r.label), ['boss-pictures']);
});

test('review: --only / --rip without a value is an error, never a full run or an auto-picked rip', () => {
  for (const argv of [['--only'], ['--rip'], ['--only', '--apply'], ['--rip', '--rip-now'], ['--apply', '--rip']]) {
    assert.throws(() => parseArgs(argv), /needs a value/, argv.join(' '));
  }
  assert.throws(() => parseArgs(['--only']), /--only importers/);
  // The real script exits non-zero before it looks for a rip or runs anything.
  for (const flag of ['--only', '--rip']) {
    const r = spawnSync(process.execPath, [path.join(scripts, 'patch-update.mjs'), flag], { encoding: 'utf8', timeout: 20000 });
    assert.equal(r.status, 1, flag);
    assert.match(r.stderr, /needs a value/);
    assert.doesNotMatch(r.stdout, /new patch update/);
  }
});

test('review: the meta.json game-version stamp is skipped while importer changes are pending', () => {
  const src = fs.readFileSync(path.join(scripts, 'patch-update.mjs'), 'utf8');
  const guard = src.indexOf('if (dataChanged && importers.pending.length)');
  const stamp = src.indexOf('meta.dataVersion =');
  assert.ok(guard > 0 && stamp > guard, 'the pending-importers branch must come before the stamp');
  assert.match(src.slice(guard, stamp), /else if \(dataChanged\)/);
  const bat = fs.readFileSync(path.join(app, 'Update Game Data.bat'), 'utf8');
  assert.ok(bat.includes('ONLY those four importers'));
  assert.match(bat, /import_game_tables\.py[^\n]*update_art_from_rip\.py[^\n]*\r?\nrem still write into the app on a default run/);
  assert.match(fs.readFileSync(path.join(app, 'docs', 'DATA_MAINTENANCE.md'), 'utf8'), /only these four: `import_game_tables\.py` and `update_art_from_rip\.py` still write into the app/);
});

// ---- old wording for the math, new wording on screen (the owner, 2026-12-01) -------------------------------------------------------------
const overlayFile = (ws) => path.join(ws.appDir, 'scripts', 'data-extraction', 'legacy-text.json');
const setText = (ws, entries) => {
  const file = path.join(ws.rip, 'text', 'en', 'text.json');
  const ids = new Set(entries.map((e) => e.id));
  writeJson(file, [...readJson(file).filter((e) => !ids.has(e.id)), ...entries]);
};
const relicRow = (id) => ({ id, relic_type: 'EQUIP_WEAPON', rarity: 'RARITY_RARE', name: `name_${id}`, s5_description: `desc_${id}`, s5_link_cs_id: '[cs1]', s5_cs_value: '[10]', s5_nb_eff_value: '', s5_link_nb_eff_id: '', link_extra_tag_id: '[ds01]', assault_tag: '', hammer_use: 'n', icon_name: `item/relics/icon_${id}`, reward_tag: '' });

test('make_legacy_text: keeps only changed ids of the listed families that both rips have', { skip }, (t) => {
  const ws = workspace(t);
  const oldRip = path.join(ws.root, 'tools', 'old_Rip');
  const newRip = path.join(ws.root, 'tools', 'new_Rip');
  const rows = (o) => Object.entries(o).map(([id, text]) => ({ id, text }));
  writeJson(path.join(oldRip, 'text', 'en', 'text.json'), rows({ 'card@desc@a': 'old a', 'tooltip@desc@b': 'old b', 'potential_node@desc@c': 'same', 'monster@name@d': 'old d', 'relic@reinforce@e': 'old e', 'combatant_limit_break@desc@f': 'old f', 'card@desc@gone': 'gone' }));
  writeJson(path.join(newRip, 'text', 'en', 'text.json'), rows({ 'card@desc@a': 'new a', 'tooltip@desc@b': 'new b', 'potential_node@desc@c': 'same', 'monster@name@d': 'new d', 'relic@reinforce@e': 'new e', 'combatant_limit_break@desc@f': 'new f', 'card@desc@fresh': 'fresh' }));
  const outFile = path.join(ws.root, 'legacy-text.json');
  const r = spawnSync(python, ['-I', path.join(scripts, 'data-extraction', 'make_legacy_text.py'), oldRip, newRip, '--out', outFile], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const doc = readJson(outFile);
  assert.equal(doc.madeFrom, 'old_Rip');
  assert.equal(doc.madeAgainst, 'new_Rip');
  assert.deepEqual(doc.text, { 'card@desc@a': 'old a', 'combatant_limit_break@desc@f': 'old f', 'relic@reinforce@e': 'old e', 'tooltip@desc@b': 'old b' });
});

test('import_relics with the old-wording overlay: stats and condition come from the old text, scope from the game text (gameText); a line-count mismatch keeps the old text only; an unresolved old placeholder falls back to the new text', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  const db = (n) => path.join(ws.rip, 'db', n);
  writeJson(db('relic@relic.json'), [relicRow('eq_a'), relicRow('eq_c'), relicRow('eq_d')]);
  // The rip holds the new wording; the overlay holds the old.
  setText(ws, [
    { id: 'desc_eq_a', text: 'On odd turns, +#rev_0_0#% Attack to allies' },
    { id: 'desc_eq_c', text: '+#rev_0_0#% Max HP<br>One more line' },
    { id: 'desc_eq_d', text: '+#rev_0_0#% Defense' },
  ]);
  writeJson(overlayFile(ws), {
    madeFrom: 'old_Rip',
    text: { desc_eq_a: 'On odd turns, +#rev_0_0#% Attack', desc_eq_c: '+#rev_0_0#% Max HP', desc_eq_d: '+#rev_5_0#% Defense' },
  });
  const out = runImporter('import_relics.py', ws);
  assert.match(out, /old wording kept for 3 texts \(legacy-text\.json from old_Rip/);
  assert.match(out, /old wording only \(line count differs\): eq_c/);
  assert.match(out, /new wording used \(old placeholders unresolved\): eq_d/);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json'));
  const line = (id) => doc.items.find((i) => i.id === id).lines[0];
  assert.equal(line('eq_a').text, 'On odd turns, +10% Attack');
  assert.deepEqual(line('eq_a').stats, [{ stat: 'atkPct', value: 10 }]);
  assert.equal(line('eq_a').condition, 'on odd turns');
  assert.equal(line('eq_a').scope, 'team', 'scope is read from the game text, which says "allies" (the old wording does not)');
  assert.equal(line('eq_a').gameText, 'On odd turns, +10% Attack to allies');
  assert.equal(doc.items.find((i) => i.id === 'eq_c').lines.length, 1);
  assert.equal(line('eq_c').text, '+10% Max HP');
  assert.ok(!('gameText' in line('eq_c')), 'a line-count mismatch keeps the old wording only');
  assert.equal(line('eq_d').text, '+10% Defense');
  assert.ok(!('gameText' in line('eq_d')));
  assert.equal(doc.meta.unresolvedLines, 0);
});

test('import_relics without an overlay: nothing changes and no line has gameText', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  setText(ws, [{ id: 'desc_eq_a', text: 'On odd turns, +#rev_0_0#% Attack to allies' }]);
  const out = runImporter('import_relics.py', ws);
  assert.ok(!/old wording kept/.test(out));
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json'));
  assert.equal(doc.items.find((i) => i.id === 'eq_a').lines[0].text, 'On odd turns, +10% Attack to allies');
  assert.ok(!JSON.stringify(doc).includes('gameText'));
});

test('import_character_cards: the card keeps the old text and gets gameText when the game words it differently; an unfilled old placeholder uses the new text', { skip }, (t) => {
  const ws = workspace(t);
  const db = (n) => path.join(ws.rip, 'db', n);
  writeJson(path.join(ws.appDir, 'data', 'game', 'characters.json'), { characters: [{ id: 'app9001', name: 'Test Hero' }] });
  writeJson(db('char_base@char_base.json'), [{ id: '9001', char_type: 'CHAR_COMBATANT', char_use_playable: 'YES', name: 'n9001' }]);
  writeJson(db('char_base@char_combatant.json'), [{ id: '9001', start_1_link_card_id: 'c_9001_01', start_2_link_card_id: 'c_9001_02' }]);
  const card = (id) => ({ id, name: `cn_${id}`, desc: `cd_${id}`, cost: '1', card_category: 'CARD_ATTACK', rarity: 'RARITY_COMMON', talent: '[TALENT_NONE]', link_skill_eff_id: '[ef1]', target_for_ui: 'TARGET_ONE' });
  writeJson(db('card@card.json'), [card('c_9001_01'), card('c_9001_02')]);
  writeJson(db('card@skill_eff.json'), [{ id: 'ef1', eff: 'SKILL_EFF_DMG', eff_value: '120', eff_value_type_1: 'VALUE_COMMON', eff_attr: '', eff_count_value: '1' }]);
  writeJson(path.join(ws.rip, 'text', 'en', 'text.json'), [
    { id: 'n9001', text: 'Test Hero' }, { id: 'cn_c_9001_01', text: 'Strike' }, { id: 'cn_c_9001_02', text: 'Slash' },
    { id: 'cd_c_9001_01', text: 'Hit one enemy for #result_coeff_ev_0# damage' },
    { id: 'cd_c_9001_02', text: 'Hit one enemy for #result_coeff_ev_0# damage' },
  ]);
  writeJson(overlayFile(ws), { madeFrom: 'old_Rip', text: { cd_c_9001_01: 'Deal #result_coeff_ev_0# Damage', cd_c_9001_02: 'Deal #made_up_token# damage' } });
  const out = runImporter('import_character_cards.py', ws);
  assert.match(out, /new wording used \(old placeholders unresolved or % numbers differ\): c_9001_02/);
  const cards = readJson(path.join(ws.appDir, 'data', 'game', 'character-cards.json')).characters.app9001.cards;
  const one = cards.find((c) => c.id === 'c_9001_01');
  assert.equal(one.text, 'Deal 120% Damage');
  assert.equal(one.gameText, 'Hit one enemy for 120% damage');
  const two = cards.find((c) => c.id === 'c_9001_02');
  assert.equal(two.text, 'Hit one enemy for 120% damage');
  assert.ok(!('gameText' in two));
});

test('import_bosses: a Hunt stage (the game writes 토벌전) is a Chaos fight with the role hunt', { skip }, (t) => {
  const ws = workspace(t);
  buildBosses(ws, 1);
  const file = path.join(ws.rip, 'db', 'boss_mode_stage_component@boss_mode_stage_component.json');
  writeJson(file, readJson(file).map((r, i) => (i === 0 ? { ...r, desc: '재해 5시즌 보스 (토벌전)' } : r)));
  runImporter('import_bosses.py', ws);
  const doc = readJson(path.join(ws.appDir, 'data', 'game', 'bosses.json'));
  const hunt = doc.encounters.find((e) => e.devDescription.includes('토벌전'));
  assert.equal(hunt.mode, 'chaos');
  assert.equal(hunt.season, 5);
  assert.equal(hunt.role, 'hunt');
  assert.ok(doc.encounters.some((e) => e.role === 'ranking'), 'the other fight stays a ranking fight');
});

// ---- 5.0.142 review items 4-8 (deferred, 2026-12-03) ----------------------------------------------------------------------------
test('legacy_text: an overlay made against another rip stops every importer (non-zero exit, clear message); a matching overlay loads', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  setText(ws, [{ id: 'desc_eq_a', text: 'On odd turns, +#rev_0_0#% Attack to allies' }]);
  writeJson(overlayFile(ws), { madeFrom: 'old_Rip', madeAgainst: 'some_other_Rip', text: { desc_eq_a: 'On odd turns, +#rev_0_0#% Attack' } });
  const r = spawnSync(python, ['-I', path.join(scripts, 'data-extraction', 'import_relics.py'), ws.appDir, ws.rip], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /legacy-text\.json was made against 'some_other_Rip' but this rip is 'fixture_Rip'/);
  assert.ok(!fs.existsSync(path.join(ws.appDir, 'data', 'game', 'relics.json')), 'nothing is written');
  writeJson(overlayFile(ws), { madeFrom: 'old_Rip', madeAgainst: 'fixture_Rip', text: { desc_eq_a: 'On odd turns, +#rev_0_0#% Attack' } });
  assert.match(runImporter('import_relics.py', ws), /old wording kept for 1 texts/);
});

test('import_relics: no gameText for a piece whose new wording still has an unresolved placeholder (only text is kept)', { skip }, (t) => {
  const ws = workspace(t);
  buildRelics(ws, 2);
  writeJson(path.join(ws.rip, 'db', 'relic@relic.json'), [relicRow('eq_a')]);
  setText(ws, [{ id: 'desc_eq_a', text: 'On odd turns, +#rev_0_0#% Attack to allies, #rev_5_0#%' }]);
  writeJson(overlayFile(ws), { madeFrom: 'old_Rip', text: { desc_eq_a: 'On odd turns, +#rev_0_0#% Attack' } });
  runImporter('import_relics.py', ws);
  const line = readJson(path.join(ws.appDir, 'data', 'game', 'relics.json')).items.find((i) => i.id === 'eq_a').lines[0];
  assert.equal(line.text, 'On odd turns, +10% Attack');
  assert.ok(!('gameText' in line), 'an unresolved new wording must not reach the screen');
});

test('import_character_cards: a raw {cal} or keyword id left in the resolved text stops the import (nothing written); a placeholder with no row is only reported', { skip }, (t) => {
  const build = (descText) => {
    const ws = workspace(t);
    const db = (n) => path.join(ws.rip, 'db', n);
    writeJson(path.join(ws.appDir, 'data', 'game', 'characters.json'), { characters: [{ id: 'app9001', name: 'Test Hero' }] });
    writeJson(db('char_base@char_base.json'), [{ id: '9001', char_type: 'CHAR_COMBATANT', char_use_playable: 'YES', name: 'n9001' }]);
    writeJson(db('char_base@char_combatant.json'), [{ id: '9001', start_1_link_card_id: 'c_9001_01', start_2_link_card_id: 'c_9001_02' }]);
    const card = (id) => ({ id, name: `cn_${id}`, desc: `cd_${id}`, cost: '1', card_category: 'CARD_ATTACK', rarity: 'RARITY_COMMON', talent: '[TALENT_NONE]', link_skill_eff_id: '[ef1]', target_for_ui: 'TARGET_ONE' });
    writeJson(db('card@card.json'), [card('c_9001_01'), card('c_9001_02')]);
    writeJson(db('card@skill_eff.json'), [{ id: 'ef1', eff: 'SKILL_EFF_DMG', eff_value: '120', eff_value_type_1: 'VALUE_COMMON', eff_attr: '', eff_count_value: '1' }]);
    writeJson(path.join(ws.rip, 'text', 'en', 'text.json'), [
      { id: 'n9001', text: 'Test Hero' }, { id: 'cn_c_9001_01', text: 'Strike' }, { id: 'cn_c_9001_02', text: 'Slash' },
      { id: 'cd_c_9001_01', text: 'Hit one enemy for #result_coeff_ev_0# damage' }, { id: 'cd_c_9001_02', text: descText },
    ]);
    return ws;
  };
  const cardsFile = (ws) => path.join(ws.appDir, 'data', 'game', 'character-cards.json');
  let ws = build('Hit for #result_coeff_ev_0# damage {cal_x} more');
  const r = spawnSync(python, ['-I', path.join(scripts, 'data-extraction', 'import_character_cards.py'), ws.appDir, ws.rip], { encoding: 'utf8' });
  assert.notEqual(r.status, 0, r.stdout);
  assert.match(r.stderr, /raw \{cal\} \/ #token# \/ keyword id left in the resolved text of: c_9001_02/);
  assert.ok(!fs.existsSync(cardsFile(ws)));
  ws = build('Hit for #made_up_token#% damage');
  const out = runImporter('import_character_cards.py', ws);
  assert.match(out, /note: 1 cards have a placeholder no effect row fills in/);
  assert.equal(readJson(cardsFile(ws)).characters.app9001.cards.find((c) => c.id === 'c_9001_02').text, 'Hit for ?% damage');
  ws = build('Pick #1 of 3 and deal 5 damage'); // a lone # is plain text, not a leftover token
  runImporter('import_character_cards.py', ws);
  assert.equal(readJson(cardsFile(ws)).characters.app9001.cards.find((c) => c.id === 'c_9001_02').text, 'Pick #1 of 3 and deal 5 damage');
});

// import_game_tables has no dry run (it writes into the app), so these run on a fake app folder and a fake rip, like the others.
function gameTablesFixture(t, { guide, combatantCount, noteText, newText }) {
  const ws = workspace(t);
  const db = (n) => path.join(ws.rip, 'db', n);
  const empty = ['combatant_preset@combatant_preset.json', 'synchro@synchro.json', 'partner_base@char_partner.json', 'partner_base@partner_level.json', 'partner_base@partner_ascend.json',
    'combatant_friendship_bonus@combatant_friendship_bonus.json', 'friendship_level@friendship_level.json', 'piece_option@piece_option.json', 'piece_set_option@piece_set_option.json',
    'potential_node_type_define@potential_node_type_define.json', 'combatant_limit_break@combatant_limit_break.json', 'char_growth@char_exp.json', 'char_base@combatant_level.json', 'char_base@combatant_ascend.json'];
  for (const n of empty) writeJson(db(n), []);
  writeJson(path.join(ws.appDir, 'data', 'game', 'assets.json'), { characters: { app9001: { gameId: 9001 } } });
  writeJson(path.join(ws.appDir, 'data', 'game', 'partners.json'), { partners: [] });
  writeJson(path.join(ws.appDir, 'data', 'game', 'sets.json'), { sets: [] });
  writeJson(db('char_base@char_combatant.json'), [{ id: '9001', s_atk: '10', s_def: '10', s_hp: '10', link_combatant_level_group: 'g', link_combatant_ascend_group: 'a', link_piece_valid_setting_id: 'v1', ...(combatantCount ? { valid_sub_option_count: combatantCount } : {}) }]);
  writeJson(db('piece_valid_setting@piece_valid_setting.json'), [{ id: 'v1', piece_preset_1_link_piece_set_option_id: '[]', piece_preset_2_link_piece_set_option_id: '[]', piece_preset_3_link_piece_set_option_id: '[]', valid_option_piece_4_link_stat_list_id: '[]', valid_option_piece_5_link_stat_list_id: '[]', valid_option_piece_6_link_stat_list_id: '[]', valid_option_list_link_stat_list_id: '[]' }]);
  if (guide) writeJson(db('growth_guide@growth_guide.json'), guide);
  const node = { id: '90017001', link_char_combatant_id: '9001', node_num: '7_0', node_level: '1', max_level: '1', link_potential_node_effect_id: '[pe1]', desc: 'pn_desc', link_potential_node_type_define_id: 'none' };
  writeJson(db('potential_node@potential_node.json'), [node]);
  writeJson(db('potential_node@potential_node_effect.json'), [{ id: 'pe1', node_type: 'NODE_STAT_ADD_ANOTHER_STAT', check_link_stat_list_id: 'S_CRI', stat_check_threshold: '20', stat_check_use_excess: 'TRUE', value: '5', stat_add_limit: '30', link_stat_list_id: 'S_CRI_INC_ADD', link_skill_eff_id: '' }]);
  writeJson(path.join(ws.rip, 'text', 'en', 'text.json'), [{ id: 'pn_desc', text: newText ?? noteText }]);
  if (noteText && newText) writeJson(overlayFile(ws), { madeFrom: 'old_Rip', madeAgainst: 'fixture_Rip', text: { pn_desc: noteText } });
  return ws;
}
const runTables = (ws) => {
  const r = spawnSync(python, ['-I', path.join(scripts, 'data-extraction', 'import_game_tables.py'), ws.appDir, ws.rip], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return readJson(path.join(ws.appDir, 'data', 'game', 'game-tables.json'));
};

test('import_game_tables: the Potential 7 "% rule" on its own (no "for every N"): "is 40% or higher, add an additional" after a 20% threshold = a step of 20, read from the old wording', { skip }, (t) => {
  let tables = runTables(gameTablesFixture(t, { noteText: 'If Critical Chance is 40% or higher, add an additional 5% Critical DMG.' }));
  assert.equal(tables.potential7.app9001.effects[0].step, 20);
  // A percent at or below the threshold gives no step; the new wording is not read when the overlay holds the old one.
  tables = runTables(gameTablesFixture(t, { noteText: 'If Critical Chance is 10% or higher, add an additional 5% Critical DMG.' }));
  assert.ok(!('step' in tables.potential7.app9001.effects[0]));
  tables = runTables(gameTablesFixture(t, { noteText: 'If Critical Chance is 40% or higher, add an additional 5% Critical DMG.', newText: 'When Critical Chance reaches 40%, gain 5% Critical DMG.' }));
  assert.equal(tables.potential7.app9001.effects[0].step, 20, 'the math keeps the old wording');
  assert.equal(tables.potential7.app9001.text, 'When Critical Chance reaches 40%, gain 5% Critical DMG.', 'the screen shows the game wording');
});

test('import_game_tables: the Growth Guide bar is read from growth_guide@growth_guide; the old char_combatant column is the fallback', { skip }, (t) => {
  const bar = (tables) => tables.recommendations.app9001.validSubCount;
  assert.equal(bar(runTables(gameTablesFixture(t, { noteText: 'x', guide: [{ link_char_base_id: '9001', valid_sub_option_count: '24' }], combatantCount: '18' }))), 24, 'the guide row wins over the old column');
  assert.equal(bar(runTables(gameTablesFixture(t, { noteText: 'x', combatantCount: '18' }))), 18, 'no guide table: the old column');
  assert.equal(bar(runTables(gameTablesFixture(t, { noteText: 'x', guide: [{ link_char_base_id: '9999', valid_sub_option_count: '30' }], combatantCount: '18' }))), 18, 'a guide without this character: the old column');
  assert.equal(bar(runTables(gameTablesFixture(t, { noteText: 'x', guide: [{ link_char_base_id: '9001', valid_sub_option_count: '' }], combatantCount: '30' }))), 30, 'an empty guide value: the old column');
  assert.ok(!('validSubCount' in runTables(gameTablesFixture(t, { noteText: 'x' })).recommendations.app9001), 'neither source: no bar');
});
