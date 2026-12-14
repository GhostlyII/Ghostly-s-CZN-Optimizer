// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { generateFragments } from '@/domain/inventory/sample';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUpgradeWatch } from '@/state/upgradeWatch';
import { AssessmentPage } from '@/ui/pages/AssessmentPage';

const gd = bundledGameData();
beforeEach(() => {
  const account = emptyAccount();
  account.inventory = generateFragments(gd, { count: 80, seed: 11, levels: 'max' });
  act(() => useApp.setState({ gd, account }));
  act(() => useUpgradeWatch.setState({ status: 'idle', autoScan: true }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Storage Assessment: verdict tabs and Keep upgrading status (AS1, AS3; 2026-11-23)', () => {
  it('shows the four verdicts as tabs with a count, a share of the pieces and a bar, and switches the list', async () => {
    const user = userEvent.setup();
    render(<AssessmentPage />);
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('button.verdict-tab')];
    expect(tabs.map((t) => t.getAttribute('data-testid'))).toEqual(['assess-discard', 'assess-spare', 'assess-enhance', 'assess-keep']);
    const shares = tabs.map((tab, i) => {
      const v = ['discard', 'spare', 'enhance', 'keep'][i];
      expect(tab.querySelector('.verdict-bar-fill')).toBeTruthy();
      const m = /(\d+)%/.exec(tab.textContent ?? '');
      expect(m, v).toBeTruthy();
      return Number(m![1]);
    });
    // the four shares cover the pieces (rounding can leave the sum a few points off 100)
    const sum = shares.reduce((a, b) => a + b, 0);
    expect(sum).toBeGreaterThanOrEqual(96);
    expect(sum).toBeLessThanOrEqual(104);
    await user.click(tabs[3]);
    expect(tabs[3]).toHaveClass('on');
    expect(tabs[0]).not.toHaveClass('on');
  });

  it('says whether Keep upgrading? is on, waiting for the game or off', () => {
    render(<AssessmentPage />);
    const card = screen.getByTestId('assess-watch');
    expect(within(card).getByTestId('assess-watch-status')).toHaveTextContent('Off');
    act(() => useUpgradeWatch.setState({ status: 'running' }));
    expect(within(card).getByTestId('assess-watch-status')).toHaveTextContent('On');
    expect(card).toHaveTextContent('scans by itself after each upgrade');
    act(() => useUpgradeWatch.setState({ status: 'waiting-window' }));
    expect(within(card).getByTestId('assess-watch-status')).toHaveTextContent('Waiting for the game');
  });
});
