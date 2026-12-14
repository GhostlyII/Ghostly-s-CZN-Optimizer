// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KeybindEditor } from '@/ui/components/KeybindEditor';
import { comboOf, eventCombo, matches, resetAllCombos, setCombo } from '@/ui/keybinds';

const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

describe('rebindable shortcuts (2026-11-27)', () => {
  afterEach(() => resetAllCombos());

  it('names a key press the same way every time', () => {
    expect(eventCombo(key({ key: 'k', ctrlKey: true }))).toBe('Ctrl+K');
    expect(eventCombo(key({ key: '+', ctrlKey: true, shiftKey: true }))).toBe('Ctrl+=');
    expect(eventCombo(key({ key: 'Shift', shiftKey: true }))).toBeNull();
  });

  it('refuses a duplicate and the reserved keys, and ignores auto-repeat', () => {
    const dup = setCombo('save', 'Ctrl+K');
    expect(dup.ok).toBe(false);
    expect(!dup.ok && dup.message).toMatch(/Quick search/);
    expect(setCombo('save', 'Escape').ok).toBe(false);
    expect(setCombo('save', 'Ctrl+Z').ok).toBe(false);
    expect(comboOf('save')).toBe('Ctrl+S');
    expect(setCombo('save', 'Ctrl+Shift+S').ok).toBe(true);
    expect(matches(key({ key: 'S', ctrlKey: true, shiftKey: true }), 'save')).toBe(true);
    expect(matches(key({ key: 'S', ctrlKey: true, shiftKey: true, repeat: true }), 'save')).toBe(false);
  });

  it('rebinds from the list, shows a reset button only when changed, and reports a clash', async () => {
    render(<KeybindEditor query="" />);
    expect(screen.queryByTestId('keybind-reset-optRun')).toBeNull();
    await userEvent.click(screen.getByTestId('keybind-btn-optRun'));
    fireEvent.keyDown(window, { key: 'r', ctrlKey: true });
    expect(comboOf('optRun')).toBe('Ctrl+R');
    expect(screen.getByTestId('keybind-reset-optRun')).toBeTruthy();
    await userEvent.click(screen.getByTestId('keybind-btn-save'));
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(screen.getByTestId('keybind-message')).toHaveTextContent(/already used/);
    expect(comboOf('save')).toBe('Ctrl+S');
    await userEvent.click(screen.getByTestId('keybind-reset-optRun'));
    expect(comboOf('optRun')).toBe('Ctrl+Enter');
  });
});
