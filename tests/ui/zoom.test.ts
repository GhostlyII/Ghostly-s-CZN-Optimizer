import { describe, expect, it } from 'vitest';
import { stepZoom } from '@/ui/zoom';
import { emptyAccount, parseAccount } from '@/persistence/schema';

describe('zoom setting', () => {
  it('steps through the presets and stops at both ends', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.67, -1)).toBe(0.67);
    // values between presets move to the neighbouring preset
    expect(stepZoom(1.05, 1)).toBe(1.1);
    expect(stepZoom(1.05, -1)).toBe(1);
  });

  it('loads saved files from before the setting existed at 100%', () => {
    const doc = emptyAccount();
    const { zoom: _omit, ...oldSettings } = doc.settings;
    const res = parseAccount(JSON.parse(JSON.stringify({ ...doc, settings: oldSettings })));
    expect(res.ok && res.value.account.settings.zoom).toBe(1);
  });
});
