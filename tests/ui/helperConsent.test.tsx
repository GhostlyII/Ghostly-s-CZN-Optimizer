import { act } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useApp } from '@/state/store';
import { useUi } from '@/state/ui';
import { requireConsent } from '@/ui/helperConsent';

it('asks for consent once per helper (typing "I consent"), remembers it, and asks again after a withdrawal', async () => {
  act(() => useApp.getState().updateSettings({ helperConsents: {} }));
  const first = requireConsent('equip');
  await vi.waitFor(() => expect(useUi.getState().confirmReq?.typeToConfirm).toBe('I consent'));
  expect(useUi.getState().confirmReq?.body).toMatch(/Risk: High.*never presses.*\n\n.*Press Stop.*\n\n.*Terms of Service \(Article 9\).*Operational Policy \(8\.1\.4\)/s);
  expect(useUi.getState().confirmReq?.body).not.toMatch(/September/);
  expect(useUi.getState().confirmReq?.body).toMatch(/legal and safety reasons/);
  act(() => useUi.getState().confirmReq!.resolve(true));
  expect(await first).toBe(true);
  // Second use: no question.
  expect(await requireConsent('equip')).toBe(true);
  expect(useUi.getState().confirmReq).toBeNull();
  // Saying No keeps the helper off; another helper asks separately.
  const sync = requireConsent('sync');
  await vi.waitFor(() => expect(useUi.getState().confirmReq?.body).toMatch(/Risk: Very high/));
  act(() => useUi.getState().confirmReq!.resolve(false));
  expect(await sync).toBe(false);
  // Withdrawn (Settings): asked again.
  act(() => useApp.getState().updateSettings({ helperConsents: {} }));
  const again = requireConsent('equip');
  await vi.waitFor(() => expect(useUi.getState().confirmReq).not.toBeNull());
  act(() => useUi.getState().confirmReq!.resolve(false));
  expect(await again).toBe(false);
});
