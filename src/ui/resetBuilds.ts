import { useApp } from '../state/store';
import { useUi } from '../state/ui';

/**
 * "Reset all builds" (Characters and Optimizer pages): unequips every Memory Fragment and partner from
 * every character and deletes saved build presets, after three confirmations whose buttons swap sides, then typing "I accept" (so a reflex click cannot do it)
 * and an automatic backup (Settings → Backups). The toast has an Undo button (Ctrl+Z does the same) that puts back the fragments,
 * partners and saved builds together (Q5).
 */
export async function resetAllBuilds(): Promise<void> {
  const { confirm, toast } = useUi.getState();
  const account = useApp.getState().account;
  const pieces = account.inventory.filter((f) => f.equippedBy).length;
  const steps = [
    {
      title: 'Reset all builds? (1 of 4)',
      body: `This unequips all ${pieces} worn Memory Fragments and every partner, and deletes all ${account.loadouts.length} saved builds in this profile. This changes the app only.\n\nYour imported inventory, characters, partners, priority order, locks, Affinity, Ego, potentials and other character settings stay.`,
      confirmLabel: 'Continue',
    },
    {
      title: 'Are you sure? (2 of 4)',
      body: 'A backup of your whole account is saved first (Settings → Backups), so you can restore everything if you change your mind.',
      confirmLabel: 'Yes, reset',
    },
    {
      title: 'Last check (3 of 4)',
      body: `Reset all builds now? ${pieces} fragments and all partners will be unequipped, and ${account.loadouts.length} saved builds deleted.`,
      confirmLabel: 'Continue',
    },
    {
      title: 'Type to confirm (4 of 4)',
      body: 'To reset every build, type the words below exactly.',
      confirmLabel: 'Reset all builds',
      typeToConfirm: 'I accept',
    },
  ];
  for (let i = 0; i < steps.length; i++) {
    // The buttons swap sides every other step; the last one needs "I accept" typed.
    if (!(await confirm({ ...steps[i], danger: true, swap: i % 2 === 1 }))) return;
  }
  try {
    const topBefore = useApp.getState().past.at(-1);
    const r = await useApp.getState().clearAllBuilds();
    const top = useApp.getState().past.at(-1);
    // The Undo button only undoes this reset step, never whatever the owner did in the 9 seconds after it.
    const step = top && top !== topBefore && top.label === 'Clear all builds' ? top : null;
    const undoReset = () => {
      const { past, undo } = useApp.getState();
      if (step && past.at(-1) === step) undo();
      else useUi.getState().toast('The reset can no longer be undone from here. Settings → Backups has a safety backup from just before it.', 'info');
    };
    toast(`Builds reset: ${r.fragments} fragments and ${r.partners} partners unequipped; ${r.savedBuilds} saved builds deleted. Undo (or Ctrl+Z) puts them all back; the safety backup in Settings → Backups also keeps everything.`, 'success', undefined, step ? { label: 'Undo', run: undoReset } : undefined);
  } catch (error) {
    toast(`Reset stopped: ${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}
