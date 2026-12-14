import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { HELPERS } from '@/ui/helperConsent';

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n');

it('every helper that sends input says it pauses, carries on after a check, and how to stop it (2026-11-20)', () => {
  for (const key of ['readerAuto', 'checker', 'equip', 'mark'] as const) {
    const h = HELPERS[key];
    expect(h.stop, key).toMatch(/waits/);
    expect(h.stop, key).toMatch(/carries on/);
    expect(h.stop, key).toMatch(/more than three/);
    expect(h.stop, key).toMatch(/Press (Stop|Pause)/);
  }
  // The reader that only watches sends nothing, so it only names its pause button.
  expect(HELPERS.reader.stop).toMatch(/Pause/);
});

it('no user-facing text still says a touch ends the run at once, or that Equip for me needs the Stats tab first', () => {
  const files = ['src/ui/helperConsent.ts', 'src/ui/components/GuidedEquip.tsx', 'src/ui/pages/AssessmentPage.tsx', 'src/ui/pages/ScanPage.tsx', 'docs/USER_GUIDE.md', 'DISCLAIMER.md', 'docs/LIMITATIONS.md'];
  for (const f of files) {
    const text = read(f);
    expect(text, f).not.toMatch(/pauses as soon as you touch|pausing as soon as you touch|touching them pauses it|Mouse or keyboard use pauses it/);
    expect(text, f).not.toMatch(/within 15 seconds/);
  }
  expect(read('src/ui/components/GuidedEquip.tsx')).not.toMatch(/and click <b>Stats<\/b>\. The app reads the name there first and stops, without clicking/);
  expect(read('docs/USER_GUIDE.md')).not.toMatch(/and click \*\*Stats\*\*\. The app reads the name there and stops, without clicking anything/);
});

it('keeps the STOVE policy quotes in the consent text and the disclaimer', () => {
  const disclaimer = read('DISCLAIMER.md');
  const consent = read('src/ui/helperConsent.ts');
  for (const quote of ['Article 9', '8.1.4']) {
    expect(disclaimer).toContain(quote);
    expect(consent).toContain(quote);
  }
});
