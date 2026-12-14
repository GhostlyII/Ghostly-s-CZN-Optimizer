// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GameGuide } from '@/ui/components/GameGuide';

afterEach(() => cleanup());

describe('Game guide card (Recommendations tab)', () => {
  it("shows the game's sentence, tags, card talents and Save Data theme for Rossweisse", () => {
    render(<GameGuide characterId="rossweisse" />);
    expect(screen.getByTestId('game-guide-text')).toHaveTextContent(/Sword Tassel.*Equilux/);
    expect(screen.getByTestId('game-guide-tags')).toHaveTextContent('Game tags: Crit');
    expect(screen.getByTestId('game-guide-talents')).toHaveTextContent(/Bind \(1\)/);
    expect(screen.getByTestId('game-guide-savedata')).toHaveTextContent('Flicker Blade (Unbound)');
  });

  it('shows nothing for an unknown character', () => {
    const { container } = render(<GameGuide characterId="nobody" />);
    expect(container).toBeEmptyDOMElement();
  });
});
