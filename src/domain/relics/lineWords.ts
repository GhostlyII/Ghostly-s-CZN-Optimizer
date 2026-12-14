import { kitAbilities, kitOf, type KitAbilities } from './kit';
import type { RelicLine } from './relics';

/**
 * 2026-12-12 (the owner, item 8): what one line of a relic does, in plain words and for one character. Used for every reason that used to say only
 * "Helps the team." or "Gives AP or cards ...": the reason names the effect ("Survivability: +8% Max HP for Rei"), its moment ("at the end of
 * battle") and, when the kit meets the trigger, says so ("Rei's cards Discard (Shadow Step), so it can trigger from Rei's own plays").
 */

const STAT_WORD: Record<string, string> = { atkPct: 'Attack', defPct: 'Defense', hpPct: 'Max HP', critRate: 'Crit Chance', critDmg: 'Crit DMG', damageAmount: 'Damage Amount', shieldGain: 'Shield Gain', healAmount: 'Heal Amount' };

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The word groups of a text: its moment ("when a card is Discarded"), its frequency ("once per turn") and the effect clause. */
function split(text: string): { when: string; freq: string; eff: string } {
  let t = text.replace(/\s+/g, ' ').trim();
  let freq = '';
  const f = /\s*\((\d+)\s+times?\s+per\s+(\w+)\)/i.exec(t);
  if (f) {
    freq = Number(f[1]) === 1 ? `once per ${f[2]}` : `${f[1]} times per ${f[2]}`;
    t = t.replace(f[0], '');
  }
  const mx = /\s*\(max (\d+)\s+(?:times?|stacks?)\)/i.exec(t);
  if (mx) {
    freq = freq || `up to ${mx[1]} times`;
    t = t.replace(mx[0], '');
  }
  t = t.replace(/\s*\((?:cannot stack|max \d+ stacks?)\)/gi, '').replace(/[.\s]+$/, '');
  const clauses = t.split(',').map((s) => s.trim());
  const lead = clauses.length > 1 && /^(for \d+ turns?(?:\(s\))?[^,]*|when|whenever|if|on|at|after|before|each|while|during|upon)\b/i.test(clauses[0]) ? clauses[0] : '';
  // "At the end of battle, if HP is below 50%, recover 12% Max HP": every leading condition clause is part of the moment.
  let at = lead ? 1 : 0;
  const moments = lead ? [lead] : [];
  while (at < clauses.length - 1 && /^(if|when|whenever|on|at)\b/i.test(clauses[at])) moments.push(clauses[at++]);
  return { when: moments.map(lower).join(', '), freq, eff: clauses.slice(at).join(', ') };
}

/** What the kit can do and the card that shows it, for the tie-in. */
function tieIn(name: string, moment: string, id: string): string {
  const kit = kitOf(id);
  if (!kit.length) return '';
  const a: KitAbilities = kitAbilities(kit);
  const by = (k: Exclude<keyof KitAbilities, 'by'>) => (a.by[k] ? ` (${a.by[k]})` : '');
  const m = moment;
  if (/discard/i.test(m)) return a.discard ? `${name}'s cards Discard${by('discard')}, so it can trigger from ${name}'s own plays` : '';
  if (/exhaust/i.test(m)) return a.exhaust ? `${name}'s cards Exhaust${by('exhaust')}, so it can trigger from ${name}'s own plays` : '';
  if (/shield is gained|shield gain/i.test(m)) return a.shields ? `${name}'s cards give Shield${by('shields')}, so it can trigger from ${name}'s own plays` : '';
  if (/\b(heal|recover)\b/i.test(m)) return a.heals ? `${name}'s cards Heal or Recover${by('heals')}, so it can trigger from ${name}'s own plays` : '';
  if (/\bdraw/i.test(m)) return a.draw ? `${name}'s cards Draw${by('draw')}, so it can trigger from ${name}'s own plays` : '';
  if (/\bAP\b/.test(m)) return a.ap ? `${name}'s cards give AP${by('ap')}, so it can trigger from ${name}'s own plays` : '';
  if (/extra attack/i.test(m)) return a.extra ? `${name}'s cards make Extra Attacks${by('extra')}, so it can trigger from ${name}'s own plays` : '';
  if (/\bbind\b/i.test(m)) {
    const c = kit.find((k) => k.role !== 'epiphany' && k.talents.some((t) => /BIND/i.test(t)));
    return c ? `${name} has Bind cards (${c.name ?? c.id}), so it can trigger from ${name}'s own plays` : '';
  }
  if (/upgrade card/i.test(m)) return a.power ? `${name}'s kit has Upgrade cards${by('power')}, so it can trigger from ${name}'s own plays` : '';
  if (/skill card/i.test(m)) return a.skill ? `${name}'s kit has Skill cards, so it can trigger from ${name}'s own plays` : '';
  return '';
}

function stressWho(t: string): string {
  if (/highest Stress|most.stressed/i.test(t)) return "the most-stressed ally's";
  if (/allies|all combatants/i.test(t)) return "every ally's";
  return "a random ally's";
}

