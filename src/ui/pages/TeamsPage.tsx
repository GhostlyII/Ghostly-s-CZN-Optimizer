import { useState } from 'react';
import { useUi } from '../../state/ui';
import { TEAMS_MODE_LABEL, type TeamsMode } from '../../domain/teams/modes';
import { SectionTabs } from '../components/SectionTabs';
import { TeamRecommender } from '../components/TeamRecommender';
import { TeamsModePlanner } from '../components/TeamsModePlanner';

const MODE_KEY = 'czno.teamsMode';
function readMode(): TeamsMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'fso' || v === 'rift' ? v : 'chaos';
  } catch {
    return 'chaos';
  }
}

/** "Teams" page by game mode (the owner, 2026-11-22): Chaos (recommended teams by weakness), Full-Scale Offensive and The Great Rift (team planners). */
export function TeamsPage() {
  const [mode, setModeState] = useState<TeamsMode>(() => (useUi.getState().teamsFocus ? 'chaos' : readMode()));
  const setMode = (m: TeamsMode) => {
    setModeState(m);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* this session only */
    }
  };
  return (
    <div className="page" data-testid={mode === 'chaos' ? 'page-teams' : 'page-teams-plan'}>
      <div className="page-head">
        <div>
          <h1>Teams</h1>
          <p>{mode === 'chaos' ? 'Recommended teams for the characters you own, against the enemy’s weakness.' : mode === 'fso' ? 'Full-Scale Offensive: one team for each of the three bosses, nobody twice.' : 'The Great Rift: a Vanguard and a Rearguard team, nobody in both.'}</p>
        </div>
      </div>
      <SectionTabs label="Teams modes" value={mode} onChange={setMode}
        options={(Object.keys(TEAMS_MODE_LABEL) as TeamsMode[]).map((value) => ({ value, label: TEAMS_MODE_LABEL[value] }))}
        testId="teams-mode">
        {mode === 'chaos' ? <TeamRecommender /> : <TeamsModePlanner key={mode} mode={mode} />}
      </SectionTabs>
    </div>
  );
}
