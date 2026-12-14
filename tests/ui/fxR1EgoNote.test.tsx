// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ObjectiveConfig } from '@/domain/calc/objectives';
import type { RollWorth } from '@/domain/calc/scoreExplain';
import type { StatId } from '@/domain/types';
import { NeedsNext } from '@/ui/components/NeedsNext';
import { RollWorthTable } from '@/ui/components/RollWorthTable';

afterEach(cleanup);
const NOTE = "Ego Recovery isn't counted yet: the app can't measure Ego skill value.";
const row = (stat: StatId, delta: number, zeroReason?: RollWorth['zeroReason']): RollWorth =>
  ({ stat, roll: 3, delta, deltaPct: delta * 10, base: 10, zeroReason, why: '' }) as RollWorth;
const objective = { kind: 'shield', scaling: 'def', damageMix: { extraAttack: 0, dot: 0 } } as unknown as ObjectiveConfig;
const needs = (rows: RollWorth[]) => render(<NeedsNext rows={rows} objective={objective} rank={null} goalCount={0} profile={null} />);

describe('FX-R1 Ego Recovery not-counted note', () => {
  it('shows under the roll table when Ego Recovery is not counted (support on Shield / Heal)', () => {
    render(<RollWorthTable rows={[row('defPct', 1), row('egoRecovery', 0, 'notWeighted')]} />);
    expect(screen.getByTestId('roll-worth-ego-note')).toHaveTextContent(NOTE);
  });
  it('is absent when Ego Recovery is counted or not in the list', () => {
    render(<RollWorthTable rows={[row('defPct', 1), row('egoRecovery', 0.5)]} />);
    expect(screen.queryByTestId('roll-worth-ego-note')).toBeNull();
    cleanup();
    render(<RollWorthTable rows={[row('defPct', 1), row('critRate', 0, 'notWeighted')]} />);
    expect(screen.queryByTestId('roll-worth-ego-note')).toBeNull();
  });
  it('NeedsNext shows the note when Ego Recovery is not counted', () => {
    needs([row('defPct', 1), row('egoRecovery', 0, 'notWeighted')]);
    expect(screen.getByTestId('needs-ego-note')).toHaveTextContent(NOTE);
  });
  it('NeedsNext omits it for a damage dealer without Ego Recovery in the list, or when counted', () => {
    needs([row('atkPct', 1), row('critRate', 0, 'notWeighted')]);
    expect(screen.queryByTestId('needs-ego-note')).toBeNull();
    cleanup();
    needs([row('atkPct', 1), row('egoRecovery', 0.4)]);
    expect(screen.queryByTestId('needs-ego-note')).toBeNull();
  });
});
