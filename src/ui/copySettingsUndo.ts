import type { OptimizerConfig } from '../domain/optimizer/prepare';
import { useApp } from '../state/store';

/**
 * Applies copied Optimizer settings to a character and returns an undo function. If the character had nothing saved,
 * undo REMOVES the saved entry (so it follows the recommended defaults again) instead of saving the default as its own;
 * undo does nothing and returns false when the saved settings were changed again since the copy.
 */
export function applyCopiedSettings(target: string, copied: OptimizerConfig, previous: OptimizerConfig): () => boolean {
  const hadSaved = target in useApp.getState().account.optimizerConfigs;
  const savedBefore = hadSaved ? (useApp.getState().account.optimizerConfigs[target] as OptimizerConfig) : null;
  useApp.getState().setOptimizerConfig(target, copied);
  const applied = useApp.getState().account.optimizerConfigs[target];
  return () => {
    const s = useApp.getState();
    const now = s.account.optimizerConfigs[target];
    if (now !== applied && JSON.stringify(now) !== JSON.stringify(copied)) return false;
    if (hadSaved) s.setOptimizerConfig(target, savedBefore ?? previous);
    else s.clearOptimizerConfig(target);
    return true;
  };
}
