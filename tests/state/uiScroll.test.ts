// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useUi } from '@/state/ui';

describe('page scroll position', () => {
  it('opens a new page at the top and returns to the old scroll position on Back', () => {
    const main = document.createElement('div');
    main.id = 'main';
    document.body.appendChild(main);
    useUi.setState({ page: 'characters', characterId: null, history: { back: [], forward: [] }, scrollTarget: { top: 0, seq: 0 } });
    main.scrollTop = 1200; // scrolled down the character list
    useUi.getState().go('character', { characterId: 'renoa' });
    expect(useUi.getState().scrollTarget.top).toBe(0);
    main.scrollTop = 300;
    useUi.getState().back();
    expect(useUi.getState().page).toBe('characters');
    expect(useUi.getState().scrollTarget.top).toBe(1200);
    useUi.getState().forward();
    expect(useUi.getState().scrollTarget.top).toBe(300);
  });
});


describe('character browse context', () => {
  it('keeps the opening list snapshot through history and clears it for a direct entry', () => {
    useUi.setState({ page: 'characters', characterId: null, characterBrowseOrder: [], history: { back: [], forward: [] } });
    const order = ['renoa', 'olga'];
    useUi.getState().go('character', { characterId: 'renoa', browseOrder: order });
    order.push('cassius');
    expect(useUi.getState().characterBrowseOrder).toEqual(['renoa', 'olga']);
    useUi.getState().go('character', { characterId: 'olga', browseOrder: ['renoa', 'olga'] });
    useUi.getState().back();
    expect(useUi.getState().characterId).toBe('renoa');
    expect(useUi.getState().characterBrowseOrder).toEqual(['renoa', 'olga']);
    useUi.getState().forward();
    expect(useUi.getState().characterId).toBe('olga');
    useUi.getState().pickCharacterFor('optimizer');
    useUi.getState().back();
    expect(useUi.getState().characterBrowseOrder).toEqual(['renoa', 'olga']);
    useUi.getState().go('dashboard');
    expect(useUi.getState().characterBrowseOrder).toEqual([]);
    useUi.getState().back();
    expect(useUi.getState().characterBrowseOrder).toEqual(['renoa', 'olga']);
    useUi.getState().go('character', { characterId: 'cassius' });
    expect(useUi.getState().characterBrowseOrder).toEqual([]);
  });
});