/** The effect clause in plain words, for the character. */
function effectWords(l: RelicLine, eff: string, when: string, name: string): string {
  // Stats the line raises ("+8% Max HP", "+25% Heal Amount"): the stat words, survivability stats named as such.
  const statWords = (): string | null => {
    if (!l.stats?.length) return null;
    const one = (st: { stat: string; value: number }) => `${st.value >= 0 ? '+' : ''}${+st.value.toFixed(1)}% ${STAT_WORD[st.stat] ?? st.stat}`;
    const surv = l.stats.filter((st) => st.stat === 'hpPct' || st.stat === 'defPct');
    const rest = l.stats.filter((st) => st.stat !== 'hpPct' && st.stat !== 'defPct');
    return [surv.length ? `Survivability: ${surv.map(one).join(' and ')} for ${name}` : '', rest.length ? rest.map((st) => `Raises ${name}'s ${STAT_WORD[st.stat] ?? st.stat} by ${+st.value.toFixed(1)}%`).join('; ') : ''].filter(Boolean).join('; ');
  };
  if (l.statsOnly) {
    const w = statWords();
    if (w) return w;
  }
  let m: RegExpExecArray | null;
  const out: string[] = [];
  if ((m = /\b(decrease|increase) Stress of (.*?) by (\d+)/i.exec(eff))) out.push(`${/decrease/i.test(m[1]) ? 'Lowers' : 'Raises'} ${stressWho(m[2])} Stress by ${m[3]}`);
  else if ((m = /-(\d+) Stress to (.*)/i.exec(eff))) out.push(`Lowers ${stressWho(m[2])} Stress by ${m[1]}`);
  if ((m = /\bRecover (\d+)% of (?:max HP|Max HP)|\brecover (\d+)% Max HP/i.exec(eff))) {
    const n = m[1] ?? m[2];
    out.push(/end of (the )?battle/i.test(when) ? `Recovery between fights: heals ${n}% Max HP` : `Heals ${n}% Max HP`);
  }
  if ((m = /(\d+)% Fixed Shield/i.exec(eff))) out.push(`Gives ${name} a ${m[1]}% Shield`);
  if ((m = /(\d+) Damage Reduction/i.exec(eff))) out.push(`Survivability: ${m[1]} Damage Reduction for ${name}`);
  if ((m = /increase Damage(?:, Shield Gain,? and Heal)? Amounts?(?: of ([^,]*?))? by (\d+)%|\+(\d+)% Damage(?: Amount)?(?: and \+(\d+)% Shield Gain Amount)?/i.exec(eff))) {
    const n = m[2] ?? m[3];
    const allies = /allies|ally/i.test(eff) && !/this unit/i.test(eff);
    const shields = /Shield Gain|Heal/i.test(eff);
    out.push(`Raises ${allies ? "the allies'" : `${name}'s`} damage${shields ? ' and Shield / Heal' : ''} by ${n}%`);
  }
  if ((m = /\+(\d+)% (Attack|Critical Chance|Critical Damage)\b(?: to ([^,]*))?/i.exec(eff)) && !out.length) {
    const what = /Attack/i.test(m[2]) ? 'Attack' : /Chance/i.test(m[2]) ? 'Crit Chance' : 'Crit DMG';
    const cards = /to (?:ally )?([\w ]+? Cards?) of this unit/i.exec(eff)?.[1];
    out.push(`Raises ${/allies/i.test(m[3] ?? '') ? "the allies'" : `${name}'s`} ${what} by ${m[1]}%${cards ? ` on ${/allies/i.test(m[3] ?? '') ? "the allies'" : `${name}'s`} ${cards}` : ''}`);
  }
  if ((m = /(\d+)% Fixed Damage(?: x [\d-]+)?(?: to ([^,]*))?/i.exec(eff))) out.push(`Deals ${m[1]}% Fixed Damage${m[2] ? ` to ${m[2]}` : ''}`);
  if ((m = /\b(\d+) (Vulnerable|Morale|Resonance|Weaken|Impair|Mark|Counterattack)\b(?: to ([^,]*))?/i.exec(eff))) out.push(`Applies ${m[1]} ${m[2]}${m[3] ? ` to ${m[3]}` : ''}`);
  if ((m = /\bgain (\d+) AP\b/i.exec(eff))) out.push(`Gives ${m[1]} AP`);
  if ((m = /decrease Cost of ([^,]*?) by (\d+)/i.exec(eff))) out.push(`Makes ${m[1]} ${m[2]} cheaper`);
  if (!out.length && /Shield Gain Amount|Heal Amount/i.test(eff)) out.push(`Raises ${/allies/i.test(eff) ? "the allies'" : `${name}'s`} ${/Shield/i.test(eff) ? 'Shield Gain' : 'Heal Amount'}`);
  if (!out.length) out.push(statWords() ?? `Effect: ${eff}`);
  return out.join(' and ');
}

export interface LineWords {
  /** "Lowers the most-stressed ally's Stress by 5 at the end of battle". No full stop. */
  what: string;
  /** The kit tie-in ("Rei's cards Discard (Shadow Step), so it can trigger from Rei's own plays"), or ''. No full stop. */
  tie: string;
}

/** What the line does for this character, from the game's wording of the line. */
export function lineWords(l: RelicLine, c: { id: string; name: string }): LineWords {
  const text = l.gameText ?? l.text;
  const { when, freq, eff } = split(text);
  const what = effectWords(l, eff, when, c.name);
  const moment = [when, freq ? `(${freq})` : ''].filter(Boolean).join(' ');
  const body = `${what}${moment ? ` ${moment}` : ''}`;
  return { what: upper(body), tie: tieIn(c.name, `${when} ${eff}`, c.id) };
}

/** The sentence a reason uses: "<what>. <tie-in>." */
export function lineSentence(l: RelicLine, c: { id: string; name: string }, tail = ''): string {
  const w = lineWords(l, c);
  return `${w.what}${tail}.${w.tie ? ` ${w.tie}.` : ''}`;
}
