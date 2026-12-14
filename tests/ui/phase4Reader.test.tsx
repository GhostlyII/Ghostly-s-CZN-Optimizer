// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useEquipScan } from '@/state/equipScan';
import { useScan } from '@/state/scan';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { ScanPage } from '@/ui/pages/ScanPage';
import { fmtElapsed, savedScanMode, scanAccuracy, windowAdvice } from '@/ui/phase4/readerMeta';

const piece = {
  slot: 'shock' as const,
  setId: 'sanguine-thorn',
  rarity: 'legendary' as const,
  level: 5,
  mainStat: { stat: 'atkFlat' as const, value: 22 },
  substats: [
    { stat: 'critDmg' as const, value: 9.9, rolls: 3 },
    { stat: 'egoRecovery' as const, value: 6, rolls: 2 },
    { stat: 'dotDmg' as const, value: 3.1, rolls: 1 },
    { stat: 'critRate' as const, value: 3.7, rolls: 2 },
  ],
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  useScan.getState().restart();
  useEquipScan.setState({ status: 'idle', characters: [], message: '' });
});

describe('Game Reader helpers', () => {
  it('formats elapsed time, remembers only valid modes, counts the outcome and checks the window shape (GR2, GR3, GR9, GR10)', () => {
    expect(fmtElapsed(12_000)).toBe('12 s');
    expect(fmtElapsed(192_000)).toBe('3 min 12 s');
    expect(savedScanMode({ getItem: () => 'auto' })).toBe('auto');
    expect(savedScanMode({ getItem: () => 'nonsense' })).toBeNull();
    const a = scanAccuracy([
      { draft: piece as never, problems: [], corrections: [], savedManually: false },
      { draft: piece as never, problems: ['x'], corrections: [], savedManually: false },
      { draft: null as never, problems: [], corrections: [], savedManually: false },
      { draft: piece as never, problems: [], corrections: ['y'], savedManually: false },
    ]);
    expect(a).toMatchObject({ total: 4, ok: 1, toCheck: 1, unreadable: 1, corrected: 1 });
    expect(windowAdvice({ width: 1600, height: 900 })?.ok).toBe(true);
    expect(windowAdvice({ width: 1280, height: 1024 })?.ok).toBe(false);
    expect(windowAdvice(undefined)).toBeNull();
  });
});

describe('Game Reader page', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null });
  });

  it('opens on Storage scan with the safety line, the helpers hub and the mode risk; Character check is the second tab (GR1, GR3, GR8, GR12)', async () => {
    render(<ScanPage />);
    expect(screen.getByTestId('reader-safety')).toHaveTextContent(/never clicks Equip, Upgrade/);
    expect(screen.getByTestId('helpers-hub')).toBeInTheDocument();
    expect(screen.getByTestId('storage-scan-head')).toBeInTheDocument();
    expect(screen.queryByTestId('equip-pass')).toBeNull();
    expect(screen.getByTestId('scan-mode-risk')).toHaveTextContent(/no input/i);
    await userEvent.click(within(screen.getByTestId('reader-tabs')).getByText('Checker'));
    expect(screen.getByTestId('equip-pass')).toBeInTheDocument();
    expect(screen.queryByTestId('storage-scan-head')).toBeNull();
  });

  it('brings back the remembered mode (GR3)', () => {
    localStorage.setItem('czno.scanMode', 'auto');
    render(<ScanPage />);
    expect(useScan.getState().mode).toBe('auto');
    expect(screen.getByTestId('scan-mode-risk')).toHaveTextContent(/Sends clicks/);
  });

  it('Checker: set icons in the cells, the app piece beside the game one, and an explained Update with Select all valid (GR4, GR5, GR6)', async () => {
    useEquipScan.setState({
      status: 'finished',
      message: 'Finished.',
      characters: [{ characterId: 'olga', name: 'Olga', level: 60, filled: ['shock'], pieces: [{ slot: 'shock', draft: piece, problems: [], corrections: [] }], problems: [], at: 'x' }],
    } as never);
    render(<ScanPage />);
    // Only the Checker has results, so it opens there.
    const pass = screen.getByTestId('equip-pass');
    const cells = within(pass).getAllByTestId('equip-slot-cell');
    const shock = cells.find((c) => c.querySelector('.set-badge, [class*="set"]'))!;
    expect(shock).toBeTruthy();
    expect(shock.getAttribute('title')).toMatch(/In the app now: nothing\. In the game: .*\+5/);
    expect(within(pass).getAllByTestId('equip-was')[0]).toHaveTextContent('was: nothing');
    // Untick it: Update explains why it is disabled; Select all valid ticks it again.
    await userEvent.click(within(within(pass).getByTestId('equip-row')).getAllByRole('button')[0]);
    expect(within(pass).getByTestId('equip-apply')).toBeDisabled();
    expect(within(pass).getByTestId('equip-why-disabled')).toHaveTextContent(/0 selected/);
    await userEvent.click(within(pass).getByTestId('equip-select-valid'));
    expect(within(pass).getByTestId('equip-apply')).toBeEnabled();
  });
});
