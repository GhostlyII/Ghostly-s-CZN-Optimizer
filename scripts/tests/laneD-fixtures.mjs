// Tiny fake rips for the importer tests (lane D, 2026-11-27). Version 1 and 2 of each fixture differ by one added, one changed and one removed row.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
};
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
/** A real w x h RGBA PNG (single colour). */
export function png(w, h, rgba = [200, 30, 30, 255]) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgba).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export function buildPlay(ws, version) {
  const chars = version === 1 ? ['9001', '9002'] : ['9001', '9003']; // v2: 9002 left, 9003 is new
  const names = { 9001: 'Test Hero', 9002: 'Second Hero', 9003: 'Third Hero' };
  writeJson(path.join(ws.appDir, 'data', 'game', 'characters.json'), { characters: Object.entries(names).map(([id, name]) => ({ id: `app${id}`, name })) });
  const db = (n) => path.join(ws.rip, 'db', n);
  writeJson(db('char_base@char_base.json'), chars.map((id) => ({ id, char_type: 'CHAR_COMBATANT', char_use_playable: 'YES', name: `n${id}` })));
  writeJson(db('char_base@char_combatant.json'), chars.map((id) => ({ id, assault_relic_tag: '[TAG_A]', assault_relic_tag_value: '[2]', link_base_class_define_id: 'class_a', link_ego_type_id: 'RED' })));
  writeJson(db('card@card.json'), chars.map((id) => ({ id: `c_${id}_01`, name: `cn${id}`, desc: `cd${id}`, cost: 1, card_category: 'CARD_ATTACK', talent: '[TALENT_BIND_1_20]' })));
  writeJson(db('savedata_entity@savedata_entity.json'), []);
  const text = [];
  for (const id of chars) {
    text.push({ id: `n${id}`, text: names[id] }, { id: `cn${id}`, text: `Strike ${id}` }, { id: `cd${id}`, text: 'Deal $Damage$ now' });
    text.push({ id: `chaos_assault@combatant_guide@${id}`, text: version === 2 && id === '9001' ? 'New guide sentence' : 'Guide sentence' });
  }
  writeJson(path.join(ws.rip, 'text', 'en', 'text.json'), text);
}
export function buildRelics(ws, version) {
  const db = (n) => path.join(ws.rip, 'db', n);
  const rows = (id, slot, rarity) => ({
    id, relic_type: slot, rarity, name: `name_${id}`, s5_description: `desc_${id}`, s5_link_cs_id: '[cs1]', s5_cs_value: '[10]', s5_nb_eff_value: '', s5_link_nb_eff_id: '',
    link_extra_tag_id: '[ds01]', assault_tag: '', hammer_use: 'n', icon_name: `item/relics/icon_${id}`, reward_tag: '',
  });
  const items = version === 1 ? [rows('eq_a', 'EQUIP_WEAPON', 'RARITY_RARE'), rows('eq_b', 'EQUIP_ARMOR', 'RARITY_COMMON')] : [rows('eq_a', 'EQUIP_WEAPON', 'RARITY_RARE'), rows('eq_c', 'EQUIP_ACC', 'RARITY_LEGEND'), rows('eq_test_x', 'EQUIP_ACC', 'RARITY_LEGEND')];
  writeJson(db('relic@relic.json'), items);
  writeJson(db('relic(assault)@relic.json'), []);
  writeJson(db('relic(disaster)@relic.json'), []);
  for (const prefix of ['relic', 'relic(assault)', 'relic(disaster)', 'relic_reinforce']) {
    writeJson(db(`${prefix}@cs.json`), prefix === 'relic' ? [{ id: 'cs1', link_skill_eff_id: '[se1]', invoke_value_category: '[VALUE_CATEGORY_EFF_VALUE]', overlay_rule: '' }] : []);
    writeJson(db(`${prefix}@skill_eff.json`), prefix === 'relic' ? [{ id: 'se1', eff: 'E', eff_value: '10', target_unit_type: 'TARGET_UNIT_SELF' }] : []);
  }
  writeJson(db('relic_reinforce@relic_reinforce.json'), []);
  writeJson(db('disaster_collection_reinforce@disaster_collection_reinforce.json'), []);
  writeJson(db('chaos_collection_relic@chaos_collection_relic.json'), []);
  writeJson(db('assault_collection_relic@assault_collection_relic.json'), []);
  writeJson(db('event_disaster@event_disaster.json'), [{ new_link_relic_id: '[eq_a]', link_disaster_season_id: 'disaster_s01' }]);
  writeJson(db('savedata_entity@savedata_entity.json'), []);
  writeJson(db('equip_stat_define@equip_stat_define.json'), [{ id: '1', s_atk: '10', s_def: '5', s_hp: '20' }]);
  writeJson(db('tier_monster_stat@tier_monster_stat.json'), [{ link_equip_stat_define_id: '1', monster_level: '3' }]);
  writeJson(db('constant_metagame@constant_meta.json'), ['common', 'uncommon', 'rare', 'legend', 'unique'].map((k, i) => ({ id: `equ_stat_rarity_${k}_rate`, value: String(1 + i / 10) })));
  const text = [
    { id: 'desc_eq_a', text: '+#rev_0_0#% Attack' }, { id: 'desc_eq_b', text: '+#rev_0_0#% Defense' }, { id: 'desc_eq_c', text: '+#rev_0_0#% Max HP' },
    { id: 'name_eq_a', text: version === 2 ? 'Alpha Sword' : 'Alpha Blade' }, { id: 'name_eq_b', text: 'Beta Shell' }, { id: 'name_eq_c', text: 'Gamma Charm' },
  ];
  writeJson(path.join(ws.rip, 'text', 'en', 'text.json'), text);
}
export function buildBosses(ws, version) {
  const db = (n) => path.join(ws.rip, 'db', `${n}.json`);
  const ids = version === 1 ? ['3000101', '3000103'] : ['3000101', '3000102']; // v2: 3000103 left, 3000102 is new
  writeJson(db('monster(boss)@monster'), ids.map((m) => ({ id: `${m}_01`, grade: 'BOSS', faction_ego: 'RED' })));
  writeJson(db('model_define@model_define'), []);
  writeJson(db('boss_mode_stage_component@boss_mode_stage_component'), ids.map((m) => ({
    id: m.slice(-3), name: `stage_${m}`, target_link_monster_id: `${m}_01`, recommend_link_ego_type_id: version === 2 && m === '3000101' ? '[BLUE]' : '[RED]',
    desc: '재해 1시즌 보스 (랭킹전)', boss_type: 'BOSS_TYPE_A', revise_hp_pct: '[100]',
  })));
  writeJson(db('chaos_collection_boss@chaos_collection_boss'), ids.map((m, i) => ({ id: `chaos_01_boss_0${i + 1}`, link_monster_id: `${m}_01`, hide: 'NO', boss_desc: `desc_${m}` })));
  for (const n of ['disaster_boss_penalty_define', 'disaster_boss_rank_define', 'disaster_boss_rank_hunt_define', 'disaster_boss_rank_strategy', 'savedata_entity', 'recommend_team']) writeJson(db(`${n}@${n}`), []);
  const text = ids.flatMap((m) => [{ id: `monster@name@${m}_01`, text: `Fixture Boss ${m}` }, { id: `desc_${m}`, text: 'Bosses <br> description' }]);
  writeJson(path.join(ws.rip, 'text', 'en', 'text.json'), text);
  fs.mkdirSync(path.join(ws.rip, 'face', 'mob', 'face'), { recursive: true });
  for (const m of ids) fs.writeFileSync(path.join(ws.rip, 'face', 'mob', 'face', `face_mob_${m}.png`), png(40, 40));
}
