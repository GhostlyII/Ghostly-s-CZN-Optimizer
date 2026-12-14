// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PartnersPage } from '@/ui/pages/PartnersPage';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { emptyAccount } from '@/persistence/schema';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { groupCopies, highlightNumbers, partnerBenefit, raiseHints, suggestPartners, wantedBy } from '@/domain/calc/partnerInsights';
import { shownRecs } from '@/domain/calc/partners';
import { SLOT_IDS } from '@/domain/types';

const gd = bundledGameData();
const initialApp = useApp.getState();
const initialUi = useUi.getState();

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(async () => {
  localStorage.removeItem('czno.partnersView');
  useApp.setState({ ...initialApp, account: emptyAccount(), past: [], future: [], status: 'loading', persistenceBlocked: false }, true);
  useUi.setState({ ...initialUi, page: 'partners', characterId: null, toasts: [], confirmReq: null }, true);
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => cleanup());

const add = (id: string, p: Parameters<ReturnType<typeof useApp.getState>['addPartner']>[1] = {}) => {
  let out = '';
  act(() => {
    out = useApp.getState().addPartner(id, p);
  });
  return out;
};

/** A partner that two characters of the roster list among their recommendations. */
function sharedPartner() {
  const count = new Map<string, string[]>();
  for (const [cid, recs] of Object.entries(gd.partnerRecs)) for (const r of shownRecs(recs)) count.set(r.partnerId, [...(count.get(r.partnerId) ?? []), cid]);
  const hit = [...count.entries()].find(([, cs]) => new Set(cs).size >= 2);
  return { partnerId: hit![0], chars: [...new Set(hit![1])].slice(0, 2) };
}

describe('Partners domain helpers (PT1, PT2, PT5, PT6, PT10)', () => {
  it('groups copies of the same partner at the place of the first copy', () => {
    const g = groupCopies([{ partnerId: 'a' }, { partnerId: 'b' }, { partnerId: 'a' }]);
    expect(g.map((x) => [x.partnerId, x.copies.length])).toEqual([['a', 2], ['b', 1]]);
  });

  it('splits a passive text into plain and numeric parts', () => {
    const parts = highlightNumbers('Deal +16% more damage for 3 turns.');
    expect(parts.filter((p) => p.num).map((p) => p.text.trim())).toEqual(['+16%', '3']);
    expect(parts.map((p) => p.text).join('')).toBe('Deal +16% more damage for 3 turns.');
  });

  it('flags a used or recommended partner that is not fully raised, and nothing else', () => {
    const { partnerId, chars } = sharedPartner();
    const inst = add(partnerId, { ascend: 2, level: 20, limitBreak: 0 });
    const acc = () => useApp.getState().account;
    // not equipped and nobody who owns it lists it: nothing to flag
    expect(raiseHints(gd, acc(), acc().partners[0])).toEqual([]);
    act(() => useApp.getState().updateCharacter(chars[0], { owned: true }));
    const hints = raiseHints(gd, acc(), acc().partners[0]);
    expect(hints.map((h) => h.kind)).toEqual(expect.arrayContaining(['promotion', 'level']));
    expect(hints.find((h) => h.kind === 'promotion')!.text).toBe('Promotion 2 of 5');
    act(() => useApp.getState().updatePartner(inst, { ascend: 5, level: 60, limitBreak: 4 }));
    expect(raiseHints(gd, acc(), acc().partners[0])).toEqual([]);
  });

  it('lists owned characters that want a partner', () => {
    const { partnerId, chars } = sharedPartner();
    act(() => chars.forEach((c) => useApp.getState().updateCharacter(c, { owned: true })));
    expect(wantedBy(gd, useApp.getState().account).get(partnerId)).toEqual(expect.arrayContaining(chars));
  });

  it('scores the characters that wear pieces with and without a partner copy', () => {
    const inst = add('kiara');
    act(() => {
      useApp.getState().addFragments(generateFragments(gd, { count: 80, seed: 3, levels: 'max' }));
      useApp.getState().updateCharacter('renoa', { owned: true });
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) useApp.getState().equip('renoa', f.id);
      }
    });
    const rows = partnerBenefit(gd, useApp.getState().account, useApp.getState().account.partners.find((p) => p.id === inst)!);
    expect(rows.map((r) => r.characterId)).toEqual(['renoa']);
    expect(rows[0].current).toBeGreaterThan(0);
    expect(rows[0].already).toBe(false);
    // sorting is by the gain, and the score is never changed by looking
    expect(useApp.getState().account.characters.renoa.partnerInstanceId).toBeNull();
  });

  it('suggests a free recommended partner you own for a character without a partner', () => {
    const { partnerId, chars } = sharedPartner();
    add(partnerId);
    act(() => useApp.getState().updateCharacter(chars[0], { owned: true }));
    const s = suggestPartners(gd, useApp.getState().account).find((x) => x.characterId === chars[0])!;
    expect(s.instance?.partnerId).toBe(partnerId);
    // equipped: no longer free
    act(() => useApp.getState().equipPartner(chars[0], s.instance!.id));
    expect(suggestPartners(gd, useApp.getState().account).find((x) => x.characterId === chars[0])).toBeUndefined();
  });
});

