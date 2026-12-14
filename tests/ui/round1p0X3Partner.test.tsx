// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { partnerPassiveText } from '@/domain/calc/partners';
import { emptyAccount } from '@/persistence/schema';
import { useApp } from '@/state/store';
import { PartnerPassive } from '@/ui/components/CharacterListExtras';

afterEach(cleanup);

it('opens the full passive at the equipped partner’s Ego level from the keyboard', async () => {
  const { account: previous, gd } = useApp.getState();
  const def = gd.partners[0];
  act(() => {
    useApp.setState({ account: emptyAccount() });
    const id = useApp.getState().addPartner(def.id);
    useApp.getState().updateCharacter('adelheid', { partnerInstanceId: id });
  });
  try {
    render(<PartnerPassive characterId="adelheid" />);
    const disclosure = screen.getByTestId('list-partner-passive');
    const button = screen.getByRole('button', { name: 'Partner passive' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    const user = userEvent.setup();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(disclosure.querySelector('p')?.textContent).toContain(partnerPassiveText(def, useApp.getState().account.partners[0].limitBreak));
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  } finally {
    cleanup();
    act(() => useApp.setState({ account: previous }));
  }
});

it('omits the disclosure when no partner is equipped', () => {
  render(<PartnerPassive characterId="unassigned-character" />);
  expect(screen.queryByTestId('list-partner-passive')).toBeNull();
});

it('links the button to the passive text and closes the disclosure after switching the selected character', async () => {
  const { account: previous, gd } = useApp.getState();
  const def = gd.partners[0];
  act(() => {
    useApp.setState({ account: emptyAccount() });
    const id = useApp.getState().addPartner(def.id);
    useApp.getState().updateCharacter('adelheid', { partnerInstanceId: id });
    useApp.getState().updateCharacter('haru', { partnerInstanceId: id });
  });
  try {
    // CharacterListView renders <PartnerPassive key={selected} .../>: a new key remounts it.
    const view = (selected: string) => <PartnerPassive key={selected} characterId={selected} />;
    const { rerender } = render(view('adelheid'));
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: 'Partner passive' });
    expect(button).not.toHaveAttribute('aria-controls', '');
    await user.click(button);
    const panel = screen.getByRole('region', { name: 'Partner passive' });
    expect(panel.id).not.toBe('');
    expect(button).toHaveAttribute('aria-controls', panel.id);
    rerender(view('haru'));
    const next = screen.getByRole('button', { name: 'Partner passive' });
    expect(next).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('list-partner-passive').querySelector('p')).toBeNull();
  } finally {
    cleanup();
    act(() => useApp.setState({ account: previous }));
  }
});
