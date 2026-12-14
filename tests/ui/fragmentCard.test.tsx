// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FragmentCard } from '@/ui/components/FragmentCard';
import { FragmentEditor } from '@/ui/components/FragmentEditor';
import type { Fragment } from '@/domain/types';

afterEach(() => cleanup());

// The storage pop-up of screenshot 004: Tetra's Authority Ideal +5, marked in game as
// Crit DMG +2, ATK, Ego Recovery +1, Extra DMG +1.
const piece: Fragment = {
  id: 'f1',
  slot: 'ideal',
  setId: 'tetras-authority',
  rarity: 'legendary',
  level: 5,
  mainStat: { stat: 'critRate', value: 27 },
  substats: [
    { stat: 'critDmg', value: 10.5 },
    { stat: 'atkFlat', value: 5 },
    { stat: 'egoRecovery', value: 10 },
    { stat: 'extraDmg', value: 6 },
  ],
  locked: false,
  favorite: false,
  equippedBy: null,
  reservedFor: null,
  tags: [],
  notes: '',
  source: { kind: 'manual', at: '2026-10-16T00:00:00.000Z' },
  createdAt: '2026-10-16T00:00:00.000Z',
  updatedAt: '2026-10-16T00:00:00.000Z',
};

describe('fragment card', () => {
  it('marks sub-stat upgrades like the game (+N), never more than the piece has had', () => {
    render(<FragmentCard f={piece} />);
    const marks = [...document.querySelectorAll('.frag-subs .rolls')].map((e) => e.textContent);
    expect(marks).toEqual(['+2', '+1', '+1']);
    // 4 marked upgrades + the one that added the fourth line = the 5 upgrades of a +5 piece.
    expect(marks.reduce((s, m) => s + Number(m!.slice(1)), 0)).toBe(4);
  });

  it('shows "Potential for" only on unequipped pieces that suit someone, without opening the piece', async () => {
    const onClick = vi.fn();
    render(<FragmentCard f={piece} onClick={onClick} fits={[{ characterId: 'renoa', score: 82.4 }, { characterId: 'olga', score: 71 }]} />);
    await userEvent.click(screen.getByTestId('potential-for'));
    const list = await screen.findByTestId('potential-for-list');
    expect(list).toHaveTextContent('Renoa');
    expect(list).toHaveTextContent('82');
    expect(list).toHaveTextContent('Olga');
    expect(onClick).not.toHaveBeenCalled();
    // A +5 piece has no upgrades left: its score is final (the owner 2026-12-04).
    expect(document.body).toHaveTextContent(/Scores \d+\+ for these characters \(fully upgraded\)/);
    expect(document.body).not.toHaveTextContent(/remaining upgrades|once fully upgraded/);
    cleanup();

    render(<FragmentCard f={{ ...piece, level: 2 }} fits={[{ characterId: 'renoa', score: 82.4 }]} />);
    await userEvent.click(screen.getByTestId('potential-for'));
    await screen.findByTestId('potential-for-list');
    expect(document.body).toHaveTextContent(/Expected to score \d+\+ for these characters once fully upgraded/);
    cleanup();

    render(<FragmentCard f={piece} fits={[]} />);
    expect(screen.queryByTestId('potential-for')).toBeNull();
    cleanup();

    render(<FragmentCard f={{ ...piece, equippedBy: 'renoa' }} fits={[{ characterId: 'renoa', score: 90 }]} />);
    expect(screen.queryByTestId('potential-for')).toBeNull();
    // the wearer shows as a small portrait with a "Worn by <name>" tooltip instead of the name (2026-12-04)
    expect(within(screen.getByTestId('fragment-card')).getByRole('img', { name: 'Worn by Renoa' })).toHaveAttribute('title', 'Worn by Renoa');
  });
});

describe('fragment editor', () => {
  it('keeps the chosen level when the rarity goes down and back up (Legendary +5 → Rare → Legendary)', async () => {
    render(<FragmentEditor initial={piece} onClose={() => {}} />);
    const seg = (id: string) => screen.getByTestId(id);
    const on = (id: string) => seg(id).querySelector('button.on')!.textContent;
    expect(on('level-seg')).toBe('+5');
    await userEvent.click([...seg('rarity-seg').querySelectorAll('button')].find((b) => b.textContent === 'Rare')!);
    expect(on('level-seg')).toBe('+4');
    await userEvent.click([...seg('rarity-seg').querySelectorAll('button')].find((b) => b.textContent === 'Legendary')!);
    expect(on('level-seg')).toBe('+5');
    expect(document.body).not.toHaveTextContent('do not add up');
  });
});
