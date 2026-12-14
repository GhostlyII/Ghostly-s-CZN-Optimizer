// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { advisorCharacter, adviseRelics, buildRoleOf, clearRelicAdvisorCache } from '@/domain/relics/advisor';
import { relicData } from '@/domain/relics/relics';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';

afterEach(cleanup);

// 1.0: no piece a character picks by default is a no-stack piece any more (Runic Hammer lost the support weapon pick), so the taken-box tests mark Nia's weapon pick no-stack here.
beforeAll(() => { relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!.noStack = true; clearRelicAdvisorCache(); });
afterAll(() => { relicData.items.find((i) => i.name === 'Tentacles of a Ruined Age')!.noStack = false; clearRelicAdvisorCache(); });

it('keeps the plan and weakness switch visible while slot choices are collapsed', async () => {
  const user = userEvent.setup();
  render(<SuggestedRelicsPanel characterId="adelheid" compact testId="list-suggested-relics" />);
  const panel = screen.getByTestId('list-suggested-relics');
  expect(panel).toHaveClass('sugg-panel', 'sugg-compact');
  expect(within(panel).getByText('Not part of your build')).toBeVisible();
  const choices = within(panel).getAllByTestId(/^advisor-slot-choices-/);
  expect(choices.length).toBeGreaterThan(1);
  for (const slot of choices) expect(slot).not.toHaveAttribute('open');
  expect(within(panel).getByTestId('relic-weakness')).toBeVisible();

  await user.click(within(panel).getByRole('button', { name: 'How these are picked' }));
  expect(screen.getByTestId('relic-advisor-why')).toHaveTextContent('Fits if met means the relic helps when its condition is met');
  await user.keyboard('{Escape}');
  expect(screen.queryByTestId('relic-advisor-why')).toBeNull();

  await user.click(choices[0].querySelector('summary')!);
  expect(choices[0]).toHaveAttribute('open');
  expect(choices[1]).not.toHaveAttribute('open');
});

it('keeps the no-stack setting inside the matching slot choices', () => {
  const { gd, account } = useApp.getState();
  const candidate = gd.characters.find((ch) => {
    const who = advisorCharacter(ch.id, gd.gameTables?.growthGuide?.[ch.id]?.validSubstats ?? null, buildRoleOf(gd, account, ch.id));
    return who && adviseRelics(who).some((slot) => slot.pick?.noStack || slot.alternatives.some((a) => a.noStack));
  });
  expect(candidate).toBeDefined();
  render(<SuggestedRelicsPanel characterId={candidate!.id} />);
  const noStack = screen.getAllByTestId(/^advisor-taken-/)[0];
  const slot = noStack.closest('details')!;
  expect(slot).not.toHaveAttribute('open');
  fireEvent.click(slot.querySelector('summary')!);
  expect(slot).toHaveAttribute('open');
  fireEvent.click(noStack);
  expect(noStack).toBeChecked();
});
