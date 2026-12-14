import { create } from 'zustand';

/**
 * Which team buffs the player ticked in the Optimizer's "Team buffs that would help" section (display only, default none).
 * The stats ledger adds the ticked, available ones as a separate "with selected team buffs" line. Not saved: a new session starts with none.
 */
interface TeamBuffSelection {
  selected: string[];
  toggle(id: string): void;
  clear(): void;
}

export const useTeamBuffSelection = create<TeamBuffSelection>((set, get) => ({
  selected: [],
  toggle: (id) => set({ selected: get().selected.includes(id) ? get().selected.filter((x) => x !== id) : [...get().selected, id] }),
  clear: () => set({ selected: [] }),
}));
