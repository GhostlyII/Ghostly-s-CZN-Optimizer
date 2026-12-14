import { describe, expect, it } from 'vitest';
import crops from '@data/game/class-crops.json';
import { bundledGameData } from '@/domain/gameData';
import { CLOSEUP_ZOOM, closeupFraming, defaultFraming, FRAMING_DEFAULTS, framingOf, SHOWCASE_ART, SHOWCASE_ART_LABEL } from '@/ui/showcase';

const gd = bundledGameData();

describe('showcase framing of the whole class picture (the owner, 2026-10-29)', () => {
  it('has a close-up box for every character, so each starts like the game close-up', () => {
    for (const c of gd.characters) {
      const box = (crops as Record<string, { box: number[] }>)[c.id]?.box;
      expect(box, c.id).toBeDefined();
      const f = defaultFraming(c.id);
      expect(f.v).toBe(FRAMING_DEFAULTS);
      expect(f.x).toBeGreaterThanOrEqual(box[0]);
      expect(f.x).toBeLessThanOrEqual(box[0] + box[2]);
      expect(f.zoom).toBeGreaterThanOrEqual(1);
      expect(f.zoom).toBe(1);
    }
  });

  it('SC1: Close up is a tighter, face-centred crop of the class picture and is offered as its own choice', () => {
    expect(SHOWCASE_ART).toEqual(['class', 'closeup', 'standing', 'collapse', 'collapse2']);
    expect(SHOWCASE_ART_LABEL.closeup).toBe('Close up');
    for (const c of gd.characters) {
      const d = defaultFraming(c.id);
      const f = closeupFraming(c.id);
      expect(f.zoom, c.id).toBe(CLOSEUP_ZOOM);
      expect(f.x).toBe(d.x);
      expect(f.y).toBe(d.y);
    }
    expect(CLOSEUP_ZOOM).toBeLessThanOrEqual(2); // never blown up far past the art's real size
  });

  it('starts at zoom 100% with the face across from the close-up', () => {
    for (const c of gd.characters) expect(defaultFraming(c.id).zoom, c.id).toBe(1);
  });

  it('keeps both Collapse poses in the loaded game data, as different pictures (regression: the loader dropped them)', () => {
    for (const c of gd.characters) {
      const a = gd.assets.characters[c.id];
      expect(a?.collapse, c.id).toMatch(/^collapse\//);
      expect(a?.collapse2, c.id).toMatch(/^collapse2\//);
    }
  });

  it('ignores framings saved under older defaults, so new defaults apply automatically (the owner, 2026-10-29)', () => {
    expect(framingOf({ x: 0.5, y: 0.5, zoom: 2.4 })).toBeNull();
    expect(framingOf({ x: 0.5, y: 0.5, zoom: 2.4, v: FRAMING_DEFAULTS - 1 })).toBeNull();
    const now = { x: 0.3, y: 0.4, zoom: 2, v: FRAMING_DEFAULTS };
    expect(framingOf(now)).toBe(now);
    expect(framingOf(null)).toBeNull();
    for (const c of gd.characters) expect(defaultFraming(c.id).v).toBe(FRAMING_DEFAULTS);
  });
});
