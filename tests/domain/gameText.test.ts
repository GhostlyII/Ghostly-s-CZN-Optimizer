import { describe, expect, it } from 'vitest';
import { shownText } from '@/domain/gameText';
import { advisorCharacter, judgeRelic } from '@/domain/relics/advisor';
import { relicData } from '@/domain/relics/relics';

describe('shownText (the owner, 2026-12-01: the math reads text, the screen shows gameText)', () => {
  it('shows gameText when there is one and text otherwise', () => {
    expect(shownText({ text: 'old wording' })).toBe('old wording');
    expect(shownText({ text: 'old wording', gameText: 'new wording' })).toBe('new wording');
    expect(shownText({ text: 'old wording', gameText: undefined })).toBe('old wording');
  });

  it('the advisor judges a piece by its text, never its gameText', () => {
    const item = relicData.items.find((i) => i.id === 'eq_pub_038')!; // Criticism of Discord: +18% Attack
    const c = advisorCharacter('chizuru', null, 'dps-atk')!;
    const reworded = { ...item, id: 'eq_pub_038_gt', lines: item.lines.map((l) => ({ ...l, gameText: 'Something else entirely, with allies' })) };
    const a = judgeRelic(item, c);
    const b = judgeRelic(reworded, c);
    expect(b.fit).toBe(a.fit);
    expect(b.lines.map((l) => l.fit)).toEqual(a.lines.map((l) => l.fit));
    // the verdict line shows the game's wording
    expect(b.lines[0].text).toBe('Something else entirely, with allies');
    // 12012026 rip: the real piece keeps the old wording for the math and carries the game's new wording for the screen.
    expect(item.lines[0].text).toBe('+18% Attack');
    expect(item.lines[0].gameText).toBe('+18% Attack to this unit');
    expect(a.lines[0].text).toBe(shownText(item.lines[0]));
  });
});
