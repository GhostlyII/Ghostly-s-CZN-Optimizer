import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyScreen, nextStep, NAV, readStorageTotal, ROUTE_CLICKS, screenRequest, type ScreenId } from '@/domain/ocr/screenNav';
import { neverClickAt } from '@/domain/ocr/characterScreens';
import type { ScreenReadReply } from '@/domain/ocr/fragmentScreen';
import { runReader } from '../helpers/ocrRunner';
import { screenshotsDir, shot } from '../helpers/screenshots';

const reply = (texts: Record<string, string>): ScreenReadReply => ({ width: 2560, height: 1440, texts, colors: {} });

describe('screen classifier (text only)', () => {
  it('names the screens from their titles and labels', () => {
    expect(classifyScreen(reply({ title: 'Combatant List i' }))).toBe('combatant-list');
    expect(classifyScreen(reply({ title: 'Details i :' }))).toBe('details');
    expect(classifyScreen(reply({ title: 'Partner List i' }))).toBe('partner-list');
    expect(classifyScreen(reply({ title: 'Team Preset' }))).toBe('team-preset');
    expect(classifyScreen(reply({ title: 'Storage', bottom: 'Memory Fragments Total quantity 590 / 1000' }))).toBe('storage-fragments');
    expect(classifyScreen(reply({ title: 'Storage', bottom: 'Materials' }))).toBe('storage-materials');
    expect(classifyScreen(reply({ title: 'Storage', bottom: 'Currency' }))).toBe('storage-currency');
    expect(classifyScreen(reply({ title: 'Ghostly', carousel: 'Combatants a' }))).toBe('lobby');
    expect(classifyScreen(reply({ title: 'Ghostly', carousel: 'Combatants', menuitem: 'Arkhianon Supply' }))).toBe('main-menu');
  });
  it('unknown stays unknown', () => {
    expect(classifyScreen(reply({}))).toBe('unknown');
    expect(classifyScreen(reply({ title: '°', carousel: '| — 20]', bottom: 'EEE' }))).toBe('unknown');
    expect(classifyScreen(reply({ title: 'Storage', bottom: 'xyz' }))).toBe('unknown');
  });
});

describe('Storage total', () => {
  it('reads N / 1000 and nothing else', () => {
    expect(readStorageTotal(reply({ total: 'Total quantity 590 / 1000' }))).toBe(590);
    expect(readStorageTotal(reply({ total: 'Total quantity 590/1000' }))).toBe(590);
    expect(readStorageTotal(reply({ total: 'Total quantity 59' }))).toBeNull();
    expect(readStorageTotal(reply({}))).toBeNull();
  });
});

describe('route table', () => {
  it('only ever clicks navigation points, never a never-click spot', () => {
    for (const p of ROUTE_CLICKS) expect(neverClickAt(p) ?? null, `${p.x},${p.y}`).toBeNull();
    // Storage's Dismantle / Craft buttons live at the bottom right: no route goes below y 1100
    for (const p of ROUTE_CLICKS) expect(p.y < 1100, `${p.x},${p.y}`).toBe(true);
  });
  it('knows each route and gives no step on an unknown screen', () => {
    for (const g of ['combatant-list', 'details', 'storage-fragments'] as const) expect(nextStep('unknown', g)).toBeNull();
    expect(nextStep('combatant-list', 'combatant-list')).toBeNull();
    expect(nextStep('lobby', 'combatant-list')?.click).toEqual(NAV.lobbyCombatants);
    expect(nextStep('combatant-list', 'details')?.click).toEqual(NAV.firstCard);
    expect(nextStep('details', 'combatant-list')?.click).toEqual(NAV.back);
    expect(nextStep('main-menu', 'storage-fragments')?.click).toEqual(NAV.menuStorage);
    expect(nextStep('storage-currency', 'storage-fragments')?.click).toEqual(NAV.storageFragmentsTab);
    expect(nextStep('details', 'storage-fragments')?.click).toEqual(NAV.menu);
  });
});

// Real 1920x1080 captures (fixtures 375-400, 2026-11-22); opt-in with CZNO_SCREENSHOTS_DIR + CZNO_OCR_RUNNER=webview.
const dir = screenshotsDir;
const have = (n: number) => !!dir && existsSync(join(dir, shot(n)));
const EXPECT: [number, ScreenId][] = [
  [375, 'lobby'], [376, 'lobby'], [377, 'lobby'], [378, 'lobby'], [379, 'main-menu'], [380, 'partner-list'],
  [381, 'storage-fragments'], [382, 'storage-materials'], [383, 'storage-consumables'], [384, 'storage-memory-code'], [385, 'storage-currency'],
  [386, 'combatant-list'], [387, 'details'], [388, 'details'], [389, 'details'], [390, 'details'], [391, 'details'], [392, 'details'], [393, 'details'],
  [394, 'team-preset'], [395, 'archive'], [396, 'achievement'],
  // a filter modal, the Growth Guide page and the daily-schedule pop-up are not in the route table: unknown, never a wrong name
  [397, 'unknown'], [399, 'unknown'], [400, 'unknown'],
];
describe('screen classifier on real captures', () => {
  it('exact on the known screens, unknown on the others', () => {
    const list = EXPECT.filter(([n]) => have(n));
    if (list.length === 0) return;
    const r = runReader(screenRequest(), list.map(([n]) => join(dir!, shot(n))));
    for (const [n, want] of list) expect(classifyScreen(r[shot(n)]), `${n}`).toBe(want);
  }, 900000);
});