describe('Partners page (PT1-PT12)', () => {
  it('PT1/PT11: copies of one partner share an expandable row with a count, and the summary counts them', async () => {
    const user = userEvent.setup();
    add('kiara');
    add('kiara');
    add('kiara');
    add('ivy');
    render(<PartnersPage />);
    expect(screen.getAllByTestId('partner-group')).toHaveLength(1);
    expect(screen.getByTestId('partner-count')).toHaveTextContent('×3');
    expect(screen.getAllByTestId('partner-row')).toHaveLength(1); // ivy only; the copies are folded
    await user.click(screen.getByTestId('group-toggle-kiara'));
    expect(screen.getAllByTestId('partner-row')).toHaveLength(4);
    const sum = screen.getByTestId('partner-summary');
    expect(sum).toHaveTextContent('4 partner copies (2 different)');
    expect(sum).toHaveTextContent('4 not equipped');
    expect(sum).toHaveTextContent('1 with duplicates');
  });

  it('PT2: passive text has two lines with "more" and highlighted numbers', async () => {
    const user = userEvent.setup();
    for (const def of gd.partners.slice(0, 6)) add(def.id);
    render(<PartnersPage />);
    expect(screen.getAllByTestId('passive-number').length).toBeGreaterThan(0);
    const more = screen.getAllByTestId('passive-more')[0];
    expect(more).toHaveTextContent('more');
    expect(more.previousElementSibling).toHaveClass('p2-clamp');
    await user.click(more);
    expect(more).toHaveTextContent('less');
    expect(more.previousElementSibling).not.toHaveClass('p2-clamp');
  });

  it('PT3: filters by rarity, class and state (Not equipped, Duplicates)', async () => {
    const user = userEvent.setup();
    const five = gd.partners.find((p) => p.rarity === 5)!;
    const other = gd.partners.find((p) => p.rarity !== 5 && p.id !== five.id)!;
    const a = add(five.id);
    add(five.id);
    add(other.id);
    act(() => useApp.getState().updateCharacter('renoa', { owned: true }));
    act(() => useApp.getState().equipPartner('renoa', a));
    render(<PartnersPage />);
    const shown = () => screen.getByTestId('partner-shown').textContent;
    expect(shown()).toBe('3 of 3 shown');
    await user.click(within(screen.getByTestId('partner-rarity')).getByRole('button', { name: '5★' }));
    expect(shown()).toBe('2 of 3 shown');
    await user.click(within(screen.getByTestId('partner-rarity')).getByRole('button', { name: 'Any ★' }));
    await user.click(within(screen.getByTestId('partner-state')).getByRole('button', { name: 'Not equipped' }));
    expect(shown()).toBe('2 of 3 shown');
    await user.click(within(screen.getByTestId('partner-state')).getByRole('button', { name: 'Duplicates' }));
    expect(shown()).toBe('2 of 3 shown');
    await user.selectOptions(screen.getByTestId('partner-class'), other.class === five.class ? gd.classes.find((c) => c.id !== five.class)!.id : other.class);
    expect(shown()).toMatch(/^[01] of 3 shown$/);
  });

  it('PT4: a Grid view shows partner art tiles and is remembered', async () => {
    const user = userEvent.setup();
    add('kiara');
    add('kiara');
    add('ivy');
    const { unmount } = render(<PartnersPage />);
    expect(screen.queryByTestId('partner-grid-view')).toBeNull();
    await user.click(within(screen.getByTestId('partner-view')).getByRole('button', { name: /Grid/ }));
    const cards = screen.getAllByTestId('partner-card');
    expect(cards).toHaveLength(2);
    expect(cards.some((c) => /×2/.test(c.textContent ?? ''))).toBe(true);
    unmount();
    render(<PartnersPage />);
    expect(screen.getByTestId('partner-grid-view')).toBeInTheDocument();
  });

  it('PT5: clicking a partner shows which of your characters would gain most', async () => {
    const user = userEvent.setup();
    add('kiara');
    render(<PartnersPage />);
    await user.click(screen.getByTestId('partner-name-btn'));
    expect(await screen.findByTestId('partner-benefit')).toHaveTextContent('Who benefits from');
    expect(screen.getByTestId('partner-benefit-empty')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Close' }).at(-1)!);
    act(() => {
      useApp.getState().addFragments(generateFragments(gd, { count: 80, seed: 4, levels: 'max' }));
      useApp.getState().updateCharacter('rin', { owned: true });
      for (const slot of SLOT_IDS) {
        const f = useApp.getState().account.inventory.find((x) => x.slot === slot && !x.equippedBy);
        if (f) useApp.getState().equip('rin', f.id);
      }
    });
    await user.click(screen.getByTestId('partner-name-btn'));
    const rows = await screen.findAllByTestId('partner-benefit-row');
    expect(rows[0]).toHaveTextContent('Rin');
    expect(rows[0]).toHaveTextContent(/%/);
  });

  it('PT6/PT7: the Worth raising filter keeps only partners with hints (the per-row badges are gone)', async () => {
    const user = userEvent.setup();
    const { partnerId, chars } = sharedPartner();
    add(partnerId, { ascend: 1, level: 10 });
    add('ivy', { ascend: 5, level: 80 });
    act(() => chars.forEach((c) => useApp.getState().updateCharacter(c, { owned: true })));
    render(<PartnersPage />);
    expect(screen.queryByTestId('partner-raise')).toBeNull();
    expect(screen.queryByTestId('partner-wanted')).toBeNull();
    const before = screen.getAllByTestId('partner-row').length;
    await user.click(within(screen.getByTestId('partner-state')).getByRole('button', { name: 'Worth raising' }));
    const rows = screen.getAllByTestId('partner-row');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(before);
  });

  it('PT7: "Equipped on" links to the character', async () => {
    const user = userEvent.setup();
    const id = add('kiara');
    act(() => useApp.getState().updateCharacter('renoa', { owned: true }));
    act(() => useApp.getState().equipPartner('renoa', id));
    render(<PartnersPage />);
    await user.click(screen.getByTestId('partner-holder-link'));
    expect(useUi.getState().page).toBe('character');
    expect(useUi.getState().characterId).toBe('renoa');
  });

  it('PT8: column headers sort, and the header stays in view (sticky)', async () => {
    const user = userEvent.setup();
    add('kiara', { level: 30, ascend: 2 });
    add('ivy', { level: 50, ascend: 4 });
    render(<PartnersPage />);
    const names = () => screen.getAllByTestId('partner-name-btn').map((b) => b.textContent);
    expect(screen.getByTestId('owned-partners')).toHaveClass('p2-sticky');
    const first = names();
    expect(first).toEqual([...first].sort((a, b) => a!.localeCompare(b!)));
    await user.click(screen.getByTestId('partner-th-progression'));
    expect(screen.getByTestId('partner-sort')).toHaveValue('progression');
    expect(names()[0]).toBe('Kiara');
    await user.click(screen.getByTestId('partner-th-progression'));
    expect(names()[0]).not.toBe('Kiara');
  });

  it('PT9: Level, Promotion and Ego change in place with steppers (level never above its cap)', async () => {
    const user = userEvent.setup();
    const id = add('kiara', { level: 60, ascend: 5, limitBreak: 1 });
    render(<PartnersPage />);
    const inst = () => useApp.getState().account.partners.find((p) => p.id === id)!;
    await user.click(screen.getByTestId('p-ego-up'));
    expect(inst().limitBreak).toBe(2);
    await user.click(screen.getByTestId('p-ego-down'));
    await user.click(screen.getByTestId('p-ego-down'));
    expect(inst().limitBreak).toBe(0);
    await user.click(screen.getByTestId('p-ego-down'));
    expect(inst().limitBreak).toBe(0);
    await user.click(screen.getByTestId('p-promo-down'));
    expect(inst()).toMatchObject({ ascend: 4, level: 50 });
    expect(screen.getByTestId('p-lv')).toHaveTextContent('Lv 50');
    await user.click(screen.getByTestId('p-lv-up'));
    expect(inst().level).toBe(50);
    await user.click(screen.getByTestId('p-lv-down'));
    expect(inst().level).toBe(49);
  });

  it('PT10: suggests an owned, free, recommended partner for a character without one and equips it', async () => {
    const user = userEvent.setup();
    const { partnerId, chars } = sharedPartner();
    const id = add(partnerId);
    act(() => useApp.getState().updateCharacter(chars[0], { owned: true }));
    render(<PartnersPage />);
    expect(screen.queryByTestId('partner-suggestion')).toBeNull();
    await user.click(screen.getByTestId('toggle-suggestions'));
    const row = screen.getAllByTestId('partner-suggestion').find((r) => r.textContent?.includes(gd.characterById[chars[0]].name))!;
    await user.click(within(row).getByTestId('partner-suggest-equip'));
    expect(useApp.getState().account.characters[chars[0]].partnerInstanceId).toBe(id);
  });

  it('PT12: the four row icons are labelled and Remove offers Undo', async () => {
    const user = userEvent.setup();
    add('kiara');
    render(<PartnersPage />);
    const actions = screen.getByTestId('partner-actions');
    for (const label of ['Add another copy of this partner', 'Edit progression', 'Lock', 'Remove from collection']) expect(within(actions).getByLabelText(label)).toBeInTheDocument();
    await user.hover(within(actions).getByLabelText('Edit progression'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/Edit progression/);
    await user.click(within(actions).getByLabelText('Remove from collection'));
    await waitFor(() => expect(useUi.getState().confirmReq).not.toBeNull());
    act(() => useUi.getState().confirmReq!.resolve(true));
    await waitFor(() => expect(useApp.getState().account.partners).toHaveLength(0));
    const toast = useUi.getState().toasts.at(-1)!;
    expect(toast.action?.label).toBe('Undo');
    act(() => toast.action!.run());
    expect(useApp.getState().account.partners).toHaveLength(1);
  });
});
