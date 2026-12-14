// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { characterSetup } from '@/domain/calc/accountRanks';
import { bundledGameData } from '@/domain/gameData';
import { activePlayStyle, setPlayStylesForTests, shownPlayStyles, withPlayStyle } from '@/domain/playStyles';
import { MemoryStorageAdapter } from '@/persistence/adapters';
import { defaultCharacterState } from '@/domain/calc/stats';
import { emptyAccount, parseAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { focusNote } from '@/ui/pages/OptimizerPage';
import { PlayStylePicker } from '@/ui/components/PlayStylePicker';

const gd = bundledGameData();
const style = (id: string, label: string, mix: { extraAttack: number; agony?: number; fracture?: number }, confirmed = true) => ({ id, label, summary: `${label} summary`, focusCards: [], mix: { agony: 0, fracture: 0, ...mix }, evidence: 'test', confirmed });
const FIXTURE = {
  characters: {
    hilde: {
      default: 'fracture',
      styles: [
        style('fracture', 'Fracture', { extraAttack: 0.8, fracture: 0.08 }),
        { ...style('grand-arrow', 'Grand Arrow', { extraAttack: 0.3 }), egoNotes: 'E2 adds a hit.' },
        style('extra', 'Repeated Extra Attacks', { extraAttack: 0.95 }),
        style('draft', 'Draft route', { extraAttack: 0.5 }, false),
      ],
    },
    rin: { default: 'only', styles: [style('only', 'Only one', { extraAttack: 0.1 })] },
  },
};

beforeEach(async () => {
  setPlayStylesForTests(FIXTURE);
  await useApp.getState().init(new MemoryStorageAdapter());
});
afterEach(() => {
  cleanup();
  setPlayStylesForTests(null);
});

describe('GB-C7 play style', () => {
  it('shows only confirmed styles, and nothing for a character without a real choice', () => {
    expect(shownPlayStyles('hilde').map((s) => s.id)).toEqual(['fracture', 'grand-arrow', 'extra']); // the unconfirmed one is hidden
    expect(shownPlayStyles('rin')).toEqual([]); // one style is no choice
    expect(shownPlayStyles('amir')).toEqual([]);
    const { container, rerender } = render(<PlayStylePicker characterId="amir" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<PlayStylePicker characterId="rin" />);
    expect(container).toBeEmptyDOMElement();
    rerender(<PlayStylePicker characterId="hilde" />);
    expect(screen.getByTestId('play-style-select')).toBeInTheDocument();
    expect([...screen.getByTestId('play-style-select').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Fracture', 'Grand Arrow', 'Repeated Extra Attacks']);
  });

  it("the note under the damage-mix sliders shows the style's summary and Ego notes; the character-focus note otherwise", () => {
    const profile = gd.profileById['hilde--game'];
    const note = focusNote(gd, 'hilde', profile, 'grand-arrow');
    expect(note).toContain('Grand Arrow summary');
    expect(note).toContain('E2 adds a hit');
    expect(focusNote(gd, 'hilde', { ...profile, custom: true }, 'grand-arrow')).toBe('Default: the mix saved in your custom build type.');
    expect(focusNote(gd, 'rin', gd.profileById['rin--game'], undefined)).not.toContain('summary');
    setPlayStylesForTests(null);
    expect(focusNote(gd, 'hilde', profile, 'grand-arrow')).not.toContain('Grand Arrow');
  });

  it('is absent without the file: no styles, no dropdown', () => {
    setPlayStylesForTests(null);
    expect(shownPlayStyles('hilde')).toEqual([]);
    const gd0 = withPlayStyle(gd, 'hilde', 'extra');
    expect(gd0).toBe(gd);
  });

  it('the default is the file\'s default; a saved choice that is not shown falls back to it', () => {
    expect(activePlayStyle('hilde')?.id).toBe('fracture');
    expect(activePlayStyle('hilde', 'grand-arrow')?.id).toBe('grand-arrow');
    expect(activePlayStyle('hilde', 'draft')?.id).toBe('fracture');
  });

  it('the style sets the objective\'s damage mix for a built-in build, and a custom build keeps its own', () => {
    const account = emptyAccount();
    expect(characterSetup(gd, account, 'hilde').cfg.objective.damageMix).toMatchObject({ extraAttack: 0.8, dot: 0.08 });
    account.characters.hilde = { ...defaultCharacterState(gd, 'hilde'), playStyle: 'extra' };
    expect(characterSetup(gd, account, 'hilde').cfg.objective.damageMix).toMatchObject({ extraAttack: 0.95, dot: 0 });
    account.characters.hilde = { ...account.characters.hilde, playStyle: 'grand-arrow' };
    expect(characterSetup(gd, account, 'hilde').cfg.objective.damageMix).toMatchObject({ extraAttack: 0.3, dot: 0 });
    const custom = { ...gd.profileById['hilde--game'], id: 'custom-hilde', name: 'Mine', custom: true, source: 'custom', damageMix: { extraAttack: 0.11, dot: 0.22, estimate: false, why: 'mine' } };
    account.customProfiles = [custom];
    account.characters.hilde = { ...account.characters.hilde, activeProfileId: custom.id };
    expect(characterSetup(gd, account, 'hilde').cfg.objective.damageMix).toMatchObject({ extraAttack: 0.11, dot: 0.22 });
  });

  it('choosing a style saves it for the character, hands its mix to the page, and survives a reload', async () => {
    const seen: unknown[] = [];
    render(<PlayStylePicker characterId="hilde" onMix={(m) => seen.push(m)} />);
    await userEvent.selectOptions(screen.getByTestId('play-style-select'), 'extra');
    expect(useApp.getState().account.characters.hilde.playStyle).toBe('extra');
    expect(seen).toEqual([{ extraAttack: 0.95, dot: 0, agony: 0 }]);
    // the saved account (as written to disk) reads back with the choice
    const reloaded = parseAccount(JSON.parse(JSON.stringify(useApp.getState().account)));
    expect(reloaded.ok && reloaded.value.account.characters.hilde.playStyle).toBe('extra');
    // a fresh picker shows the saved choice
    cleanup();
    act(() => undefined);
    render(<PlayStylePicker characterId="hilde" />);
    expect((screen.getByTestId('play-style-select') as HTMLSelectElement).value).toBe('extra');
  });
});
