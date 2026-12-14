// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { DataPage } from '@/ui/pages/DataPage';
import { charactersCsv, dataVersionSeen, parseDoc, relicsCsv, searchGameData, setsCsv, toCsv } from '@/ui/phase4/dataMeta';

const gd = bundledGameData();
afterEach(() => { cleanup(); delete window.czno; localStorage.removeItem('czno.data.tab'); }); // Q1: the Game data tab is remembered, so each test starts clean

describe('Game data helpers', () => {
  it('searches across characters, sets, partners and relics (GD7)', () => {
    expect(searchGameData(gd, 'a')).toHaveLength(0); // needs two letters
    const hits = searchGameData(gd, gd.characters[0].name.slice(0, 4));
    expect(hits.some((h) => h.kind === 'Character' && h.tab === 'characters')).toBe(true);
    expect(searchGameData(gd, gd.sets[0].name).some((h) => h.kind === 'Set')).toBe(true);
  });

  it('writes CSV with quoting (GD12)', () => {
    expect(toCsv([['a', 'b,c', 'd"e'], [1, null]])).toBe('a,"b,c","d""e"\r\n1,\r\n');
    const c = charactersCsv(gd).split('\r\n');
    expect(c[0]).toBe('id,name,rarity,class,attribute,faction,atk,def,hp');
    expect(c.length).toBe(gd.characters.length + 2);
    expect(setsCsv(gd).split('\r\n').length).toBe(gd.sets.length + 2);
    expect(relicsCsv().split('\r\n')[0]).toContain('slot');
  });

  it('reads headings, bullets and paragraphs (GD11)', () => {
    expect(parseDoc('# T\n\nsome\ntext\n\n- one\n- two')).toEqual([
      { kind: 'h', level: 1, text: 'T' },
      { kind: 'p', text: 'some text' },
      { kind: 'li', text: 'one' },
      { kind: 'li', text: 'two' },
    ]);
  });

  it('prints a Markdown link as its plain text', () => {
    expect(parseDoc('See [LIMITATIONS.md](LIMITATIONS.md) now')).toEqual([{ kind: 'p', text: 'See LIMITATIONS.md now' }]);
  });

  it('remembers the last data version looked at (GD10)', () => {
    const mem: Record<string, string> = {};
    const st = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } };
    expect(dataVersionSeen('1', st)).toEqual({ previous: null, changed: false });
    expect(dataVersionSeen('1', st)).toEqual({ previous: '1', changed: false });
    expect(dataVersionSeen('2', st)).toEqual({ previous: '1', changed: true });
  });
});

describe('Game data page', () => {
  beforeEach(async () => {
    await useApp.getState().init(new MemoryStorageAdapter());
    useUi.setState({ toasts: [], confirmReq: null, page: 'data' });
  });

  it('GD1: overview cards show counts and open the matching tab', async () => {
    render(<DataPage />);
    const cards = screen.getByTestId('overview-cards');
    expect(within(cards).getByTestId('overview-card-characters')).toHaveTextContent(String(gd.characters.length));
    expect(within(cards).getByTestId('overview-card-sets')).toHaveTextContent(String(gd.sets.length));
    await userEvent.click(within(cards).getByTestId('overview-card-relics'));
    expect(screen.getByTestId('relics-tab')).toBeTruthy();
    // GD2/GD9: the Relics tab shows pieces with pictures and filters; Bosses is its own tab (added 2026-11-23, phase4Bosses.test).
    expect(screen.getAllByTestId('relics-tab-item').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Bosses' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('Weapon'));
    const count = screen.getByTestId('relics-tab-count').textContent!;
    expect(count).toMatch(/^\d+ of \d+$/);
    await userEvent.click(screen.getByTestId('relics-tab-page-link'));
    expect(useUi.getState().page).toBe('relics');
  });

  it('GD3/GD10: shows data freshness and says it cannot check for a patch offline', async () => {
    render(<DataPage />);
    const f = screen.getByTestId('data-freshness');
    expect(f).toHaveTextContent(gd.meta.dataVersion);
    expect(screen.getByTestId('patch-check')).toHaveTextContent("Update checks aren't available in this copy");
    cleanup();
    window.czno = { app: { updateCheck: async () => ({ status: 'none' }) } } as unknown as NonNullable<Window['czno']>;
    render(<DataPage />);
    expect(screen.getByTestId('patch-check')).toHaveTextContent("Game patch checks aren't available in this app");
    delete window.czno;
    expect(screen.getByTestId('data-changed')).toBeTruthy();
    await userEvent.click(screen.getByTestId('update-data-button'));
    expect(screen.getByText('Update game data without reinstalling')).toBeTruthy();
  });

  it('GD4/GD6: known gaps carry a chip and a settings link; validation lists its checks', async () => {
    render(<DataPage />);
    const chips = screen.getAllByTestId('gap-chip').map((c) => c.textContent);
    expect(chips).toContain('Confirmed');
    expect(chips).toContain('Assumed');
    await userEvent.click(screen.getAllByTestId('gap-settings')[0]);
    expect(useUi.getState().page).toBe('settings');
    expect(screen.getByTestId('validation-panel')).toHaveTextContent('passed');
  });

  it('GD5: each edit has a Revert button', async () => {
    act(() => { useApp.getState().setGameDataEdit('formula.baseCritRate', 7); });
    render(<DataPage />);
    const edits = screen.getByTestId('gamedata-edits');
    expect(edits).toHaveTextContent('How to edit');
    const before = Object.keys(useApp.getState().account.gameDataEdits ?? {}).length;
    expect(before).toBe(1);
    await userEvent.click(within(edits).getByTestId('edit-revert'));
    expect(Object.keys(useApp.getState().account.gameDataEdits ?? {})).toHaveLength(0);
  });

  it('GD7: the search finds data and jumps to its tab', async () => {
    render(<DataPage />);
    await userEvent.type(screen.getByTestId('data-search-input'), gd.sets[0].name.slice(0, 5));
    const hits = within(screen.getByTestId('data-search-hits')).getAllByRole('button');
    expect(hits.length).toBeGreaterThan(0);
    await userEvent.click(hits.find((b) => /Set$/.test(b.textContent ?? '')) ?? hits[0]);
    expect(screen.queryByTestId('overview-cards')).toBeNull();
  });

  it('GD8: sources show dates and which source wins', async () => {
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Sources' }));
    expect(screen.getByTestId('source-preferred')).toHaveTextContent('game');
    expect(screen.getAllByTestId('source-dates')[0].textContent).toMatch(/Read \d{4}-\d{2}-\d{2}|No dates/);
  });

  it('GD11: the limitations and maintenance documents open inside the app', async () => {
    render(<DataPage />);
    await userEvent.click(screen.getByTestId('doc-limitations'));
    expect(screen.getByTestId('doc-modal').textContent!.length).toBeGreaterThan(200);
  });

  it('GD12: exports a CSV through the desktop file dialog', async () => {
    const saveText = vi.fn(async (_n: string, _t: string) => ({ canceled: false }));
    window.czno = { files: { saveText } } as unknown as NonNullable<Window['czno']>;
    render(<DataPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Characters' }));
    await userEvent.click(screen.getByTestId('csv-characters'));
    expect(saveText).toHaveBeenCalledWith('czn-characters.csv', expect.stringContaining('id,name,rarity'));
    fireEvent.click(screen.getByRole('tab', { name: 'Sets' }));
    await userEvent.click(screen.getByTestId('csv-sets'));
    expect(saveText).toHaveBeenCalledWith('czn-sets.csv', expect.any(String));
  });
});
