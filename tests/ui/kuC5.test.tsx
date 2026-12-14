// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { ShowcaseDialog } from '@/ui/components/ShowcaseDialog';
import { DashboardPage } from '@/ui/pages/DashboardPage';

const gd = bundledGameData();

beforeEach(() => {
  localStorage.clear();
  act(() => useApp.setState({ gd, account: emptyAccount() }));
  act(() => useUi.setState({ page: 'dashboard' }));
});
afterEach(() => {
  cleanup();
  delete (window as { czno?: unknown }).czno;
  localStorage.clear();
});

describe('KU C5', () => {
  it('Showcase has a labelled Customize image button and no corner picture icon', () => {
    render(<ShowcaseDialog characterId="renoa" onClose={() => undefined} />);
    expect(screen.getByRole('button', { name: /Customize image/ })).toBeDisabled();
    expect(screen.queryByTestId('portrait-pick')).toBeNull();
    expect(screen.queryByLabelText('Choose your own picture')).toBeNull();
  });

  it('Customize image is enabled in the desktop app', () => {
    (window as unknown as { czno: unknown }).czno = { files: {}, portraits: {} };
    render(<ShowcaseDialog characterId="renoa" onClose={() => undefined} />);
    expect(screen.getByRole('button', { name: /Customize image/ })).toBeEnabled();
    expect(screen.queryByTestId('portrait-pick')).toBeNull();
  });

  it('Dashboard card reads Worth investing in with its subtitle', () => {
    render(<DashboardPage />);
    const card = screen.getByTestId('worth-building');
    expect(card).toHaveTextContent('Worth investing in');
    expect(card).not.toHaveTextContent('Worth building');
    expect(card).toHaveTextContent('The best next character for each attribute without an A build, then supports');
  });
});
