import { cardLabel, type KitAbilities, type KitCard } from './kit';

/**
 * Relic effect conditions (5.0.127). the owner: hits, shield and heal assume the relic's conditions are met, EXCEPT a trigger the character's own
 * kit can never cause: then the column says it does not trigger and why. Each id below was read from the text of a relic that uses it
 * (vault note "CZN - Prep Research for 5.0.127 2026-11-27"). Conditions a teammate or the fight can meet ("by allies", "when attacked",
 * "at the start of the turn") are counted as met. A test fails when the game data gains an id that is in neither list.
 */
export interface KitContext {
  name: string;
  abilities: KitAbilities;
  kit: KitCard[];
}

type Rule = { need(k: KitContext): boolean; why(k: KitContext): string; by?(k: KitContext): string | undefined; team?: boolean; generic?: boolean };

/** Rule 6 wording: a divine epiphany can add an ability during a run, so a kit that lacks it "doesn't innately" do it. */
export const innately = (name: string, what: string): string => `${name} doesn't innately ${what}, so this relic only helps if a divine epiphany adds it`;

const ability = (key: Exclude<keyof KitAbilities, 'by'>, what: string): Rule => ({
  need: (k) => k.abilities[key],
  why: (k) => innately(k.name, what),
  by: (k) => k.abilities.by[key],
  // 5.0.139: "any Attack / Skill Card" is reached by every kit; naming one card for it says nothing.
  generic: key === 'attack' || key === 'skill' || key === 'power',
});

const attackCost = (n: number): Rule => ({
  need: (k) => k.kit.some((c) => c.category === 'CARD_ATK' && c.cost >= n && c.role !== 'epiphany'),
  why: (k) => innately(k.name, `have a base ${n}-Cost or higher Attack Card`),
  by: (k) => {
    const c = k.kit.find((x) => x.category === 'CARD_ATK' && x.cost >= n && x.role !== 'epiphany');
    return c ? cardLabel(c) : undefined;
  },
});

const shieldingExhaust = (k: KitContext) =>
  k.kit.find((c) => c.role !== 'epiphany' && c.talents.some((t) => t.startsWith('TALENT_EXHAUST')) && c.effects.some((e) => e.kind === 'shield'));

/** Condition ids that are only the game's timing (start of the turn / battle): nothing outside the kit has to happen, so the piece counts as always on. */
export const TIMING_IDS = new Set(['cdp_draw_after_00', 'cdp_draw_after_01']);

