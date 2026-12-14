// @vitest-environment jsdom
// 5.0.138 (1.5): the shared "Count Weakness Attacks" switch of the suggested relics.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { clearRelicAdvisorCache } from '@/domain/relics/advisor';
import { emptyAccount, zSettings } from '@/persistence/schema';
import { applyShared, extractShared, SHARED_SETTING_KEYS } from '@/persistence/shared';
import { useApp } from '@/state/store';
import { SuggestedRelicsPanel } from '@/ui/components/SuggestedRelicsPanel';
import { SuggestedRelicsWidget } from '@/ui/components/DashboardExtras';

const gd = bundledGameData();
beforeEach(() => {
  localStorage.clear();
  clearRelicAdvisorCache();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
});
afterEach(() => cleanup());

describe('Count Weakness Attacks switch', () => {
  it('is off by default, toggles with the keyboard, and the advisor ranking follows it', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsPanel characterId="renoa" />);
    expect(screen.queryByTestId('relic-advisor-toggle')).toBeNull();
    const box = screen.getByTestId('relic-weakness') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(screen.getByTestId('advisor-pick-weapon')).not.toHaveTextContent('Needle of the Severed Overseer');
    box.focus();
    await user.keyboard(' ');
    expect(useApp.getState().account.settings.relicCountWeakness).toBe(true);
    expect((screen.getByTestId('relic-weakness') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByTestId('advisor-pick-weapon')).toHaveTextContent('Needle of the Severed Overseer');
  });

  it('the Dashboard card has the same switch, backed by the same setting', async () => {
    const user = userEvent.setup();
    render(<SuggestedRelicsWidget characters={gd.characters} />);
    await user.click(screen.getByTestId('dash-relic-weakness'));
    expect(useApp.getState().account.settings.relicCountWeakness).toBe(true);
  });

  it('is part of the settings schema and shared by every profile', () => {
    expect(zSettings.safeParse({ ...emptyAccount().settings, relicCountWeakness: true }).success).toBe(true);
    expect(zSettings.safeParse({ ...emptyAccount().settings, relicCountWeakness: 'yes' }).success).toBe(false);
    expect(SHARED_SETTING_KEYS).toContain('relicCountWeakness');
    const on = { ...emptyAccount(), settings: { ...emptyAccount().settings, relicCountWeakness: true } };
    const other = applyShared(emptyAccount(), extractShared(on));
    expect(other.settings.relicCountWeakness).toBe(true);
  });
});
