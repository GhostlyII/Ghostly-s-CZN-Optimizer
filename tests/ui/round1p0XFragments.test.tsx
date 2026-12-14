// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { generateFragments } from '@/domain/inventory/sample';
import { useApp } from '@/state/store';
import { SlotGrid } from '@/ui/components/BuildPanel';
import { FragmentCard } from '@/ui/components/FragmentCard';

afterEach(cleanup);

const [fragment] = generateFragments(useApp.getState().gd, { count: 1, seed: 7, levels: 'max' });
const worn = { ...fragment, equippedBy: 'olga' };

it('shows the wearer as a portrait without a printed name on an Inventory card', () => {
  render(<FragmentCard f={worn} />);
  const card = within(screen.getByTestId('fragment-card'));
  expect(card.getByRole('img', { name: 'Worn by Olga' })).toHaveAttribute('title', 'Worn by Olga');
  expect(card.queryByText('Olga')).toBeNull();
});

it.each([false, true])('shows the wearer on a SlotGrid card (compact = %s)', (compact) => {
  render(<SlotGrid equipped={{ [worn.slot]: worn }} compact={compact} />);
  const card = within(screen.getByTestId(`slot-card-${worn.slot}`));
  expect(card.getByRole('img', { name: 'Worn by Olga' })).toBeVisible();
  expect(card.queryByText('Olga')).toBeNull();
});