export const KIT_CONDITIONS: Record<string, Rule> = {
  // Any ally's Heal or Recover (the relic texts say "through an ally ability"): counted as met for everyone, with a note whether the
  // wearer's own cards heal (review 5.0.127; the owner's rule: a condition a teammate can meet counts as met).
  cd_usr_char_heal_cure_01: { ...ability('heals', 'Heal or Recover'), team: true },
  // Heal / Recover by the wearer's own card.
  cd_owner_card_heal_cure: ability('heals', 'Recover'),
  // Shield gained by the wearer's cards or abilities.
  cd_owner_get_shi: ability('shields', 'gain Shield'),
  cd_owner_get_shi_tn_reset: ability('shields', 'gain Shield'),
  cd_usr_shield_card_3: ability('shields', 'gain Shield'),
  cd_tn_start_shi_ge01: ability('shields', 'gain Shield'),
  cd_0080: ability('shields', 'gain Shield'),
  // The wearer's own Skill / Attack / Upgrade cards.
  cd_char_own_ski_use: ability('skill', 'play Skill Cards'),
  cd_atk_use_oc: ability('attack', 'play Attack Cards'),
  cd_use_target_own_atkcard: ability('attack', 'play Attack Cards'),
  cd_use_atk_card_tn_reset: ability('attack', 'play Attack Cards'),
  cd_use_4_md_oc_han_atk: ability('attack', 'play Attack Cards'),
  cd_eq_pub_004: ability('attack', 'play Attack Cards'),
  cd_ds05_0024: ability('attack', 'play Attack Cards'),
  cdp_tn_atk_ge3: ability('attack', 'play Attack Cards'),
  cd_use_card_pow_01_oc: ability('power', 'play Upgrade Cards'),
  cdp_pow_use_oc: ability('power', 'play Upgrade Cards'),
  cd_0022: attackCost(3),
  // 5.0.129 (statuses a piece applies): the wearer's own Attack Cards (Bug Killer, Gastronomicon 2-Cost or higher, Crimson Sword targeting).
  cd_atk_use_oc_tn_reset: ability('attack', 'play Attack Cards'),
  cu_eq_pub_008: ability('attack', 'play Attack Cards'),
  cdp_dmg_target_card: ability('attack', 'play Attack Cards'),
  cd_use_oc_min2_card_atk_1: attackCost(2),
  // 5.0.131: The Exsanguine 'When an Attack Card is activated' (the wearer's own).
  cd_char_own_atk_use_nrst: ability('attack', 'play Attack Cards'),
  // Key to the Twisted Dream: 'When a Blessing card is activated' (Adelheid's cards apply Blessing).
  cd_fairy_use: {
    need: (k) => k.kit.some((c) => c.role !== 'epiphany' && /blessing/i.test(c.text)),
    why: (k) => innately(k.name, 'apply Blessing'),
    by: (k) => { const c = k.kit.find((x) => x.role !== 'epiphany' && /blessing/i.test(x.text)); return c ? cardLabel(c) : undefined; },
  },
  cd_0110: attackCost(2),
  // The wearer's own Extra Attack, Exhaust, Discard and Draw.
  cd_owr_add_atk_check_tn: ability('extra', 'make Extra Attacks'),
  cd_exh_oc_1: ability('exhaust', 'Exhaust cards'),
  cdp_exh_oc_3_cycle: ability('exhaust', 'Exhaust cards'),
  cdp_exh_oc_once_3: ability('exhaust', 'Exhaust cards'),
  cd_exhaust_mn2_1: ability('exhaust', 'Exhaust cards'),
  cd_exh_card_nih_00: ability('exhaust', 'Exhaust cards'),
  cd_tel_exh_use_oc_once: ability('exhaust', 'Exhaust cards'),
  cd_this_tn_exh_card_oc: ability('exhaust', 'Exhaust cards'),
  // Robe of Oblivion: "When Shield is gained through an Exhaust card" (the wearer's own card both shields and Exhausts).
  cd_usr_shi_exh_card_01_tn: {
    need: (k) => !!shieldingExhaust(k),
    why: (k) => innately(k.name, 'have an Exhaust card that gives Shield'),
    by: (k) => { const c = shieldingExhaust(k); return c ? cardLabel(c) : undefined; },
  },
  cd_trigger_when_dis_own: ability('discard', 'Discard cards'),
  cdp_draw_by_owner_eff: ability('draw', 'Draw through an ability'),
  cd_draw_boe_card: ability('draw', 'Draw through an ability'),
  cdp_draw_boe_oc: ability('draw', 'Draw through an ability'),
  // The Final Command: "When AP is gained through a card or Ego Skill of this unit" (Anika, Blazebell and Mika have a card that gives AP).
  cd_ds05_0026: ability('ap', 'gain AP'),
};

