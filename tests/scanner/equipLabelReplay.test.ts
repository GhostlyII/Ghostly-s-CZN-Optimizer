import { existsSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledGameData } from '@/domain/gameData';
import { readListPanel, slotPanelRequest } from '@/domain/ocr/characterScreens';
import { runReader } from '../helpers/ocrRunner';

// Private failure images stay outside the repository. Use CZNO_OCR_RUNNER=webview and
// CZNO_EQUIP_SNAPSHOT=<Cassius failed-candidate JPEG> to replay without touching the game.
const snapshot = process.env.CZNO_EQUIP_SNAPSHOT;
describe.skipIf(!snapshot || !existsSync(snapshot))('Cassius Health label from the saved failure image', () => {
  it.each(['saved crop', 'empty primary label', 'both crops empty'])(
    '%s keeps full-stat matching and never invents a missing label', (scenario) => {
      const request = slotPanelRequest();
      const label = request.regions.find(r => r.key === 'plabel2')!;
      const blank = { left: 2000, top: 1100, width: 400, height: 48 };
      if (scenario !== 'saved crop') label.rect = blank;
      if (scenario === 'both crops empty') label.fallback = blank;
      const reply = runReader(request, [snapshot!])[basename(snapshot!)];
      const parsed = readListPanel(bundledGameData(), reply, 'ideal');
      if (scenario === 'both crops empty') {
        expect(parsed.draft).toBeNull();
        expect(parsed.problems.join(' ')).toContain('Unknown stat name');
        return;
      }
      expect(reply.texts.plabel2).toMatch(/Health/i);
      expect(parsed.problems).toEqual([]);
      expect(parsed.draft).toMatchObject({
        slot: 'ideal', setId: 'healers-journey', rarity: 'legendary', level: 5,
        mainStat: { stat: 'hpPct', value: 25 },
        substats: [
          { stat: 'egoRecovery', value: 10 }, { stat: 'hpFlat', value: 10 },
          { stat: 'atkFlat', value: 13 }, { stat: 'defFlat', value: 12 },
        ],
      });
    }, 60000,
  );
});
