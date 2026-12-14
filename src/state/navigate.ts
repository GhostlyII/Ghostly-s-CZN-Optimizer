import { classifyScreen, nextStep, NAV, screenRequest, type NavGoal, type ScreenId } from '../domain/ocr/screenNav';
import type { Point, ScreenReadReply, ScreenReadRequest } from '../domain/ocr/fragmentScreen';

/**
 * Takes the player's game to a wanted screen by the verified route table (screenNav.ts): read the screen, click the next
 * navigation point, wait until the screen changes, repeat. A click that changes nothing is repeated once (the game
 * sometimes ignores a click right after a screen change). A screen the table does not know ends the walk without a
 * click: unknown stays unknown. Only points from the route table are ever clicked.
 */
export interface NavDeps {
  read(req: ScreenReadRequest): Promise<ScreenReadReply>;
  click(p: Point): Promise<void>;
  sleep(ms: number): Promise<void>;
}

export interface NavResult {
  ok: boolean;
  /** The last screen seen. */
  screen: ScreenId;
  /** What was clicked, in order. */
  steps: string[];
}

const MAX_STEPS = 8;
const POLL_MS = 250;
const PATIENCE_MS = 4000;

export async function navigate(goal: NavGoal, deps: NavDeps): Promise<NavResult> {
  const steps: string[] = [];
  const look = async () => classifyScreen(await deps.read(screenRequest()));
  let screen = await look();
  let closedMenu = false;
  for (let n = 0; n < MAX_STEPS; n++) {
    if (screen === goal) {
      // Arrived: the same answer twice in a row (a screen that is still loading can read as the previous one).
      await deps.sleep(POLL_MS);
      const again = await look();
      if (again === goal) return { ok: true, screen, steps };
      screen = again;
      continue;
    }
    const step = nextStep(screen, goal);
    if (!step) return { ok: false, screen, steps };
    let moved = false;
    for (let attempt = 0; attempt < 2 && !moved; attempt++) {
      await deps.click(step.click);
      steps.push(step.why + (attempt ? ' (again)' : ''));
      for (let waited = 0; waited < PATIENCE_MS; waited += POLL_MS) {
        await deps.sleep(POLL_MS);
        const now = await look();
        if (now !== screen && now !== 'unknown') {
          screen = now;
          moved = true;
          break;
        }
      }
    }
    if (!moved) {
      // The menu was opened over the very screen it leads to (clicking Storage there changes nothing): close it and look at what is underneath.
      if (screen === 'main-menu' && !closedMenu) {
        closedMenu = true;
        await deps.click(NAV.menuClose);
        steps.push('close the main menu (it changed nothing)');
        await deps.sleep(PATIENCE_MS / 4);
        screen = await look();
        continue;
      }
      return { ok: false, screen, steps };
    }
  }
  return { ok: false, screen, steps };
}