/** Conditions the fight or a teammate can meet: counted as met (the owner: conditions are assumed met). */
export const MET_CONDITIONS = new Set([
  'cd_0023', 'cd_0051', 'cd_0078', 'cd_0090', 'cd_0104', 'cd_0114', 'cd_0154', 'cd_amt_upr_han_ge_3_tuov', 'cd_battle_end_00', 'cd_battle_end_hp_50_le',
  'cd_card_hand_amt_ge4', 'cd_card_hand_amt_ge6', 'cd_char_ego_break_01', 'cd_chp_eq100', 'cd_chp_eq100_collapse_00', 'cd_chr_bat_1st_tn', 'cd_cnd_ab_tn_eq2',
  'cd_cnd_ab_tn_eq3', 'cd_cnd_ab_tn_eq4', 'cd_critical_01', 'cd_draw_after_ep_le3', 'cd_draw_boe_oc_exhaust', 'cd_ds03_0002', 'cd_ds05_0001',
  'cd_ds05_0027', 'cd_dw_after_hp_less_pct50', 'cd_eq_arena_007_02_eq03', 'cd_eq_arena_ca_007_02_eq03', 'cd_get_3_oc_atk', 'cd_get_5_oc_ski',
  'cd_if_none_shi_tnov_fin', 'cd_mon_1', 'cd_notice_attack_00', 'cd_oc_srt_card_use', 'cd_opt_tri_rtd_01', 'cd_owner_take_dmg_ge01', 'cd_srt_hand_abn_cur_ge1',
  'cd_take_dmg_1_rst_tn_srt', 'cd_tnnd_use_atk_le_0', 'cd_tno_after_oc_card_ge1', 'cd_tnov_fin_han_abn_cur_ge1', 'cd_tnov_fin_hp_lt50', 'cd_tnst_amt_han_exhaust',
  'cd_trig_cs00_0157', 'cd_use_ap_accumulate_ge05', 'cd_use_ap_tn_ddc3', 'cd_use_taboo_1', 'cdp_chr_kill_creature_01', 'cdp_dis_testament_oc', 'cdp_discard',
  'cdp_draw_after_00', 'cdp_draw_after_01', 'cdp_draw_after_han_eido_ge1', 'cdp_draw_after_han_mon_ge1', 'cdp_even_draw_after', 'cdp_get_card_oc',
  'cdp_odd_draw_after', 'cdp_pow_use', 'cdp_take_hit_00', 'cdp_tnov_fin_han_eido_ge1', 'cdp_turn_begin_00', 'cdp_turn_over_dis_before_00',
  'cdp_turn_over_finish_00', 'cdp_use_repli_boe_card', 'cdp_use_tbul_oc', 'cdp_usr_break', 'cs_bt_end_hp_less_pct50',
  // 5.0.128 (effects reached through shared buffs): the battle type (Elite, Elite Boss, Chaos Order, Sekred), the fight, or any ally.
  'cd_eli_spot_1st_tn', 'cd_eli_boss_spot_1st_tn', 'cd_battle_chr_start', 'cd_battle_secred_start', 'cdp_bt_start', 'cd_use_ego_skill',
  'cd_abn_cur_draw_00', 'cd_chr_tn_givedmg0', 'cd_0072', 'cdp_use_oc_formation_oc_tn', 'cd_shi_break_give_dmg_01', 'cdp_dis_connect_oc_tn',
  // 5.0.142 (12012026 rip): Broken Golden Quill Pen's new id for the same trigger (a Linked card Discarded through an ally ability).
  'cd_0160',
  // 5.0.129 (statuses): any ally's ability or card, taking damage, the battle type, Health or AP thresholds.
  'cd_0049', 'cd_0052', 'cd_0106', 'cd_0113', 'cd_0115', 'cd_battle_nih_start', 'cd_boe_dis_card_tn1', 'cd_byeff_dis_ddc_3', 'cd_chr_givedmg_bksh_01',
  'cd_dw_after_hp_le_pct30', 'cd_eq_inv_005', 'cd_take_no_damage', 'cd_take_oc_cs00_0157_01', 'cd_trig_c_upub_1911', 'cd_use_ap_accumulate_ge10',
  'cd_use_cost2ge_oc', 'cd_use_cost3ge_oc', 'cd_use_give_cs002', 'cdp_take_damage', 'cdp_take_dmg_usr',
  // 5.0.131: Attack Cards activated by anyone (Remnants of Succession), the 6th Attack Card created (Luminescent Shroom), on
  // Counterattack (Chitin Shield gives Counterattack itself).
  'cd_0073', 'cd_get_6_oc_atk', 'cd_0060',
]);

export interface ConditionCheck {
  met: boolean;
  /** Any ally can meet it; `by` says whether the wearer's own cards do too. */
  team?: boolean;
  /** Why it does not trigger ("Adelheid doesn't innately Heal or Recover, so this relic only helps if a divine epiphany adds it"). */
  reason?: string;
  /** The card that makes it trigger ("Happy Ending"). */
  by?: string;
  /** 5.0.139: the trigger is "any Attack / Skill Card": every kit reaches it, so `by` is not worth naming in a reason. */
  generic?: boolean;
}

export function checkCondition(id: string | null | undefined, k: KitContext): ConditionCheck {
  if (!id) return { met: true };
  const rule = KIT_CONDITIONS[id];
  if (!rule) return { met: true };
  if (rule.team) return { met: true, team: true, by: rule.need(k) ? rule.by?.(k) : undefined };
  return rule.need(k) ? { met: true, by: rule.by?.(k), ...(rule.generic ? { generic: true } : {}) } : { met: false, reason: rule.why(k) };
}
