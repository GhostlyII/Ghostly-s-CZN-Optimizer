import type { BuildProfile } from './types';

/**
 * The game's own build is the Recommended DPS or Recommended Support preset (by its role). Guide builds are gone (game round, 2026-12-05);
 * only a character with more than one built-in build gets Alternative builds. Custom builds stay in their own group.
 */
export function recommendedPresets(profiles: BuildProfile[]) {
  const builtIn = profiles.filter(p => !p.custom);
  return {
    damage: builtIn.find(p => p.role !== 'support') ?? null,
    support: builtIn.find(p => p.role === 'support') ?? null,
  };
}
export function defaultPreset(profiles: BuildProfile[], supportCharacter: boolean): BuildProfile | null {
  const { damage, support } = recommendedPresets(profiles);
  return (supportCharacter ? support ?? damage : damage ?? support) ?? profiles[0] ?? null;
}
export function presetLabel(profile: BuildProfile, profiles: BuildProfile[]): string {
  if (profile.custom) return profile.name;
  const recommended = recommendedPresets(profiles);
  if (recommended.damage?.id === profile.id) return 'Recommended DPS';
  if (recommended.support?.id === profile.id) return 'Recommended Support';
  return `Alternative: ${profile.name}`;
}
export function presetGroup(profile: BuildProfile, profiles: BuildProfile[]): 'Recommended' | 'Alternative builds' | 'Custom builds' {
  if (profile.custom) return 'Custom builds';
  const rec = recommendedPresets(profiles);
  return rec.damage?.id === profile.id || rec.support?.id === profile.id ? 'Recommended' : 'Alternative builds';
}
